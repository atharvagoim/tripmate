// /terms, /privacy, /guidelines: readable whether or not you're logged in.
import { Link } from 'react-router-dom';
import { DOCS, LEGAL } from '../legal';

export default function Legal({ doc }) {
  const d = DOCS[doc];
  const back = () => (window.history.length > 1 ? window.history.back() : (window.location.href = '/'));
  return (
    <div className="legal">
      <div className="legal-top">
        <button className="legal-back" onClick={back} aria-label="Back">
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      </div>
      <h1>{d.title}</h1>
      <p className="legal-date">Last updated {LEGAL.updated}</p>
      <p className="legal-intro">{d.intro}</p>
      {d.sections.map((s) => (
        <section key={s.h}>
          <h2>{s.h}</h2>
          {(s.p || []).map((t, i) => <p key={i}>{t}</p>)}
          {s.items && <ul>{s.items.map((t, i) => <li key={i}>{t}</li>)}</ul>}
        </section>
      ))}
      <nav className="legal-nav">
        {doc !== 'terms' && <Link to="/terms">Terms of Service</Link>}
        {doc !== 'privacy' && <Link to="/privacy">Privacy Policy</Link>}
        {doc !== 'guidelines' && <Link to="/guidelines">Community Guidelines</Link>}
      </nav>
    </div>
  );
}
