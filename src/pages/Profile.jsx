// Profile, Instagram style: photo + counts (Trips · Followers · Following), name, Follow / Message,
// then a grid of trips. /profile is you; /people/:id is anyone (public profile, never an email).
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { Avatar } from '../components/Mates';
import { BackButton, usePhoto } from '../components/ui';
import BottomNav from '../components/BottomNav';

const fmtCount = (n) => (n >= 10000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(n));

function TripTile({ t }) {
  const photo = usePhoto(t);
  return (
    <Link to={`/trips/${t._id}`} className="pg-tile" style={photo ? { backgroundImage: `url("${photo.url}")`, backgroundPosition: `center ${photo.focus ?? 55}%` } : undefined} title={t.title}>
      <span className="pg-tile-title">{t.title}</span>
    </Link>
  );
}

export default function Profile() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const isMeRoute = !id || id === String(user.id);

  useEffect(() => {
    setData(null);
    setErr('');
    api(`/people/${isMeRoute ? 'me' : id}`).then(setData).catch((e) => setErr(e.message));
  }, [id, isMeRoute, user.avatar, user.name]);

  if (err)
    return (
      <div className="pg">
        <div className="pg-top"><BackButton /></div>
        <div className="error">{err}</div>
      </div>
    );
  if (!data) return <div className="spinner" />;

  const { person, isMe, counts, trips } = data;
  const base = `/people/${isMe ? 'me' : person.id}`;

  const toggleFollow = async () => {
    setBusy(true);
    const following = !data.following;
    // optimistic
    setData((d) => ({ ...d, following, counts: { ...d.counts, followers: d.counts.followers + (following ? 1 : -1) } }));
    try {
      const r = await api(`/people/${person.id}/follow`, { method: following ? 'POST' : 'DELETE' });
      setData((d) => ({ ...d, following: r.following, counts: { ...d.counts, followers: r.followers }, canMessage: d.trips.length > 0 || (r.following && d.followsYou) }));
    } catch (e) {
      setErr(e.message);
    }
    setBusy(false);
  };

  const share = async () => {
    const url = `${window.location.origin}/people/${person.id}`;
    try {
      if (navigator.share) await navigator.share({ title: `${person.name} on TripMate`, url });
      else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }
    } catch {
      /* closed the share sheet */
    }
  };

  return (
    <div className="pg">
      <div className="pg-top">
        <BackButton />
        <h1 className="pg-handle">{person.handle ? `@${person.handle}` : person.name}</h1>
        <span className="pg-icon" />
      </div>

      {/* Photo and name centred, counts underneath */}
      <div className="pg-head">
        <span className="pg-photo"><Avatar name={person.name} src={person.avatar} size={104} /></span>
        <div className="pg-name">{person.name}</div>
        {!isMe && data.followsYou && <div className="pg-follows-you">Follows you</div>}
      </div>
      <div className="pg-stats">
        <div className="pg-stat"><b>{fmtCount(counts.trips)}</b><span>{isMe ? 'Trips' : 'Shared'}</span></div>
        <Link className="pg-stat" to={`${base}/followers`}><b>{fmtCount(counts.followers)}</b><span>Followers</span></Link>
        <Link className="pg-stat" to={`${base}/following`}><b>{fmtCount(counts.following)}</b><span>Following</span></Link>
      </div>

      <div className="pg-actions">
        {isMe ? (
          <>
            <Link className="pg-btn" to="/settings">Edit profile</Link>
            <button className="pg-btn" onClick={share}>{copied ? 'Link copied' : 'Share profile'}</button>
          </>
        ) : (
          <>
            <button className={`pg-btn ${data.following ? '' : 'primary'}`} onClick={toggleFollow} disabled={busy}>
              {data.following ? 'Following' : data.followsYou ? 'Follow back' : 'Follow'}
            </button>
            {data.canMessage ? (
              <button className="pg-btn" onClick={() => nav(`/messages/${person.id}`)}>Message</button>
            ) : (
              <button className="pg-btn" disabled title="Follow each other or share a trip to message">Message</button>
            )}
          </>
        )}
      </div>

      <div className="pg-tabbar">
        <span className="on">
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>
          {isMe ? 'Your trips' : 'Trips together'}
        </span>
      </div>
      {trips.length ? (
        <div className="pg-grid">{trips.map((t) => <TripTile key={t._id} t={t} />)}</div>
      ) : (
        <div className="pg-empty">
          {isMe ? 'Your trips will show up here.' : `No trips together yet. ${data.following ? '' : `Follow ${person.name.split(' ')[0]} to stay in touch.`}`}
        </div>
      )}
      <BottomNav />
    </div>
  );
}
