// Home: your trips as collage cards (picture strip + frosted lower half + "+"), title, dates and faces
// underneath; a fanned-cards empty state; floating tab bar with a black "+" to plan a trip.
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import Modal from '../components/Modal';
import { TripForm } from '../components/Forms';
import DeleteTrip from '../components/DeleteTrip';
import { tripPeople } from '../utils';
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

function TripCard({ t, onMenu }) {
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
  // Press and hold (or right-click) for the trip menu; the tap that ends a hold doesn't open the trip
  const hold = useRef(null);
  const held = useRef(false);
  const start = useRef(null);
  const down = (e) => {
    held.current = false;
    start.current = [e.clientX, e.clientY];
    clearTimeout(hold.current);
    hold.current = setTimeout(() => {
      held.current = true;
      if (navigator.vibrate) navigator.vibrate(12);
      onMenu(t);
    }, 480);
  };
  const cancel = () => clearTimeout(hold.current);
  const move = (e) => {
    if (start.current && Math.hypot(e.clientX - start.current[0], e.clientY - start.current[1]) > 10) cancel();
  };
  return (
    <article
      className={`tcard-wrap ${t.pinned ? 'pinned' : ''}`}
      onPointerDown={down}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerMove={move}
      onContextMenu={(e) => {
        e.preventDefault();
        cancel();
        onMenu(t);
      }}
      onClickCapture={(e) => {
        if (held.current) {
          e.preventDefault();
          e.stopPropagation();
          held.current = false;
        }
      }}
    >
      <Link to={`/trips/${t._id}`} className="tcard" style={{ '--tint': TINT[photo?.scene] || '#dfe6ee' }} aria-label={`${t.title}, ${fmtTripRange(t.startDate, t.endDate)}`}>
        {/* One landscape picture inside the card */}
        <div className="tcard-strip" aria-hidden="true">
          <span className="tcard-tile single" style={img ? { backgroundImage: `url("${img}")`, backgroundPosition: `center ${focus}%` } : undefined} />
        </div>
        {t.pinned && (
          <span className="tcard-pin" aria-label="Pinned">
            <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 3.5 20.5 9l-2 .8-3.6 3.6.6 4.1-1.6 1.6-3.4-3.4L6 20.2 4.8 19 9.3 14.5 5.9 11.1 7.5 9.5l4.1.6 3.6-3.6z" fill="currentColor" /></svg>
            Pinned
          </span>
        )}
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
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if (params.get('new') !== '1') return;
    setCreating(true);
    setParams({}, { replace: true });
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps
  const [joining, setJoining] = useState(false);
  const [q, setQ] = useState('');
  const [menu, setMenu] = useState(null); // trip whose hold menu is open
  const [confirmLeave, setConfirmLeave] = useState(null);
  const [deleting, setDeleting] = useState(null); // full trip, for the type-the-name sheet
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 2500);
    return () => clearTimeout(t);
  }, [toast]);
  const pin = async (t) => {
    setMenu(null);
    const pinned = !t.pinned;
    setTrips((all) => all.map((x) => (x._id === t._id ? { ...x, pinned, pinOrder: pinned ? -1 : -1 } : x)));
    try {
      await api(`/trips/${t._id}/pin`, { method: 'POST', body: { pinned } });
      const d = await api('/trips');
      setTrips(d.trips);
      setToast(pinned ? 'Pinned to the top' : 'Unpinned');
    } catch (e) {
      setErr(e.message);
    }
  };
  const leave = async () => {
    setBusy(true);
    try {
      await api(`/trips/${confirmLeave._id}/members/${confirmLeave.myMemberId}`, { method: 'DELETE' });
      setTrips((all) => all.filter((x) => x._id !== confirmLeave._id));
      setToast(`You left ${confirmLeave.title}`);
      setConfirmLeave(null);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  const startDelete = async (t) => {
    setMenu(null);
    try {
      setDeleting((await api(`/trips/${t._id}`)).trip);
    } catch (e) {
      setErr(e.message);
    }
  };
  const doDelete = async () => {
    await api(`/trips/${deleting._id}`, { method: 'DELETE' });
    setTrips((all) => all.filter((x) => x._id !== deleting._id));
    setToast(`Deleted ${deleting.title}`);
    setDeleting(null);
  };
  const unread = useUnreadDMs();

  useEffect(() => {
    api('/trips').then((d) => setTrips(d.trips)).catch((e) => setErr(e.message));
  }, []);

  const create = async (body) => {
    const d = await api('/trips', { method: 'POST', body });
    nav(`/trips/${d.trip._id}`);
  };

  // Upcoming trips first (soonest first), then past ones (latest first)
  const ordered = trips
    ? [...trips.filter((t) => !isPast(t)), ...trips.filter(isPast).sort((a, b) => new Date(b.endDate) - new Date(a.endDate))]
    : [];
  // pinned trips first (most recently pinned on top), then the rest
  const list = [...ordered.filter((t) => t.pinned).sort((a, b) => a.pinOrder - b.pinOrder), ...ordered.filter((t) => !t.pinned)];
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

      <div className="home-desk-head">
        <h1>Your trips</h1>
        {trips && trips.length > 0 && <span>{trips.length} {trips.length === 1 ? 'trip' : 'trips'}</span>}
        <button type="button" className="home-new" onClick={() => setCreating(true)}>
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" /></svg>
          New trip
        </button>
      </div>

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

      {shown.length > 0 && <div className="tcard-list">{shown.map((t) => <TripCard key={t._id} t={t} onMenu={setMenu} />)}</div>}
      {searchable && words.length > 0 && !shown.length && <p className="home-search-none">No trips match "{q.trim()}"</p>}

      <BottomNav unread={unread} onPlus={() => setCreating(true)} />

      {menu && (
        <Modal title={menu.title} onClose={() => setMenu(null)} className="trip-menu">
          <div className="tm-opts">
            <button type="button" className="tm-opt" onClick={() => pin(menu)}>
              <span className="tm-ico"><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 3.5 20.5 9l-2 .8-3.6 3.6.6 4.1-1.6 1.6-3.4-3.4L6 20.2 4.8 19 9.3 14.5 5.9 11.1 7.5 9.5l4.1.6 3.6-3.6z" fill="currentColor" /></svg></span>
              <span className="tm-text"><b>{menu.pinned ? 'Unpin' : 'Pin to top'}</b><span>{menu.pinned ? 'Put it back in date order' : 'Keep it first on your trips page'}</span></span>
            </button>
            {menu.isOwner ? (
              <button type="button" className="tm-opt danger" onClick={() => startDelete(menu)}>
                <span className="tm-ico"><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3.5h6M4.5 6.5h15M6.5 6.5l.8 12.2A2 2 0 0 0 9.3 20.5h5.4a2 2 0 0 0 2-1.8l.8-12.2M10 10.5v6M14 10.5v6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg></span>
                <span className="tm-text"><b>Delete trip</b><span>Removes it for everyone on the trip</span></span>
              </button>
            ) : (
              <button type="button" className="tm-opt danger" onClick={() => { setConfirmLeave(menu); setMenu(null); }} disabled={!menu.myMemberId}>
                <span className="tm-ico"><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4.5h4a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5h-4M10 16l-4-4 4-4M6 12h10" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg></span>
                <span className="tm-text"><b>Leave trip</b><span>You'll lose access to its plans and chat</span></span>
              </button>
            )}
          </div>
        </Modal>
      )}
      {confirmLeave && (
        <Modal title="Leave trip?" onClose={() => !busy && setConfirmLeave(null)}>
          <div className="mt-leave">
            <p>You'll lose access to <b>{confirmLeave.title}</b>: its plans, budget and group chat. {confirmLeave.ownerName ? `${confirmLeave.ownerName.split(' ')[0]} can` : 'The host can'} invite you back later.</p>
            <div className="del-actions">
              <button type="button" className="del-cancel" onClick={() => setConfirmLeave(null)} disabled={busy}>Cancel</button>
              <button type="button" className="del-go" onClick={leave} disabled={busy}>{busy ? 'Leaving…' : 'Leave trip'}</button>
            </div>
          </div>
        </Modal>
      )}
      {deleting && (
        <Modal title="Delete trip?" onClose={() => setDeleting(null)}>
          <DeleteTrip trip={deleting} people={tripPeople(deleting)} onDelete={doDelete} onCancel={() => setDeleting(null)} />
        </Modal>
      )}
      {toast && <div className="toast" role="status">{toast}</div>}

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
