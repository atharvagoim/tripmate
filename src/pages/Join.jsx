// Landing page for a shared invite link: /join/:code
// The trip's drawing fills the screen, a boarding-pass invitation slides up, and joining sets off confetti.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { Avatar } from '../components/Mates';

const DAY = 86400000;
const shortDate = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const range = (a, b) => (!a ? 'TBD' : !b || shortDate(a) === shortDate(b) ? shortDate(a) : `${shortDate(a)} – ${shortDate(b)}`);
function countdown(start, end) {
  if (!start) return null;
  const today = new Date(new Date().toDateString()).getTime();
  const s = new Date(new Date(start).toDateString()).getTime();
  const e = new Date(new Date(end || start).toDateString()).getTime();
  if (e < today) return 'Trip done';
  if (s <= today) return 'Happening now!';
  const days = Math.round((s - today) / DAY);
  return days === 1 ? 'Tomorrow!' : `In ${days} days`;
}
// 3-letter "airport code" style label for the boarding pass
const code3 = (place) => (place || '').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || '···';

// A burst of confetti pieces (pure CSS animation), shown while joining
function Confetti() {
  const colors = ['#0ac1fb', '#0082e6', '#f92222', '#ffc42e', '#34c759', '#ff7ab6'];
  return (
    <div className="confetti" aria-hidden="true">
      {Array.from({ length: 70 }, (_, i) => (
        <i
          key={i}
          style={{
            '--x': `${Math.round(Math.random() * 100)}vw`,
            '--drift': `${Math.round((Math.random() - 0.5) * 220)}px`,
            '--spin': `${Math.round(Math.random() * 900 - 450)}deg`,
            '--delay': `${(Math.random() * 0.35).toFixed(2)}s`,
            '--dur': `${(1.4 + Math.random() * 1.1).toFixed(2)}s`,
            background: colors[i % colors.length],
            borderRadius: i % 3 === 0 ? '50%' : '2px',
          }}
        />
      ))}
    </div>
  );
}

export default function Join() {
  const { code } = useParams();
  const nav = useNavigate();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [party, setParty] = useState(false);

  useEffect(() => {
    api(`/trips/join/${encodeURIComponent(code)}`)
      .then((d) => (d.already ? nav(`/trips/${d.trip._id}`, { replace: true }) : setData(d)))
      .catch((e) => setErr(e.message));
  }, [code, nav]);

  const join = async () => {
    setBusy(true);
    try {
      const d = await api(`/trips/join/${encodeURIComponent(code)}`, { method: 'POST' });
      setParty(true); // confetti, then into the trip
      setTimeout(() => nav(`/trips/${d.tripId}`, { replace: true }), 1500);
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  };

  if (err)
    return (
      <div className="jn jn-error">
        <h2>{err}</h2>
        <p>Ask whoever sent it for a new link.</p>
        <Link to="/" className="jn-btn">Go to your trips</Link>
      </div>
    );
  if (!data) return <div className="spinner" />;

  const t = data.trip;
  const when = countdown(t.startDate, t.endDate);
  const going = t.mates + 1;
  const extra = going - (t.faces?.length || 0);

  return (
    <div className="jn">
      <div className="jn-hero" style={t.cover ? { backgroundImage: `url("${t.cover.url}")`, backgroundPosition: `center ${t.cover.focus ?? 55}%` } : undefined}>
        <div className="jn-hero-fade" />
      </div>
      {when && <span className="jn-when jn-when-top">{when}</span>}

      <div className={`jn-pass ${party ? 'boarded' : ''}`}>
        <div className="jn-host">
          {t.host && <Avatar name={t.host.name} src={t.host.avatar} size={52} />}
          <div className="jn-host-name"><b>{t.ownerName}</b> invited you to</div>
          <h1 className="jn-title">{t.title}</h1>
        </div>

        <div className="jn-route">
          <div className="jn-stop">
            <span className="jn-code">{code3(t.origin)}</span>
            <span className="jn-place">{t.origin || 'Your city'}</span>
          </div>
          <div className="jn-path" aria-hidden="true">
            <span className="jn-dash" />
            <span className="jn-plane"><svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15.5v-2l-8-5V3.8a1.5 1.5 0 0 0-3 0V8.5l-8 5v2l8-2.5V18l-2.2 1.6V21l3.7-1 3.7 1v-1.4L13 18v-5z" fill="currentColor" /></svg></span>
            <span className="jn-dash" />
          </div>
          <div className="jn-stop right">
            <span className="jn-code">{code3(t.destination || t.title)}</span>
            <span className="jn-place">{t.destination || t.title}</span>
          </div>
        </div>

        <div className="jn-perf" aria-hidden="true" />

        <div className="jn-details">
          <div><span>Dates</span><b>{range(t.startDate, t.endDate)}</b></div>
          <div><span>Going</span><b>{going} {going === 1 ? 'person' : 'people'}</b></div>
        </div>

        {t.faces?.length > 0 && (
          <div className="jn-faces">
            {t.faces.map((p, i) => <Avatar key={i} name={p.name} src={p.avatar} size={34} />)}
            {extra > 0 && <span className="jn-more">+{extra}</span>}
            <span className="jn-faces-text">{going === 1 ? `${t.title} is waiting for you` : 'are already in. Hop on!'}</span>
          </div>
        )}

        <button className="jn-btn" onClick={join} disabled={busy}>
          {party ? "You're in!" : busy ? 'Joining…' : 'Join the trip'}
        </button>
        <Link to="/" className="jn-later">Maybe later</Link>
      </div>

      {party && <Confetti />}
    </div>
  );
}
