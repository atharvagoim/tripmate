// @username input with a live check (format + is it free). Used at sign-up and in Settings.
// `current` is your own handle (Settings), which always counts as available.
import { useEffect, useState } from 'react';
import { api } from '../api';

// Mirrors the server rules (api/db.js checkHandle) for instant feedback; the server has the final say.
export function handleError(h) {
  if (!h) return 'Pick a username';
  if (h.length < 3) return 'At least 3 characters';
  if (h.length > 20) return 'Up to 20 characters';
  if (!/^[a-z0-9._]+$/.test(h)) return 'Only letters, numbers, dots and underscores';
  if (/^\.|\.$/.test(h)) return "Can't start or end with a dot";
  if (h.includes('..')) return "Can't have two dots in a row";
  return '';
}
// "Riya Shah" -> "riya.shah"
export const suggestHandle = (name) =>
  (name || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 20);
export const cleanHandle = (v) => v.replace(/^@+/, '').replace(/\s+/g, '').toLowerCase();

export default function UsernameField({ value, onChange, current = '', onStatus, label = 'Username' }) {
  const [state, setState] = useState({ status: 'idle', msg: '' }); // idle | checking | ok | bad

  useEffect(() => {
    const h = value;
    const local = handleError(h);
    if (local) {
      setState({ status: h ? 'bad' : 'idle', msg: h ? local : '' });
      onStatus?.(false);
      return;
    }
    if (current && h === current) {
      setState({ status: 'idle', msg: '' });
      onStatus?.(true);
      return;
    }
    setState({ status: 'checking', msg: 'Checking…' });
    onStatus?.(false);
    let live = true;
    const t = setTimeout(async () => {
      try {
        const d = await api(`/handles/check?h=${encodeURIComponent(h)}`);
        if (!live) return;
        setState(d.ok ? { status: 'ok', msg: `@${d.handle} is available` } : { status: 'bad', msg: d.error });
        onStatus?.(Boolean(d.ok));
      } catch {
        if (!live) return;
        setState({ status: 'idle', msg: '' }); // can't check right now; the server checks on save
        onStatus?.(true);
      }
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [value, current]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <label className="uname">
      {label}
      <span className={`uname-box ${state.status}`}>
        <span className="uname-at">@</span>
        <input
          value={value}
          onChange={(e) => onChange(cleanHandle(e.target.value))}
          placeholder="your.name"
          maxLength={21}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoComplete="username"
          required
          aria-invalid={state.status === 'bad'}
        />
        {state.status === 'ok' && (
          <svg className="uname-tick" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>
        )}
      </span>
      {state.msg && <span className={`uname-msg ${state.status}`} role={state.status === 'bad' ? 'alert' : undefined}>{state.msg}</span>}
    </label>
  );
}
