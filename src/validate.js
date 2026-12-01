// Client-side checks that mirror server/lib/validate.js, for instant feedback. The server has the final say.
import { createElement as h } from 'react';

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// New passwords: 8+ characters, a letter and a number
export const passwordRules = (pw = '') => [
  { ok: pw.length >= 8, text: 'At least 8 characters' },
  { ok: /\p{L}/u.test(pw), text: 'A letter' },
  { ok: /\d/.test(pw), text: 'A number' },
];
export const passwordOk = (pw) => passwordRules(pw).every((r) => r.ok) && pw.length <= 128;

// The little checklist under a new-password field
export function PasswordChecklist({ value }) {
  return h(
    'ul',
    { className: 'pw-rules', 'aria-label': 'Password rules' },
    passwordRules(value).map((r) =>
      h('li', { key: r.text, className: r.ok ? 'ok' : '' },
        h('svg', { width: 12, height: 12, viewBox: '0 0 24 24', 'aria-hidden': 'true' },
          r.ok
            ? h('path', { d: 'm5 12.5 4.5 4.5L19 7.5', fill: 'none', stroke: 'currentColor', strokeWidth: 3.2, strokeLinecap: 'round', strokeLinejoin: 'round' })
            : h('circle', { cx: 12, cy: 12, r: 5, fill: 'none', stroke: 'currentColor', strokeWidth: 2.4 })),
        r.text)
    )
  );
}

export function nameError(v = '') {
  const s = v.trim();
  if (!s) return 'Name is required';
  if (s.length > 60) return 'Name can be up to 60 characters';
  if (!/\p{L}/u.test(s)) return 'Name needs at least one letter';
  if (/[<>{}]/.test(s)) return "Name can't contain < > { }";
  return '';
}
