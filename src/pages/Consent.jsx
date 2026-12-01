// One-time screen for accounts made before age + terms existed (or after the terms change):
// date of birth (once, can't be changed) and agreeing to the current Terms / Privacy Policy.
import { useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { LEGAL } from '../legal';
import { AuthBrand } from './Auth';

export function maxDob() {
  const d = new Date();
  d.setFullYear(d.getFullYear() - LEGAL.minAge);
  return d.toISOString().slice(0, 10);
}

export default function Consent() {
  const { user, setUser, logout } = useAuth();
  const needDob = !user.dob;
  const [dob, setDob] = useState('');
  const [agree, setAgree] = useState(false);
  const [err, setErr] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [busy, setBusy] = useState(false);

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const d = await api('/auth/consent', { method: 'POST', body: { ...(needDob ? { dob } : {}), acceptTerms: true } });
      setUser(d.user);
    } catch (ex) {
      if (ex.status === 403) setBlocked(true);
      setErr(ex.message);
      setBusy(false);
    }
  };

  if (blocked) {
    return (
      <div className="ob">
        <div className="ob-art short"><img src="/scenes/backwaters.webp" alt="" className="on" /><AuthBrand /></div>
        <div className="ob-sheet">
          <div className="ob-copy">
            <h1>TripMate is for adults</h1>
            <p>You need to be {LEGAL.minAge} or older to use TripMate. If you entered your date of birth by mistake, contact {LEGAL.email}.</p>
          </div>
          <div className="ob-bottom"><button className="ob-btn" onClick={logout}>Log out</button></div>
        </div>
      </div>
    );
  }

  return (
    <div className="ob">
      <div className="ob-art short"><img src="/scenes/backwaters.webp" alt="" className="on" /><AuthBrand /></div>
      <form className="ob-sheet" onSubmit={save}>
        <div className="ob-copy">
          <h1>{needDob ? 'One quick thing' : 'We updated our terms'}</h1>
          <p>{needDob ? `Before you carry on, please confirm your age and agree to our terms. TripMate is for people aged ${LEGAL.minAge} and over.` : 'Please read and agree to the latest Terms of Service and Privacy Policy to keep using TripMate.'}</p>
        </div>
        <div className="ob-fields">
          {needDob && (
            <label className="ob-field">
              <span>Date of birth</span>
              <input type="date" value={dob} max={maxDob()} min="1900-01-01" onChange={(e) => { setErr(''); setDob(e.target.value); }} required />
              <span className="ob-hint">This can't be changed later, so please check it.</span>
            </label>
          )}
          <label className="tickbox ob-agree">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            <span>I agree to the <a href="/terms" target="_blank" rel="noreferrer">Terms of Service</a>, <a href="/privacy" target="_blank" rel="noreferrer">Privacy Policy</a> and <a href="/guidelines" target="_blank" rel="noreferrer">Community Guidelines</a>.</span>
          </label>
          {err && <div className="ob-err" role="alert">{err}</div>}
        </div>
        <div className="ob-bottom">
          <button className="ob-btn" disabled={busy || !agree || (needDob && !dob)}>{busy ? 'Saving…' : 'Continue'}</button>
          <p className="ob-foot">Not {user.name.split(' ')[0]}? <button type="button" className="ob-link" onClick={logout}>Log out</button></p>
        </div>
      </form>
    </div>
  );
}
