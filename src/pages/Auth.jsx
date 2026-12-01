// Sign in, slide by slide: welcome slides -> sign up one question per screen (or log in).
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth';
import { api } from '../api';
import Logo from '../components/Logo';
import UsernameField, { suggestHandle } from '../components/UsernameField';
import { maxDob } from './Consent';
import { LEGAL } from '../legal';
import { PasswordChecklist, passwordOk, nameError } from '../validate';
import Landing from './Landing';
import { useIsDesktop } from '../useDesktop';

// One welcome screen, then Get Started -> sign up (add entries here to make it a swipeable carousel again)
const SLIDES = [
  { img: '/scenes/backwaters.webp', title: 'Decide together, split it fairly', text: 'Plan stays, travel and days out with your mates, chat as a group and let the budget split itself.' },
];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Steps of sign-up, one per screen
const STEPS = ['name', 'dob', 'handle', 'email', 'password', 'city'];
// Age in whole years from "YYYY-MM-DD"
const ageOf = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  const now = new Date();
  let a = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) a--;
  return a;
};

export default function AuthPage() {
  const { auth } = useAuth();
  const joining = window.location.pathname.startsWith('/join/');
  const resetToken = window.location.pathname === '/reset' ? new URLSearchParams(window.location.search).get('token') || '' : '';
  const [screen, setScreen] = useState(resetToken ? 'reset' : joining ? 'signup' : 'intro'); // intro | signup | login | forgot | sent | reset
  const [confirmPw, setConfirmPw] = useState('');
  const [slide, setSlide] = useState(0);
  const [step, setStep] = useState(0);
  const [form, setForm] = useState({ name: '', handle: '', email: '', password: '', homeCity: '', dob: '' });
  const [agree, setAgree] = useState(false);
  const [underage, setUnderage] = useState(false);
  const [handleTouched, setHandleTouched] = useState(false);
  const [handleOk, setHandleOk] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);
  const desk = useIsDesktop();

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
    name: !nameError(form.name),
    dob: /^\d{4}-\d{2}-\d{2}$/.test(form.dob),
    handle: handleOk,
    email: EMAIL_RE.test(form.email.trim()),
    password: passwordOk(form.password),
    city: agree,
  }[stepName];

  const submitSignup = async () => {
    setBusy(true);
    setErr('');
    try {
      await auth('register', { ...form, name: form.name.trim(), email: form.email.trim(), acceptTerms: agree });
    } catch (e) {
      setBusy(false);
      // send them back to the step that needs fixing
      if (e.field === 'dob' && e.status === 403) return setUnderage(true);
      if (e.field === 'dob') setStep(STEPS.indexOf('dob'));
      else if (e.field === 'handle') setStep(STEPS.indexOf('handle'));
      else if (/email/i.test(e.message)) setStep(STEPS.indexOf('email'));
      else if (/password/i.test(e.message)) setStep(STEPS.indexOf('password'));
      else if (/name/i.test(e.message)) setStep(0);
      setErr(e.message);
    }
  };
  const next = (e) => {
    e?.preventDefault();
    if (!valid || busy) return;
    if (stepName === 'dob' && ageOf(form.dob) < LEGAL.minAge) return setUnderage(true);
    if (stepName === 'email') {
      setBusy(true);
      setErr('');
      api('/auth/check-email', { method: 'POST', body: { email: form.email.trim() } })
        .then((d) => (d.ok ? setStep(step + 1) : setErr(d.error)))
        .catch(() => setStep(step + 1)) // can't check right now: the server checks again on sign-up
        .finally(() => setBusy(false));
      return;
    }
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
      await auth('login', { login: form.email.trim(), password: form.password });
    } catch (ex) {
      setErr(ex.message);
      setBusy(false);
    }
  };

  const forgot = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      await api('/auth/forgot', { method: 'POST', body: { login: form.email.trim() } });
      setScreen('sent');
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  };
  const reset = async (e) => {
    e.preventDefault();
    if (form.password !== confirmPw) return setErr("The two passwords don't match");
    setBusy(true);
    setErr('');
    try {
      await auth('reset', { token: resetToken, password: form.password });
      window.history.replaceState(null, '', '/'); // the link is used up; land on the home page
    } catch (ex) {
      setErr(ex.message);
      setBusy(false);
    }
  };

  const first = form.name.trim().split(/\s+/)[0];

  // ---------------- screens ----------------
  // PC: a full landing page instead of the one-screen welcome
  if (screen === 'intro' && desk) {
    return (
      <Landing
        onLogin={() => go('login')}
        onSignup={() => go('signup')}
        legal={<><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href="/guidelines">Guidelines</a></>}
      />
    );
  }
  if (screen === 'intro') {
    const s = SLIDES[slide];
    return (
      <div className="ob">
        <div className="ob-art tall" onPointerDown={onDown} onPointerUp={onUp}>
          {SLIDES.map((x, i) => (
            <img key={x.img} src={x.img} alt="" className={i === slide ? 'on' : ''} draggable="false" />
          ))}
          <span className="ob-logo"><Logo height={40} ink="#fff" /></span>
          <AuthBrand />
        </div>
        <div className="ob-sheet" onPointerDown={onDown} onPointerUp={onUp}>
          {SLIDES.length > 1 && <div className="ob-dots" role="tablist" aria-label="Welcome slides">
            {SLIDES.map((_, i) => (
              <button key={i} role="tab" aria-selected={i === slide} aria-label={`Slide ${i + 1}`} className={i === slide ? 'on' : ''} onClick={() => setSlide(i)} />
            ))}
          </div>}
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
            <p className="ob-legal"><a href="/terms">Terms</a> · <a href="/privacy">Privacy</a> · <a href="/guidelines">Guidelines</a></p>
          </div>
        </div>
      </div>
    );
  }

  if (screen === 'forgot' || screen === 'sent') {
    const sent = screen === 'sent';
    return (
      <div className="ob">
        <div className="ob-art short">
          <img src="/scenes/backwaters.webp" alt="" className="on" />
          <AuthBrand />
          <button className="ob-back" onClick={() => { setErr(''); setScreen('login'); }} aria-label="Back"><Chevron /></button>
        </div>
        <form className="ob-sheet" onSubmit={sent ? (e) => { e.preventDefault(); setScreen('login'); } : forgot}>
          <div className="ob-copy" key={screen}>
            <h1>{sent ? 'Check your email' : 'Forgot your password?'}</h1>
            <p>
              {sent
                ? <>If there's an account for <b>{form.email.trim()}</b>, we've sent a link to its email to reset the password. It expires in 30 minutes. Check your spam folder too.</>
                : "Enter your email or username and we'll email you a link to choose a new password."}
            </p>
          </div>
          {!sent && (
            <div className="ob-fields">
              <label className="ob-field">
                <span>Email or username</span>
                <input ref={inputRef} type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} value={form.email} onChange={set('email')} placeholder="you@example.com or @username" required />
              </label>
              {err && <div className="ob-err" role="alert">{err}</div>}
            </div>
          )}
          <div className="ob-bottom">
            {sent ? (
              <>
                <button className="ob-btn">Back to log in</button>
                <p className="ob-foot">Didn't get it? <button type="button" className="ob-link" onClick={() => setScreen('forgot')}>Send again</button></p>
              </>
            ) : (
              <button className="ob-btn" disabled={busy || form.email.trim().length < 3}>{busy ? 'Sending…' : 'Send reset link'}</button>
            )}
          </div>
        </form>
      </div>
    );
  }

  if (screen === 'reset') {
    const strong = passwordOk(form.password);
    return (
      <div className="ob">
        <div className="ob-art short">
          <img src="/scenes/backwaters.webp" alt="" className="on" />
          <AuthBrand />
        </div>
        <form className="ob-sheet" onSubmit={reset}>
          <div className="ob-copy">
            <h1>Choose a new password</h1>
            <p>At least 8 characters with a letter and a number. You'll be logged in straight after.</p>
          </div>
          <div className="ob-fields">
            <label className="ob-field">
              <span>New password</span>
              <span className="ob-pw">
                <input ref={inputRef} type={showPw ? 'text' : 'password'} autoComplete="new-password" value={form.password} onChange={set('password')} placeholder="At least 6 characters" />
                <button type="button" className="ob-eye" onClick={() => setShowPw((v) => !v)}>{showPw ? 'Hide' : 'Show'}</button>
              </span>
              <PasswordChecklist value={form.password} />
            </label>
            <label className="ob-field">
              <span>Type it again</span>
              <input type={showPw ? 'text' : 'password'} autoComplete="new-password" value={confirmPw} onChange={(e) => { setErr(''); setConfirmPw(e.target.value); }} placeholder="Same password" />
            </label>
            {err && (
              <div className="ob-err" role="alert">
                {err}{' '}
                {/expired|used/i.test(err) && <button type="button" className="ob-link" onClick={() => { window.history.replaceState(null, '', '/'); setErr(''); setScreen('forgot'); }}>Get a new link</button>}
              </div>
            )}
          </div>
          <div className="ob-bottom">
            <button className="ob-btn" disabled={busy || !strong || !confirmPw}>{busy ? 'Saving…' : 'Save and log in'}</button>
          </div>
        </form>
      </div>
    );
  }

  if (screen === 'login') {
    return (
      <div className="ob">
        <div className="ob-art">
          <img src="/scenes/backwaters.webp" alt="" className="on" />
          <AuthBrand />
          {!joining && <button className="ob-back" onClick={() => go('intro')} aria-label="Back"><Chevron /></button>}
        </div>
        <form className="ob-sheet" onSubmit={login}>
          <div className="ob-copy">
            <h1>Welcome back</h1>
            <p>{joining ? "You've been invited to a trip. Log in to join it." : 'Log in to see your trips.'}</p>
          </div>
          <div className="ob-fields">
            <label className="ob-field">
              <span>Email or username</span>
              <input ref={inputRef} type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} value={form.email} onChange={set('email')} placeholder="you@example.com or @username" required />
            </label>
            <label className="ob-field">
              <span>Password</span>
              <span className="ob-pw">
                <input type={showPw ? 'text' : 'password'} autoComplete="current-password" value={form.password} onChange={set('password')} placeholder="Your password" required />
                <button type="button" className="ob-eye" onClick={() => setShowPw((v) => !v)}>{showPw ? 'Hide' : 'Show'}</button>
              </span>
            </label>
            <button type="button" className="ob-link ob-forgot" onClick={() => { setErr(''); setScreen('forgot'); }}>Forgot password?</button>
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

  if (underage) {
    return (
      <div className="ob">
        <div className="ob-art short"><img src="/scenes/backwaters.webp" alt="" className="on" />
          <AuthBrand /></div>
        <div className="ob-sheet">
          <div className="ob-copy">
            <h1>Sorry, TripMate is for adults</h1>
            <p>You need to be {LEGAL.minAge} or older to create an account. We haven't saved anything you entered.</p>
          </div>
          <div className="ob-bottom">
            <button className="ob-btn" onClick={() => { setUnderage(false); setForm({ name: '', handle: '', email: '', password: '', homeCity: '', dob: '' }); setStep(0); setScreen('intro'); }}>OK</button>
          </div>
        </div>
      </div>
    );
  }

  // sign up
  const Q = {
    dob: { title: `When were you born${first ? `, ${first}` : ''}?`, text: `TripMate is for people aged ${LEGAL.minAge} and over. Your date of birth stays private and can't be changed later.` },
    name: { title: joining ? "You're invited! What's your name?" : "What's your name?", text: 'This is how your trip mates will see you.' },
    handle: { title: `Pick a username${first ? `, ${first}` : ''}`, text: 'Mates can find you by your @username. You can change it later.' },
    email: { title: "What's your email?", text: "You'll log in with it. Nobody else on TripMate can see it." },
    password: { title: 'Create a password', text: 'Use at least 8 characters with a letter and a number.' },
    city: { title: 'Last step', text: "Where do you usually travel from? We'll fill it in as your starting point (optional)." },
  }[stepName];

  return (
    <div className="ob">
      <div className="ob-art short">
        <img src="/scenes/backwaters.webp" alt="" className="on" />
          <AuthBrand />
        <button className="ob-back" onClick={back} aria-label="Back"><Chevron /></button>
      </div>
      <form className="ob-sheet" onSubmit={next} noValidate>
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
              {form.name.trim() && nameError(form.name) && <span className="ob-hint bad">{nameError(form.name)}</span>}
            </label>
          )}
          {stepName === 'dob' && (
            <label className="ob-field">
              <span>Date of birth</span>
              <input ref={inputRef} type="date" value={form.dob} max={maxDob()} min="1900-01-01" onChange={set('dob')} />
              <span className="ob-hint">Please check it: this can't be changed later.</span>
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
              <PasswordChecklist value={form.password} />
            </label>
          )}
          {stepName === 'city' && (
            <label className="ob-field">
              <span>Home city</span>
              <input ref={inputRef} value={form.homeCity} onChange={set('homeCity')} placeholder="Mumbai" autoComplete="address-level2" maxLength={80} />
            </label>
          )}
          {stepName === 'city' && (
            <label className="tickbox ob-agree">
              <input type="checkbox" checked={agree} onChange={(e) => { setErr(''); setAgree(e.target.checked); }} />
              <span>I'm {LEGAL.minAge} or older and I agree to the <a href="/terms" target="_blank" rel="noreferrer">Terms of Service</a>, <a href="/privacy" target="_blank" rel="noreferrer">Privacy Policy</a> and <a href="/guidelines" target="_blank" rel="noreferrer">Community Guidelines</a>.</span>
            </label>
          )}
          {err && <div className="ob-err" role="alert">{err}</div>}
        </div>
        <div className="ob-bottom">
          <button className="ob-btn" disabled={!valid || busy}>
            {busy ? 'Creating your account…' : step === STEPS.length - 1 ? 'Create account' : 'Next'}
          </button>
          <p className="ob-foot">
            Already have an account? <button type="button" className="ob-link" onClick={() => go('login')}>Log in</button>
          </p>
        </div>
      </form>
    </div>
  );
}


// PC only: the picture panel says what TripMate is (hidden on phones by CSS)
export function AuthBrand() {
  return (
    <div className="ob-brand" aria-hidden="true">
      <Logo height={40} ink="#fff" />
      <div className="ob-brand-bottom">
        <h2>Plan trips with your mates.</h2>
        <p>Stays, travel, budget, polls and group chat, all in one place.</p>
        <ul>
          <li>Group chat & polls</li>
          <li>Budget that splits itself</li>
          <li>Day-by-day itinerary</li>
        </ul>
      </div>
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
