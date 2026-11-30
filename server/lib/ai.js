// Groq client (OpenAI-compatible Chat Completions). Always returns parsed JSON.
// Docs: https://console.groq.com/docs
//
// Env:
//   GROQ_API_KEY            required (gsk_...)
//   GROQ_MODEL              default openai/gpt-oss-120b  (best quality on Groq)
//   GROQ_FALLBACK_MODEL     default openai/gpt-oss-20b   (used if the main model errors / is rate-limited)
//   GROQ_REASONING_EFFORT   default low  (gpt-oss models: low | medium | high). Low = fastest.

const URL = 'https://api.groq.com/openai/v1/chat/completions';

const cfg = () => ({
  key: process.env.GROQ_API_KEY,
  model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
  fallback: process.env.GROQ_FALLBACK_MODEL || 'openai/gpt-oss-20b',
  effort: process.env.GROQ_REASONING_EFFORT || 'low',
});

const fail = (message, status = 502) => Object.assign(new Error(message), { status });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function extractJson(text) {
  if (!text) throw fail('Empty AI response');
  const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.search(/[[{]/);
    const end = Math.max(cleaned.lastIndexOf('}'), cleaned.lastIndexOf(']'));
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw fail('AI returned invalid JSON');
  }
}

async function request(model, system, prompt, { minimal = false, maxTokens = 4096 } = {}) {
  const { key, effort } = cfg();
  const body = {
    model,
    messages: [
      { role: 'system', content: `${system}\nAlways answer with a single valid JSON object.` },
      { role: 'user', content: prompt },
    ],
    response_format: { type: 'json_object' },
    temperature: 0.7,
    max_completion_tokens: maxTokens,
  };
  // reasoning_effort only applies to reasoning models (gpt-oss, qwen); dropped on the minimal retry
  if (!minimal && /gpt-oss|qwen/i.test(model)) body.reasoning_effort = effort;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45000);
  try {
    const res = await fetch(URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = fail(data?.error?.message || `Groq request failed (${res.status})`, res.status === 401 ? 503 : 502);
      e.httpStatus = res.status;
      e.code = data?.error?.code;
      e.retryAfter = Number(res.headers.get('retry-after')) || 0;
      throw e;
    }
    return extractJson(data?.choices?.[0]?.message?.content);
  } catch (e) {
    if (e.name === 'AbortError') throw Object.assign(fail('AI took too long, try again', 504), { httpStatus: 504 });
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Ask Groq for JSON. Resilient to the usual failure modes:
 *  - 429 rate limit      → waits (retry-after, max 8s) and retries, then tries the fallback model
 *  - json_validate_failed / bad JSON → retries once
 *  - 400 on a param      → retries without optional params
 *  - model unavailable   → falls back to GROQ_FALLBACK_MODEL
 */
export async function askJson(system, prompt, { maxTokens = 4096 } = {}) {
  const { key, model, fallback } = cfg();
  if (!key) throw fail('GROQ_API_KEY is not set on the server', 503);

  const attempts = [
    { model },
    { model, retry: true },
    ...(fallback && fallback !== model ? [{ model: fallback, minimal: true }] : []),
  ];

  let lastErr;
  for (const a of attempts) {
    try {
      return await request(a.model, system, prompt, { minimal: a.minimal || (a.retry && lastErr?.httpStatus === 400), maxTokens });
    } catch (e) {
      lastErr = e;
      if (e.httpStatus === 401) throw fail('Groq rejected the API key. Check GROQ_API_KEY', 503);
      if (e.httpStatus === 429) await sleep(Math.min((e.retryAfter || 2) * 1000, 8000));
      console.warn(`[groq] ${a.model} failed: ${e.message}`);
    }
  }
  if (lastErr?.httpStatus === 429) throw fail('AI is busy (rate limit). Try again in a minute', 429);
  throw lastErr;
}
