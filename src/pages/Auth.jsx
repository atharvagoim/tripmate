// Sign in, slide by slide: welcome slides -> sign up one question per screen (or log in).
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth';
import Logo from '../components/Logo';
import UsernameField, { suggestHandle } from '../components/UsernameField';

const SLIDES = [
  { img: '/scenes/backwaters.webp', title: 'Plan your next trip with your mates', text: 'One place for the whole group: where you stay, how you get there and what you do.' },
  { img: '/scenes/mountains.webp', title: 'Stays, travel and plans, sorted', text: 'Find stays, compare flights, trains and buses, and line it all up day by day.' },
  { img: '/scenes/beach.webp', title: 'Decide together, split it fairly', text: 'Group chat, suggestions for the host to approve, and a budget that splits itself.' },
];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Steps of sign-up, one per screen
const STEPS = ['name', 'handle', 'email', 'password', 'city'];

export default function AuthPage() {
  const { auth } = useAuth();
  const joining = window.location.pathname.startsWith('/join/');
  const [screen, setScreen] = useState(joining ? 'signup' : 'intro'); // intro | signup | login
  const [slide, setSlide] = useState(0);
  const [step, setStep] = useState(0);
  const [form, setForm] = useState({ name: '', handle: '', email: '', password: '', homeCity: '' });
  const [handleTouched, setHandleTouched] = useState(false);
  const [handleOk, setHandleOk] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);

  const set = (k) => (e) => {
    setErr('');
    const v = e.target.value;
    setForm((f) => ({ ...f, [k]: v, ...(k === 'name' && !handleTouched ? { handle: suggestHandle(v) } : {}) }));
  };

  // focus the field on each new screen / step
  useEffect(() => {
    const t = setTimeout(() => inputRef.current?.focus(), 250);
    return () => clearTimeout(t);
  }, [screen, step]);

  const go = (s) => {
    setErr('');
    setScreen(s);
    setStep(0);
  };

  // --- welcome slides: swipe or tap the dots
  const touch = useRef(null);
  const onDown = (e) => (touch.current = e.clientX);
  const onUp = (e) => {
    if (touch.current == null) return;
    const dx = e.clientX - touch.current;
    touch.current = null;
    if (Math.abs(dx) < 40) return;
    setSlide((i) => Math.max(0, Math.min(SLIDES.length - 1, i + (dx < 0 ? 1 : -1))));
  };

  // --- sign up
  const stepName = STEPS[step];
  const valid = {
    name: form.name.trim().length > 0,
    handle: handleOk,
    email: EMAIL_RE.test(form.email.trim()),
    password: form.password.length >= 6,
    city: true,
  }[stepName];

  const submitSignup = async () => {
    setBusy(true);
    setErr('');
    try {
      await auth('register', { ...form, name: form.name.trim(), email: form.email.trim() });
    } catch (e) {
      setBusy(false);
      // send them back to the step that needs fixing
      if (e.field === 'handle') setStep(STEPS.indexOf('handle'));
      else if (/email/i.test(e.message)) setStep(STEPS.indexOf('email'));
      else if (/password/i.test(e.message)) setStep(STEPS.indexOf('password'));
      else if (/name/i.test(e.message)) setStep(0);
      setErr(e.message);
    }
  };
  const next = (e) => {
    e?.preventDefault();
    if (!valid || busy) return;
    if (step < STEPS.length - 1) {
      setErr('');
      setStep(step + 1);
    } else submitSignup();
  };
  const back = () => (step > 0 ? (setErr(''), setStep(step - 1)) : go(joining ? 'login' : 'intro'));

  // --- log in
  const login = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      await auth('login', { email: form.email.trim(), password: form.password });
    } catch (ex) {
      setErr(ex.message);
      setBusy(false);
    }
  };

  const first = form.name.trim().split(/\s+/)[0];

  // ---------------- screens ----------------
  if (screen === 'intro') {
    const s = SLIDES[slide];
    return (
      <div className="ob">
        <div className="ob-art tall" onPointerDown={onDown} onPointerUp={onUp}>
          {SLIDES.map((x, i) => (
            <img key={x.img} src={x.img} alt="" className={i === slide ? 'on' : ''} draggable="false" />
          ))}
          <span className="ob-logo"><Logo height={40} ink="#fff" /></span>
        </div>
        <div className="ob-sheet" onPointerDown={onDown} onPointerUp={onUp}>
          <div className="ob-dots" role="tablist" aria-label="Welcome slides">
            {SLIDES.map((_, i) => (
              <button key={i} role="tab" aria-selected={i === slide} aria-label={`Slide ${i + 1}`} className={i === slide ? 'on' : ''} onClick={() => setSlide(i)} />
            ))}
          </div>
          <div className="ob-copy" key={slide}>
            <h1>{s.title}</h1>
            <p>{s.text}</p>
          </div>
          <div className="ob-bottom">
            {slide < SLIDES.length - 1 ? (
              <button className="ob-btn" onClick={() => setSlide(slide + 1)}>Next</button>
            ) : (
              <button className="ob-btn" onClick={() => go('signup')}>Get Started</button>
            )}
            <p className="ob-foot">
              Already have an account? <button className="ob-link" onClick={() => go('login')}>Log in</button>
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (screen === 'login') {
    return (
      <div className="ob">
        <div className="ob-art">
          <img src="/scenes/backwaters.webp" alt="" className="on" />
          {!joining && <button className="ob-back" onClick={() => go('intro')} aria-label="Back"><Chevron /></button>}
        </div>
        <form className="ob-sheet" onSubmit={login}>
          <div className="ob-copy">
            <h1>Welcome back</h1>
            <p>{joining ? "You've been invited to a trip. Log in to join it." : 'Log in to see your trips.'}</p>
          </div>
          <div className="ob-fields">
            <label className="ob-field">
              <span>Email</span>
              <input ref={inputRef} type="email" autoComplete="email" inputMode="email" value={form.email} onChange={set('email')} placeholder="you@example.com" required />
            </label>
            <label className="ob-field">
              <span>Password</span>
              <span className="ob-pw">
                <input type={showPw ? 'text' : 'password'} autoComplete="current-password" value={form.password} onChange={set('password')} placeholder="Your password" required />
                <button type="button" className="ob-eye" onClick={() => setShowPw((v) => !v)}>{showPw ? 'Hide' : 'Show'}</button>
              </span>
            </label>
            {err && <div className="ob-err" role="alert">{err}</div>}
          </div>
          <div className="ob-bottom">
            <button className="ob-btn" disabled={busy || !form.email.trim() || !form.password}>{busy ? 'Logging in…' : 'Log in'}</button>
            <p className="ob-foot">
              New here? <button type="button" className="ob-link" onClick={() => go('signup')}>Create an account</button>
            </p>
          </div>
        </form>
      </div>
    );
  }

  // sign up
  const Q = {
    name: { title: joining ? "You're invited! What's your name?" : "What's your name?", text: 'This is how your trip mates will see you.' },
    handle: { title: `Pick a username${first ? `, ${first}` : ''}`, text: 'Mates can find you by your @username. You can change it later.' },
    email: { title: "What's your email?", text: "You'll log in with it. Nobody else on TripMate can see it." },
    password: { title: 'Create a password', text: 'At least 6 characters.' },
    city: { title: 'Where do you usually travel from?', text: "We'll fill it in as your starting point. You can skip this." },
  }[stepName];

  return (
    <div className="ob">
      <div className="ob-art short">
        <img src="/scenes/backwaters.webp" alt="" className="on" />
        <button className="ob-back" onClick={back} aria-label="Back"><Chevron /></button>
      </div>
      <form className="ob-sheet" onSubmit={next}>
        <div className="ob-progress" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
          {STEPS.map((s, i) => <i key={s} className={i <= step ? 'on' : ''} />)}
        </div>
        <div className="ob-copy" key={stepName}>
          <h1>{Q.title}</h1>
          <p>{Q.text}</p>
        </div>
        <div className="ob-fields" key={`f-${stepName}`}>
          {stepName === 'name' && (
            <label className="ob-field">
              <span>Full name</span>
              <input ref={inputRef} value={form.name} onChange={set('name')} placeholder="Riya Shah" autoComplete="name" maxLength={60} />
            </label>
          )}
          {stepName === 'handle' && (
            <div className="ob-uname">
              <UsernameField
                value={form.handle}
                onChange={(h) => {
                  setErr('');
                  setHandleTouched(true);
                  setForm((f) => ({ ...f, handle: h }));
                }}
                onStatus={setHandleOk}
              />
            </div>
          )}
          {stepName === 'email' && (
            <label className="ob-field">
              <span>Email</span>
              <input ref={inputRef} type="email" inputMode="email" autoComplete="email" value={form.email} onChange={set('email')} placeholder="you@example.com" />
            </label>
          )}
          {stepName === 'password' && (
            <label className="ob-field">
              <span>Password</span>
              <span className="ob-pw">
                <input ref={inputRef} type={showPw ? 'text' : 'password'} autoComplete="new-password" value={form.password} onChange={set('password')} placeholder="At least 6 characters" />
                <button type="button" className="ob-eye" onClick={() => setShowPw((v) => !v)}>{showPw ? 'Hide' : 'Show'}</button>
              </span>
              {form.password && form.password.length < 6 && <span className="ob-hint">{6 - form.password.length} more character{6 - form.password.length === 1 ? '' : 's'}</span>}
            </label>
          )}
          {stepName === 'city' && (
            <label className="ob-field">
              <span>Home city</span>
              <input ref={inputRef} value={form.homeCity} onChange={set('homeCity')} placeholder="Mumbai" autoComplete="address-level2" maxLength={80} />
            </label>
          )}
          {err && <div className="ob-err" role="alert">{err}</div>}
        </div>
        <div className="ob-bottom">
          <button className="ob-btn" disabled={!valid || busy}>
            {busy ? 'Creating your account…' : step === STEPS.length - 1 ? (form.homeCity.trim() ? 'Create account' : 'Skip and create account') : 'Next'}
          </button>
          <p className="ob-foot">
            Already have an account? <button type="button" className="ob-link" onClick={() => go('login')}>Log in</button>
          </p>
        </div>
      </form>
    </div>
  );
}

function Chevron() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
