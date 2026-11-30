// Explore as a chat with a local guide: ask for anything (or tap a suggestion), the guide replies with
// real places nearby as cards (Maps + Save), then offers follow-ups like "Show more".
// Uses the same /ai/trips/:id/suggest search as before.
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { CATEGORIES } from '../utils';
import { CategoryIcon } from './ui';

const FIRST = ['cafe', 'restaurant', 'bar', 'party'];
const SHOWN = CATEGORIES.filter((c) => !c.hidden);
const CHIPS = [...FIRST.map((id) => SHOWN.find((c) => c.id === id)).filter(Boolean), ...SHOWN.filter((c) => !FIRST.includes(c.id))];
const catLabel = (id) => CATEGORIES.find((c) => c.id === id)?.label || 'Place';
const kmText = (km) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(km < 10 ? 1 : 0)} km`);
let seq = 0;
const nextId = () => ++seq;

function PlaceCard({ p, from, saved, saving, onSave }) {
  return (
    <div className="xc-place">
      <div className="xc-place-top">
        <b className="xc-place-name">{p.name}</b>
        <span className="xc-tag"><CategoryIcon id={p.category} size={14} />{catLabel(p.category)}</span>
      </div>
      <div className="xc-place-meta">
        {p.distanceKm != null && <span>{kmText(p.distanceKm)} from {from}</span>}
        {p.rating ? <span>★ {Number(p.rating).toFixed(1)}</span> : null}
        {p.priceLevel ? <span>{p.priceLevel}</span> : null}
      </div>
      {p.description && <p className="xc-place-desc">{p.description}</p>}
      <div className="xc-place-actions">
        {p.mapsUrl && (
          <a className="xc-btn maps" href={p.mapsUrl} target="_blank" rel="noreferrer">
            <img className="xc-maps-ico" src="/ui/maps.png" alt="" aria-hidden="true" />
            Maps
          </a>
        )}
        <button className={`xc-btn ${saved ? 'on' : ''}`} onClick={onSave} disabled={saved || saving}>
          <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 3h11A1.5 1.5 0 0 1 19 4.5V21l-7-4.4L5 21V4.5A1.5 1.5 0 0 1 6.5 3z" fill={saved ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /></svg>
          {saved ? 'Saved' : saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </div>
  );
}

export default function ExploreChat({ trip, initialStay, initialCat, onSave }) {
  const stay = trip.stays.find((s) => s._id === initialStay) || trip.stays[0] || null;
  const placeName = (trip.destination || trip.title || 'your trip').split(',')[0];
  const [nearStay, setNearStay] = useState(Boolean(stay));
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [savingName, setSavingName] = useState('');
  const [messages, setMessages] = useState(() => [
    {
      id: nextId(),
      role: 'bot',
      text: `Hi! What are you in the mood for in ${placeName}?`,
      chips: CHIPS.map((c) => ({ label: c.label, cat: c.id })),
    },
  ]);
  const lastAsk = useRef(null); // { body, shown: [names] } for "Show more"
  const endRef = useRef(null);
  const savedNames = new Set(trip.saved.map((s) => s.name.toLowerCase()));

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages]);

  const ask = async ({ text, cat, more = false }) => {
    if (busy) return;
    const label = more ? 'Show me more' : text || catLabel(cat);
    const body = more
      ? { ...lastAsk.current.body, exclude: lastAsk.current.shown }
      : {
          query: text || undefined,
          categories: cat ? [cat] : [],
          stayId: stay?._id,
          nearStay: nearStay && Boolean(stay),
          count: 6,
        };
    const typingId = nextId();
    setMessages((m) => [...m.map((x) => ({ ...x, chips: undefined })), { id: nextId(), role: 'user', text: label }, { id: typingId, role: 'bot', typing: true }]);
    setBusy(true);
    try {
      const d = await api(`/ai/trips/${trip._id}/suggest`, { method: 'POST', body });
      const places = [...(d.suggestions || [])].sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
      const from = d.nearMe ? 'you' : d.center?.name?.split(',')[0] || placeName;
      lastAsk.current = { body, shown: [...(more ? lastAsk.current.shown : []), ...places.map((p) => p.name)], from };
      const what = cat ? catLabel(cat).toLowerCase() : 'places';
      const where = d.nearStay && d.center?.name ? `near ${d.center.name.split(',')[0]}` : `around ${d.city || placeName}`;
      const reply = places.length
        ? more
          ? places.length === 1 ? "Here's 1 more." : `Here are ${places.length} more.`
          : places.length === 1
            ? `Here's a good spot ${where}.`
            : `Here are ${places.length} ${what} ${where}, nearest first.`
        : more
          ? "That's everything I found for this. Try asking a different way."
          : "I couldn't find anything for that. Try different words or another category.";
      const others = CHIPS.filter((c) => c.id !== cat).slice(0, 3).map((c) => ({ label: c.label, cat: c.id }));
      setMessages((m) =>
        m.map((x) =>
          x.id === typingId
            ? { id: typingId, role: 'bot', text: reply, places, from, chips: [...(places.length ? [{ label: 'Show more', more: true }] : []), ...others] }
            : x
        )
      );
    } catch (e) {
      setMessages((m) =>
        m.map((x) => (x.id === typingId ? { id: typingId, role: 'bot', text: `Sorry, something went wrong: ${e.message}`, chips: CHIPS.slice(0, 4).map((c) => ({ label: c.label, cat: c.id })) } : x))
      );
    }
    setBusy(false);
  };

  useEffect(() => {
    if (initialCat && SHOWN.some((c) => c.id === initialCat)) ask({ cat: initialCat });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = async (p) => {
    setSavingName(p.name);
    try {
      await onSave({
        stayId: stay?._id,
        category: p.category,
        name: p.name,
        description: p.description,
        area: p.area,
        bestTime: p.bestTime,
        priceLevel: p.priceLevel,
        date: p.date,
        mapsUrl: p.mapsUrl,
        rating: p.rating,
        address: p.address,
      });
    } catch {
      /* the trip page shows errors */
    }
    setSavingName('');
  };

  const send = (e) => {
    e.preventDefault();
    const t = input.trim();
    if (!t) return;
    setInput('');
    ask({ text: t });
  };

  // Voice: the browser's speech recognition (Chrome, Edge, Safari). Words fill the box as you speak;
  // when you stop, the question is sent. Hidden where the browser can't do it.
  const Speech = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
  const [listening, setListening] = useState(false);
  const [micErr, setMicErr] = useState('');
  const recRef = useRef(null);
  useEffect(() => () => recRef.current?.abort(), []);
  const toggleMic = () => {
    if (listening) return recRef.current?.stop();
    if (!Speech || busy) return;
    setMicErr('');
    const rec = new Speech();
    rec.lang = navigator.language || 'en-IN';
    rec.interimResults = true;
    rec.continuous = false;
    let finalText = '';
    rec.onresult = (ev) => {
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const t = ev.results[i][0].transcript;
        if (ev.results[i].isFinal) finalText += t;
        else interim += t;
      }
      setInput((finalText + interim).trim());
    };
    rec.onerror = (ev) => {
      setMicErr(ev.error === 'not-allowed' || ev.error === 'service-not-allowed' ? 'Allow microphone access for this site to talk to the guide.' : ev.error === 'no-speech' ? "Didn't catch that. Tap the mic and try again." : '');
    };
    rec.onend = () => {
      setListening(false);
      recRef.current = null;
      const t = finalText.trim();
      if (t) {
        setInput('');
        ask({ text: t });
      }
    };
    recRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  };

  return (
    <div className="xc">
      <div className="xc-thread">
        {messages.map((m) =>
          m.role === 'user' ? (
            <div key={m.id} className="xc-row me"><div className="xc-bubble me">{m.text}</div></div>
          ) : (
            <div key={m.id} className="xc-row bot">
              <span className="xc-avatar" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24"><path d="M3 6.6l5.3-2.1 5.4 2.1 5.3-2.1 2 .8v13.6l-5.3 2.1-5.4-2.1-5.3 2.1-2-.8zM12 7.3a3.7 3.7 0 0 0-3.7 3.7c0 2.7 3.7 6.3 3.7 6.3s3.7-3.6 3.7-6.3A3.7 3.7 0 0 0 12 7.3zm0 2.4a1.3 1.3 0 1 1 0 2.6 1.3 1.3 0 0 1 0-2.6z" fill="currentColor" fillRule="evenodd" /></svg>
              </span>
              <div className="xc-bot">
                {m.typing ? (
                  <div className="xc-bubble bot xc-typing" aria-label="Finding places"><i /><i /><i /></div>
                ) : (
                  <>
                    <div className="xc-bubble bot">{m.text}</div>
                    {m.places?.length > 0 && (
                      <div className="xc-places">
                        {m.places.map((p) => (
                          <PlaceCard key={p.id || p.name} p={p} from={m.from} saved={savedNames.has(p.name.toLowerCase())} saving={savingName === p.name} onSave={() => save(p)} />
                        ))}
                      </div>
                    )}
                    {m.chips?.length > 0 && (
                      <div className="xc-chips">
                        {m.chips.map((c) => (
                          <button key={c.label} className="xc-chip" onClick={() => ask(c.more ? { more: true } : { cat: c.cat })} disabled={busy}>
                            {c.cat && <CategoryIcon id={c.cat} size={16} />}
                            {c.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )
        )}
        <div ref={endRef} />
      </div>

      <form className="xc-compose" onSubmit={send}>
        {stay && (
          <label className="tickbox xc-near-tick" title={`Search near ${stay.name}`}>
            <input type="checkbox" checked={nearStay} onChange={(e) => setNearStay(e.target.checked)} />
            Near my stay
          </label>
        )}
        <div className="xc-input">
          <input value={input} onChange={(e) => setInput(e.target.value)} placeholder={listening ? 'Listening…' : 'Ask for places, e.g. sunset bars'} aria-label="Ask the guide" enterKeyHint="send" />
          {Speech && (
            <button type="button" className={`xc-mic ${listening ? 'on' : ''}`} onClick={toggleMic} disabled={busy && !listening} aria-label={listening ? 'Stop listening' : 'Speak to the guide'} aria-pressed={listening}>
              <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3" fill="currentColor" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
            </button>
          )}
          <button className="xc-send" disabled={!input.trim() || busy} aria-label="Send">
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
        </div>
        {micErr && <div className="xc-mic-err" role="alert">{micErr}</div>}
      </form>
    </div>
  );
}
