// Home: your trips as collage cards (picture strip + frosted lower half + "+"), title, dates and faces
// underneath; a fanned-cards empty state; floating tab bar with a black "+" to plan a trip.
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import Modal from '../components/Modal';
import { TripForm } from '../components/Forms';
import { Avatar } from '../components/Mates';
import { usePhoto, fmtTripRange, sceneUrl, SCENE_TINT as TINT } from '../components/ui';
import { useUnreadDMs } from './Messages';
import Logo from '../components/Logo';
import BottomNav from '../components/BottomNav';

const isPast = (t) => t.endDate && new Date(t.endDate) < Date.now();

// "In 38 days" / "Tomorrow!" / "Happening now" / "Trip done"
const DAY = 86400000;
function tripWhen(t) {
  if (!t.startDate) return { text: 'Dates to plan', tone: 'soft' };
  const today = new Date(new Date().toDateString()).getTime();
  const start = new Date(new Date(t.startDate).toDateString()).getTime();
  const end = new Date(new Date(t.endDate || t.startDate).toDateString()).getTime();
  if (end < today) return { text: 'Trip done', tone: 'soft' };
  if (start <= today) return { text: 'Happening now', tone: 'live' };
  const days = Math.round((start - today) / DAY);
  if (days === 1) return { text: 'Tomorrow!', tone: 'soon' };
  if (days <= 7) return { text: `In ${days} days`, tone: 'soon' };
  if (days < 60) return { text: `In ${days} days`, tone: '' };
  return { text: `In ${Math.round(days / 30)} months`, tone: '' };
}


const bookings = (t) => {
  const n = (t.counts?.stays || 0) + (t.counts?.transports || 0);
  return n ? `${n} booking${n === 1 ? '' : 's'}` : 'Nothing booked yet';
};
const startText = (t) =>
  t.startDate ? new Date(t.startDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Dates to plan';

function TripCard({ t }) {
  const nav = useNavigate();
  const photo = usePhoto(t);
  const when = tripWhen(t);
  const img = photo?.url;
  const focus = photo?.focus ?? 55;
  const people = t.mates + 1;
  const extra = people - (t.faces?.length || 0);
  const [host, ...others] = t.faces || []; // the list sends the owner first
  const { user } = useAuth();
  // A face opens that person's profile (not the trip the row links to)
  const openProfile = (p) => (e) => {
    e.preventDefault();
    e.stopPropagation();
    nav(p.id === String(user.id) ? '/profile' : `/people/${p.id}`);
  };
  return (
    <article className="tcard-wrap">
      <Link to={`/trips/${t._id}`} className="tcard" style={{ '--tint': TINT[photo?.scene] || '#dfe6ee' }} aria-label={`${t.title}, ${fmtTripRange(t.startDate, t.endDate)}`}>
        {/* One landscape picture inside the card */}
        <div className="tcard-strip" aria-hidden="true">
          <span className="tcard-tile single" style={img ? { backgroundImage: `url("${img}")`, backgroundPosition: `center ${focus}%` } : undefined} />
        </div>
        <span className={`trip-when ${when.tone}`}>{when.tone === 'live' && <i aria-hidden="true" />}{when.text}</span>
        <button
          type="button"
          className="tcard-plus"
          aria-label={`Add to ${t.title}`}
          onClick={(e) => {
            e.preventDefault();
            nav(`/trips/${t._id}?add=1`);
          }}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" /></svg>
        </button>
      </Link>
      <Link to={`/trips/${t._id}`} className="tcard-info">
        <h2 className="tcard-title">{t.title}</h2>
        <div className="tcard-sub">
          {startText(t)} <i aria-hidden="true">•</i> {bookings(t)}
        </div>
        {/* Host's photo first ("Hosted by"), then the rest of the group */}
        <div className="tcard-host">
          {host && (
            <span className="face-link" role="link" tabIndex={0} aria-label={`${host.name}'s profile`} onClick={openProfile(host)} onKeyDown={(e) => e.key === 'Enter' && openProfile(host)(e)}>
              <Avatar name={host.name} src={host.avatar} size={30} />
            </span>
          )}
          <span className="tcard-host-text">Hosted by <b>{t.isOwner ? 'you' : host?.name || t.ownerName}</b></span>
          {(others.length > 0 || extra > 0) && (
            <span className="tcard-faces">
              {others.map((p) => (
                <span key={p.id} className="face-link" role="link" tabIndex={0} aria-label={`${p.name}'s profile`} onClick={openProfile(p)} onKeyDown={(e) => e.key === 'Enter' && openProfile(p)(e)}>
                  <Avatar name={p.name} src={p.avatar} size={24} />
                </span>
              ))}
              {extra > 0 && <span className="tcard-more">+{extra}</span>}
            </span>
          )}
        </div>
      </Link>
    </article>
  );
}

// Three fanned scene cards + "It starts with a trip" (empty state)
function EmptyState({ onPlan, onJoin }) {
  return (
    <div className="home-empty">
      <div className="fan" aria-hidden="true">
        <span className="fan-card f0" style={{ backgroundImage: `url("${sceneUrl('mountains')}")` }} />
        <span className="fan-card f1" style={{ backgroundImage: `url("${sceneUrl('city')}")` }} />
        <span className="fan-card f2" style={{ backgroundImage: `url("${sceneUrl('beach')}")` }} />
      </div>
      <h2 className="home-empty-title">It starts with a trip</h2>
      <p className="home-empty-sub">Plan one and invite your mates to plan it together</p>
      <button className="home-empty-btn" onClick={onPlan}>Plan your first trip</button>
      <button className="join-link" onClick={onJoin}>Got an invite link? Join a trip</button>
    </div>
  );
}

function JoinForm({ onClose }) {
  const nav = useNavigate();
  const [link, setLink] = useState('');
  const [err, setErr] = useState('');
  const submit = (e) => {
    e.preventDefault();
    const code = link.trim().match(/(?:join\/)?([A-Za-z0-9_-]{6,})\/?$/)?.[1];
    if (!code) return setErr('Paste the invite link your mate sent you');
    onClose();
    nav(`/join/${code}`);
  };
  return (
    <form className="form" onSubmit={submit}>
      <label>Invite link
        <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…/join/…" autoFocus />
      </label>
      {err && <div className="error">{err}</div>}
      <div className="form-actions">
        <button className="plan-btn sm">Join trip</button>
      </div>
    </form>
  );
}

export default function Trips() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [trips, setTrips] = useState(null);
  const [err, setErr] = useState('');
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [q, setQ] = useState('');
  const unread = useUnreadDMs();

  useEffect(() => {
    api('/trips').then((d) => setTrips(d.trips)).catch((e) => setErr(e.message));
  }, []);

  const create = async (body) => {
    const d = await api('/trips', { method: 'POST', body });
    nav(`/trips/${d.trip._id}`);
  };

  // Upcoming trips first (soonest first), then past ones (latest first)
  const list = trips
    ? [...trips.filter((t) => !isPast(t)), ...trips.filter(isPast).sort((a, b) => new Date(b.endDate) - new Date(a.endDate))]
    : [];
  const empty = trips && trips.length === 0;

  // Search shows up once there are more than 3 trips: name, destination, stay cities or host
  const searchable = (trips?.length || 0) > 3;
  const norm = (v) => String(v || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  const words = searchable ? norm(q).split(/\s+/).filter(Boolean) : [];
  const shown = words.length
    ? list.filter((t) => {
        const hay = norm([t.title, t.destination, ...(t.cities || []), t.ownerName].join(' '));
        return words.every((w) => hay.includes(w));
      })
    : list;

  return (
    <div className="home">
      <header className="home-head">
        <Link to="/profile" className="home-avatar" aria-label="Your profile">
          <Avatar name={user.name} src={user.avatar} size={44} />
        </Link>
        <h1 className="wordmark"><Logo height={50} /></h1>
        <Link className="round-btn plain" to="/settings" aria-label="Settings" title="Settings">
          <img src="/ui/settings.svg" alt="" width="26" height="26" />
        </Link>
      </header>

      {err && <div className="error">{err}</div>}
      {!trips && !err && <div className="spinner" />}

      {empty && <EmptyState onPlan={() => setCreating(true)} onJoin={() => setJoining(true)} />}

      {searchable && (
        <div className="home-search" role="search">
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="2.2" /><path d="m16 16 4.5 4.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search trips" aria-label="Search your trips" enterKeyHint="search" />
          {q && (
            <button type="button" className="home-search-x" onClick={() => setQ('')} aria-label="Clear search">
              <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg>
            </button>
          )}
        </div>
      )}

      {shown.length > 0 && <div className="tcard-list">{shown.map((t) => <TripCard key={t._id} t={t} />)}</div>}
      {searchable && words.length > 0 && !shown.length && <p className="home-search-none">No trips match "{q.trim()}"</p>}

      <BottomNav unread={unread} onPlus={() => setCreating(true)} />

      {creating && (
        <Modal title="New trip" onClose={() => setCreating(false)}>
          <TripForm defaultOrigin={user.homeCity} onSubmit={create} />
        </Modal>
      )}
      {joining && (
        <Modal title="Join a trip" onClose={() => setJoining(false)}>
          <JoinForm onClose={() => setJoining(false)} />
        </Modal>
      )}
    </div>
  );
}
