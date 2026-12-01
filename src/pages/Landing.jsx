// PC landing page for logged-out visitors: top bar, hero, features, how it works, footer.
// Phones keep the one-screen welcome in Auth.jsx.
import { useEffect, useRef, useState } from 'react';
import Logo from '../components/Logo';
import { SectionIcon } from '../components/ui';

const FEATURES = [
  { icon: 'stays', title: 'Find stays', text: 'Hotels, villas and Airbnbs with real guest ratings, filtered by price and distance.' },
  { icon: 'travel', title: 'Compare travel', text: 'Flights, trains, buses and road trips side by side: cheapest, fastest and our pick.' },
  { icon: 'explore', title: 'A local guide', text: 'Ask for sunset bars, cafes or things to do and get real places near your stay.' },
  { icon: 'budget', title: 'Budget that splits itself', text: 'Add what you spend and see everyone’s share, no spreadsheets.' },
  { icon: 'chat', title: 'Group chat & polls', text: 'Talk it out, share stays and plans, and vote when you can’t decide.' },
  { icon: 'suggest', title: 'The host stays in charge', text: 'Mates suggest changes; the host approves what goes into the plan.' },
];

const NAV = [
  ['home', 'Home'],
  ['explore', 'Explore'],
  ['trips', 'Trips'],
  ['itinerary', 'Itinerary'],
];

export default function Landing({ onLogin, onSignup, legal }) {
  const [active, setActive] = useState('home');
  const root = useRef(null);

  // highlight the menu item for the section in view
  useEffect(() => {
    const els = NAV.map(([id]) => document.getElementById(`lp-${id}`)).filter(Boolean);
    const io = new IntersectionObserver(
      (entries) => {
        const seen = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (seen) setActive(seen.target.id.replace('lp-', ''));
      },
      { rootMargin: '-40% 0px -50% 0px', threshold: [0, 0.25, 0.5] }
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  const go = (id) => {
    setActive(id);
    document.getElementById(`lp-${id}`)?.scrollIntoView({ behavior: 'smooth', block: id === 'home' ? 'start' : 'center' });
  };

  return (
    <div className="lp" ref={root}>
      <header className="lp-bar">
        <button type="button" className="lp-logo" onClick={() => go('home')} aria-label="TripMate home"><Logo height={34} /></button>
        <nav className="lp-nav" aria-label="Sections">
          {NAV.map(([id, label]) => (
            <button key={id} type="button" className={active === id ? 'on' : ''} onClick={() => go(id)}>{label}</button>
          ))}
        </nav>
        <div className="lp-auth">
          <button type="button" className="lp-btn ghost" onClick={onLogin}>Log In</button>
          <button type="button" className="lp-btn dark" onClick={onSignup}>Sign Up</button>
        </div>
      </header>

      <section id="lp-home" className="lp-hero">
        <div className="lp-hero-text">
          <h1>Plan your next trip with your mates.</h1>
          <p>One place for the whole group: where you stay, how you get there and what you do.</p>
          <div className="lp-cta">
            <button type="button" className="lp-btn dark big" onClick={onSignup}>
              Get Started
              <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
            <button type="button" className="lp-btn ghost big" onClick={() => go('explore')}>Explore Places</button>
          </div>
        </div>
        <div className="lp-hero-art">
          <img src="/scenes/backwaters.webp" alt="A houseboat on the Kerala backwaters, lined with palm trees" />
        </div>
      </section>

      <section id="lp-explore" className="lp-section">
        <h2>Everything your group needs</h2>
        <p className="lp-lead">From the first “where should we go?” to splitting the last dinner bill.</p>
        <div className="lp-grid">
          {FEATURES.map((f) => (
            <article key={f.title} className="lp-card">
              <span className="lp-card-ico"><SectionIcon id={f.icon} /></span>
              <h3>{f.title}</h3>
              <p>{f.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section id="lp-trips" className="lp-split">
        <div className="lp-split-art"><img src="/scenes/rajasthan.webp" alt="" /></div>
        <div className="lp-split-text">
          <span className="lp-kicker">Trips</span>
          <h2>All your trips, planned together</h2>
          <ul>
            <li>Invite mates with a link, see everyone on the trip</li>
            <li>Stays, tickets and costs in one shared plan</li>
            <li>Each trip gets its own illustrated cover</li>
          </ul>
          <button type="button" className="lp-btn dark" onClick={onSignup}>Start a trip</button>
        </div>
      </section>

      <section id="lp-itinerary" className="lp-split reverse">
        <div className="lp-split-art"><img src="/scenes/japan.webp" alt="" /></div>
        <div className="lp-split-text">
          <span className="lp-kicker">Itinerary</span>
          <h2>Day by day, sorted</h2>
          <ul>
            <li>Flights, check-ins and plans line up on a timeline</li>
            <li>Save places and drop them into any day and time</li>
            <li>Share a whole day’s plan in the group chat</li>
          </ul>
          <button type="button" className="lp-btn dark" onClick={onSignup}>Plan your days</button>
        </div>
      </section>

      <section className="lp-band">
        <h2>Ready to plan your next trip?</h2>
        <p>It’s free. Bring your mates.</p>
        <button type="button" className="lp-btn light big" onClick={onSignup}>Get Started</button>
      </section>

      <footer className="lp-foot">
        <Logo height={26} />
        <span>© {new Date().getFullYear()} TripMate</span>
        <nav>{legal}</nav>
      </footer>
    </div>
  );
}
