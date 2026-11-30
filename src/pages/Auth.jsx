import { useState } from 'react';
import { useAuth } from '../auth';
import Logo from '../components/Logo';
import UsernameField, { suggestHandle } from '../components/UsernameField';

export default function AuthPage() {
  const { auth } = useAuth();
  const joining = window.location.pathname.startsWith('/join/');
  const [mode, setMode] = useState(joining ? 'register' : 'login');
  const [form, setForm] = useState({ name: '', email: '', password: '', homeCity: '', handle: '' });
  const [handleTouched, setHandleTouched] = useState(false); // stop suggesting once you type your own
  const [handleOk, setHandleOk] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const setName = (e) => {
    const name = e.target.value;
    setForm((f) => ({ ...f, name, handle: handleTouched ? f.handle : suggestHandle(name) }));
  };

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    if (mode === 'register' && !handleOk) return setErr('Pick a username that is available');
    setBusy(true);
    try {
      await auth(mode, form);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrap">
      <div className="auth-hero">
        <h1 className="brand big auth-logo"><Logo height={72} ink="#fff" /></h1>
        <h1>All your bookings in one place, plus ideas for what to do once you're there.</h1>
        <p>Add your hotels, Airbnbs, flights, trains and road trips. Get beach cafes, bars, parties and events near where you're staying.</p>
      </div>
      <form className="card auth-card" onSubmit={submit}>
        <div className="seg">
          <button type="button" className={mode === 'login' ? 'on' : ''} onClick={() => setMode('login')}>
            Log in
          </button>
          <button type="button" className={mode === 'register' ? 'on' : ''} onClick={() => setMode('register')}>
            Sign up
          </button>
        </div>
        {joining && <div className="join-hint">You've been invited to a trip. Log in or sign up to join.</div>}
        {mode === 'register' && (
          <>
            <label>Name<input value={form.name} onChange={setName} required /></label>
            <UsernameField
              value={form.handle}
              onChange={(h) => {
                setHandleTouched(true);
                setForm((f) => ({ ...f, handle: h }));
              }}
              onStatus={setHandleOk}
            />
            <label>Home city <span className="muted">(default "travelling from")</span>
              <input value={form.homeCity} onChange={set('homeCity')} placeholder="Mumbai" />
            </label>
          </>
        )}
        <label>Email<input type="email" value={form.email} onChange={set('email')} required /></label>
        <label>Password<input type="password" value={form.password} onChange={set('password')} minLength={6} required /></label>
        {err && <div className="error">{err}</div>}
        <button className="btn primary block" disabled={busy}>
          {busy ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Create account'}
        </button>
      </form>
    </div>
  );
}
