// DM inbox (Instagram style): search, a row of trip mates to start a chat, then your chats.
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { Avatar } from '../components/Mates';
import { BackButton } from '../components/ui';
import BottomNav from '../components/BottomNav';

// "now", "5m", "2h", "3d", "2w", then "5 Jan"
export function shortAgo(d) {
  const s = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d`;
  if (s < 5 * 7 * 86400) return `${Math.floor(s / (7 * 86400))}w`;
  return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

// Unread chat count for the badge on the home screen's paper plane
export function useUnreadDMs(everyMs = 20000) {
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    const load = () => document.visibilityState === 'visible' && api('/dms/unread').then((d) => live && setN(d.unread)).catch(() => {});
    load();
    const t = setInterval(load, everyMs);
    document.addEventListener('visibilitychange', load);
    return () => {
      live = false;
      clearInterval(t);
      document.removeEventListener('visibilitychange', load);
    };
  }, [everyMs]);
  return n;
}

export default function Messages({ activeId } = {}) {
  const { user } = useAuth();
  const nav = useNavigate();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');

  useEffect(() => {
    let live = true;
    const load = () =>
      document.visibilityState === 'visible' &&
      api('/dms')
        .then((d) => live && (setData(d), setErr('')))
        .catch((e) => live && setErr(e.message));
    load();
    const t = setInterval(load, 8000);
    document.addEventListener('visibilitychange', load);
    return () => {
      live = false;
      clearInterval(t);
      document.removeEventListener('visibilitychange', load);
    };
  }, []);

  const match = (p) => !q.trim() || `${p.name} ${p.handle}`.toLowerCase().includes(q.trim().toLowerCase());
  const chats = (data?.conversations || []).filter((c) => match(c.person));
  const talking = new Set((data?.conversations || []).map((c) => c.person.id));
  const mates = (data?.mates || []).filter(match);
  // Trip mates you haven't talked to yet: listed when you search, or when there are no chats yet
  const newMates = mates.filter((m) => !talking.has(m.id));
  const showNew = newMates.length > 0 && (q.trim() || chats.length === 0);

  return (
    <div className="dm-inbox">
      <header className="dm-head">
        <BackButton to="/" />
        <h1>Messages</h1>
        <span className="dm-head-space" />
      </header>

      <label className="dm-search">
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="5.2" fill="none" stroke="#8e8e8e" strokeWidth="1.6" /><path d="M11 11l3.5 3.5" stroke="#8e8e8e" strokeWidth="1.6" strokeLinecap="round" /></svg>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search people" />
      </label>

      {err && <div className="error">{err}</div>}
      {!data && !err && <div className="spinner" />}

      {data && (
        <>
          {chats.length === 0 && !showNew && (
            <div className="dm-empty">
              {data.mates?.length ? (
                <>
                  <p className="dm-empty-title">{q ? 'No one by that name' : 'No messages yet'}</p>
                  {!q && <p className="dm-empty-sub">Search for a trip mate to say hi and sort out the plans.</p>}
                </>
              ) : (
                <>
                  <p className="dm-empty-title">Your DMs live here</p>
                  <p className="dm-empty-sub">Invite friends to a trip, then you can message them right here.</p>
                </>
              )}
            </div>
          )}
          <ul className="dm-list">
            {chats.map((c) => (
              <li key={c.id}>
                <Link className={`dm-row ${c.unread ? 'unread' : ''} ${activeId === c.person.id ? 'active' : ''}`} to={`/messages/${c.person.id}`}>
                  <Avatar name={c.person.name} src={c.person.avatar} size={56} />
                  <span className="dm-row-main">
                    <span className="dm-row-name">{c.person.name}</span>
                    <span className="dm-row-last">
                      <span className="dm-row-text">{c.unread ? c.last.text : `${c.last.mine ? 'You: ' : ''}${c.last.text}`}</span>
                      <span className="dm-row-time"> · {shortAgo(c.last.at)}</span>
                    </span>
                  </span>
                  {c.unread && <span className="dm-dot" aria-label="Unread" />}
                </Link>
              </li>
            ))}
          </ul>
          {showNew && (
            <>
              <div className="dm-section"><h2>{chats.length ? 'Start a chat' : 'Your trip mates'}</h2></div>
              <ul className="dm-list">
                {newMates.map((m) => (
                  <li key={m.id}>
                    <Link className="dm-row" to={`/messages/${m.id}`}>
                      <Avatar name={m.name} src={m.avatar} size={56} />
                      <span className="dm-row-main">
                        <span className="dm-row-name">{m.name}</span>
                        <span className="dm-row-last"><span className="dm-row-text">{m.trips?.length ? `On ${m.trips.slice(0, 2).join(' & ')}` : 'Say hi'}</span></span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
      <BottomNav unread={data?.unread || 0} />
    </div>
  );
}
