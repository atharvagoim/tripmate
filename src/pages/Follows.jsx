// Followers / Following lists (Instagram style), with Follow buttons and search.
// On your own page the search also finds anyone on TripMate by name or @handle ("Find people").
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { Avatar } from '../components/Mates';
import { BackButton } from '../components/ui';

function PersonRow({ p, onToggle }) {
  return (
    <li className="fl-row">
      <Link to={p.isMe ? '/profile' : `/people/${p.id}`} className="fl-who">
        <Avatar name={p.name} src={p.avatar} size={50} />
        <span className="fl-text">
          <span className="fl-handle">{p.handle || p.name}</span>
          <span className="fl-name">{p.name}</span>
        </span>
      </Link>
      {!p.isMe && (
        <button className={`fl-btn ${p.following ? '' : 'primary'}`} onClick={() => onToggle(p)}>
          {p.following ? 'Following' : 'Follow'}
        </button>
      )}
    </li>
  );
}

export default function Follows({ tab }) {
  const { id } = useParams(); // user id or "me"; tab: followers | following
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [person, setPerson] = useState(null);
  const [lists, setLists] = useState({});
  const [q, setQ] = useState('');
  const [found, setFound] = useState(null); // global search results
  const [err, setErr] = useState('');
  const isMe = id === 'me';
  const finding = params.get('find') === '1';

  useEffect(() => {
    api(`/people/${id}`).then((d) => setPerson(d.person)).catch((e) => setErr(e.message));
  }, [id]);
  useEffect(() => {
    setLists((l) => ({ ...l, [tab]: null }));
    api(`/people/${id}/${tab}`).then((d) => setLists((l) => ({ ...l, [tab]: d.people }))).catch((e) => setErr(e.message));
  }, [id, tab]);

  // Search everyone (own page only), debounced
  useEffect(() => {
    if (!isMe || q.trim().length < 2) return setFound(null);
    let live = true;
    const t = setTimeout(() => api(`/people/search?q=${encodeURIComponent(q.trim())}`).then((d) => live && setFound(d.people)).catch(() => {}), 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, isMe]);

  const toggle = async (p) => {
    const following = !p.following;
    const flip = (arr) => arr && arr.map((x) => (x.id === p.id ? { ...x, following } : x));
    setLists((l) => ({ followers: flip(l.followers), following: flip(l.following) }));
    setFound((f) => flip(f));
    try {
      await api(`/people/${p.id}/follow`, { method: following ? 'POST' : 'DELETE' });
    } catch (e) {
      setErr(e.message);
    }
  };

  const list = lists[tab];
  const match = (p) => !q.trim() || `${p.name} ${p.handle}`.toLowerCase().includes(q.trim().toLowerCase().replace(/^@/, ''));
  const shown = (list || []).filter(match);

  return (
    <div className="fl">
      <div className="pg-top">
        <BackButton to={isMe ? '/profile' : `/people/${id}`} />
        <h1 className="pg-handle">{person ? (person.handle ? `@${person.handle}` : person.name) : ''}</h1>
        <span className="pg-icon" />
      </div>

      <div className="fl-tabs" role="tablist">
        {['followers', 'following'].map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => nav(`/people/${id}/${t}`, { replace: true })}>
            {t === 'followers' ? 'Followers' : 'Following'}
          </button>
        ))}
      </div>

      <label className="dm-search fl-search">
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="5.2" fill="none" stroke="#8e8e8e" strokeWidth="1.6" /><path d="M11 11l3.5 3.5" stroke="#8e8e8e" strokeWidth="1.6" strokeLinecap="round" /></svg>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={isMe ? 'Search or find people' : 'Search'} aria-label="Search people" autoFocus={finding} />
      </label>

      {err && <div className="error">{err}</div>}

      {found && (
        <>
          <h2 className="fl-section">On TripMate</h2>
          {found.length ? (
            <ul className="fl-list">{found.map((p) => <PersonRow key={p.id} p={p} onToggle={toggle} />)}</ul>
          ) : (
            <p className="fl-empty">No one found for “{q.trim()}”.</p>
          )}
          {shown.length > 0 && <h2 className="fl-section">{tab === 'followers' ? 'Your followers' : 'You follow'}</h2>}
        </>
      )}

      {!list && <div className="spinner" />}
      {list && (
        <ul className="fl-list">{(found ? shown.filter((p) => !found.some((f) => f.id === p.id)) : shown).map((p) => <PersonRow key={p.id} p={p} onToggle={toggle} />)}</ul>
      )}
      {list && !found && shown.length === 0 && (
        <div className="fl-empty">
          {q.trim()
            ? 'No one by that name.'
            : tab === 'followers'
              ? isMe ? 'No followers yet. Share your profile so mates can find you.' : 'No followers yet.'
              : isMe ? 'You don’t follow anyone yet. Search above to find people.' : 'Not following anyone yet.'}
        </div>
      )}
    </div>
  );
}
