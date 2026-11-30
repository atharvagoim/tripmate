// One DM thread (Instagram style). Polls every few seconds while open, marks the chat read,
// shows "Seen", double-tap a message to ❤️ it, press and hold your own message to unsend it.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { Avatar } from '../components/Mates';
import { BackButton } from '../components/ui';

const POLL_MS = 3000;
const GAP_MS = 60 * 60 * 1000; // a time stamp row when an hour has passed
const GROUP_MS = 5 * 60 * 1000; // bubbles from the same person within 5 min stick together

// Messages that are only 1–3 emoji show big, without a bubble
const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}|\p{Emoji_Modifier})*\s*){1,3}$/u;

function stamp(d) {
  const t = new Date(d);
  const now = new Date();
  const time = t.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (t.toDateString() === now.toDateString()) return time;
  const days = (now - t) / 86400000;
  if (days < 7) return `${t.toLocaleDateString('en-GB', { weekday: 'short' })} ${time}`;
  return `${t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: t.getFullYear() === now.getFullYear() ? undefined : 'numeric' })}, ${time}`;
}

export default function Chat() {
  const { id } = useParams();
  const [person, setPerson] = useState(null);
  const [trips, setTrips] = useState([]);
  const [msgs, setMsgs] = useState([]);
  const [pending, setPending] = useState([]); // optimistic sends
  const [seenAt, setSeenAt] = useState(null);
  const [canReply, setCanReply] = useState(true);
  const [more, setMore] = useState(false);
  const [err, setErr] = useState('');
  const [text, setText] = useState('');
  const [menu, setMenu] = useState(null); // message id with the hold menu open
  const [replyTo, setReplyTo] = useState(null); // the message being replied to
  const list = useRef(null);
  const nearBottom = useRef(true);
  const lastIncoming = useRef(null);
  const older = useRef([]); // pages loaded with "before", kept across polls
  const input = useRef(null);

  const markRead = useCallback(() => api(`/dms/with/${id}/read`, { method: 'POST' }).catch(() => {}), [id]);

  const load = useCallback(async () => {
    try {
      const d = await api(`/dms/with/${id}`);
      setPerson(d.person);
      setTrips(d.trips);
      setSeenAt(d.seenAt);
      setCanReply(d.canReply !== false);
      setMore((m) => (older.current.length ? m : d.more));
      // Latest page from the server + any older pages we fetched, without duplicates
      const seen = new Set(d.messages.map((m) => m.id));
      setMsgs([...older.current.filter((m) => !seen.has(m.id)), ...d.messages]);
      setErr('');
      const lastTheirs = [...d.messages].reverse().find((m) => !m.mine);
      if (lastTheirs && lastTheirs.id !== lastIncoming.current) {
        lastIncoming.current = lastTheirs.id;
        markRead();
      }
    } catch (e) {
      setErr(e.message);
    }
  }, [id, markRead]);

  useEffect(() => {
    older.current = [];
    lastIncoming.current = null;
    setMsgs([]);
    setPerson(null);
    load();
    markRead();
    const t = setInterval(() => document.visibilityState === 'visible' && load(), POLL_MS);
    const onVis = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [id, load, markRead]);

  // Stay pinned to the newest message unless you've scrolled up to read
  const onScroll = () => {
    const el = list.current;
    if (el) nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };
  const count = msgs.length + pending.length;
  useLayoutEffect(() => {
    const el = list.current;
    if (el && nearBottom.current) el.scrollTop = el.scrollHeight;
  }, [count, person]);

  const loadOlder = async () => {
    const first = msgs[0];
    if (!first) return;
    const el = list.current;
    const before = el ? el.scrollHeight : 0;
    try {
      const d = await api(`/dms/with/${id}?before=${encodeURIComponent(first.at)}`);
      older.current = [...d.messages, ...older.current];
      setMore(d.more);
      setMsgs((m) => [...d.messages, ...m]);
      // keep the view where it was
      requestAnimationFrame(() => el && (el.scrollTop = el.scrollHeight - before));
    } catch (e) {
      setErr(e.message);
    }
  };

  const send = async (body) => {
    const t = (body ?? text).trim();
    if (!t) return;
    if (body === undefined) setText('');
    const rt = replyTo;
    setReplyTo(null);
    const tmp = { id: `tmp-${Date.now()}`, text: t, mine: true, at: new Date().toISOString(), pending: true, reply: rt ? { id: rt.id, mine: rt.mine, text: rt.text } : null };
    setPending((p) => [...p, tmp]);
    nearBottom.current = true;
    try {
      const d = await api(`/dms/with/${id}`, { method: 'POST', body: { text: t, ...(rt ? { replyTo: rt.id } : {}) } });
      setMsgs((m) => [...m, d.message]);
    } catch (e) {
      setErr(e.message);
      if (body === undefined) setText(t);
    }
    setPending((p) => p.filter((x) => x.id !== tmp.id));
    input.current?.focus();
  };

  const like = async (m) => {
    if (m.pending) return;
    setMsgs((all) => all.map((x) => (x.id === m.id ? { ...x, likedByMe: !x.likedByMe } : x)));
    try {
      const d = await api(`/dms/messages/${m.id}/like`, { method: 'POST' });
      setMsgs((all) => all.map((x) => (x.id === m.id ? d.message : x)));
      older.current = older.current.map((x) => (x.id === m.id ? d.message : x));
    } catch (e) {
      setErr(e.message);
    }
  };

  const unsend = async (m) => {
    setMenu(null);
    setMsgs((all) => all.filter((x) => x.id !== m.id));
    older.current = older.current.filter((x) => x.id !== m.id);
    try {
      await api(`/dms/messages/${m.id}`, { method: 'DELETE' });
    } catch (e) {
      setErr(e.message);
      load();
    }
  };

  // Press and hold (or right-click) your own message for the unsend menu
  const hold = useRef(null);
  const justHeld = useRef(false);
  const startReply = (m) => {
    setMenu(null);
    setReplyTo(m);
    requestAnimationFrame(() => input.current?.focus());
  };
  const jumpTo = (mid) => {
    const el = document.getElementById(`msg-${mid}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 1200);
  };
  const pressStart = (m) => {
    if (m.pending) return;
    hold.current = setTimeout(() => {
      justHeld.current = true; // the release that follows shouldn't count as a tap
      setMenu(m.id);
    }, 450);
  };
  const pressEnd = () => clearTimeout(hold.current);

  const all = [...msgs, ...pending];
  const lastMine = [...all].reverse().find((m) => m.mine && !m.pending);
  const lastMineIsLast = lastMine && all[all.length - 1]?.id === lastMine.id;
  const seen = lastMine && seenAt && new Date(seenAt) >= new Date(lastMine.at);

  return (
    <div className="dm-chat" onClick={() => {
        if (justHeld.current) {
          justHeld.current = false;
          return;
        }
        if (menu) setMenu(null);
      }}>
      <header className="dm-chat-head">
        <BackButton to="/messages" />
        {person && (
          <Link className="dm-chat-who" to={`/people/${person.id}`}>
            <Avatar name={person.name} src={person.avatar} size={36} />
            <span>
              <span className="dm-chat-name">{person.name}</span>
              {person.handle && <span className="dm-chat-handle">@{person.handle}</span>}
            </span>
          </Link>
        )}
      </header>

      <div className="dm-thread" ref={list} onScroll={onScroll}>
        {person && !more && (
          <div className="dm-intro">
            <Avatar name={person.name} src={person.avatar} size={88} />
            <div className="dm-intro-name">{person.name}</div>
            {person.handle && <div className="dm-intro-handle">@{person.handle} · TripMate</div>}
            {trips.length > 0 && <div className="dm-intro-trips">You're both on {trips.slice(0, 2).join(' & ')}{trips.length > 2 ? ` +${trips.length - 2}` : ''}</div>}
            <Link className="dm-intro-btn" to={`/people/${person.id}`}>View profile</Link>
          </div>
        )}
        {more && <button className="dm-older" onClick={loadOlder}>Load earlier messages</button>}

        {all.map((m, i) => {
          const prev = all[i - 1];
          const next = all[i + 1];
          const showStamp = !prev || new Date(m.at) - new Date(prev.at) > GAP_MS;
          const joinPrev = prev && !showStamp && prev.mine === m.mine && new Date(m.at) - new Date(prev.at) < GROUP_MS;
          const joinNext = next && next.mine === m.mine && new Date(next.at) - new Date(m.at) < GROUP_MS && new Date(next.at) - new Date(m.at) <= GAP_MS;
          const big = EMOJI_ONLY.test(m.text);
          const liked = m.likedByMe || m.likedByThem;
          return (
            <div key={m.id} id={`msg-${m.id}`} className="dm-item">
              {showStamp && <div className="dm-stamp">{stamp(m.at)}</div>}
              {m.reply && (
                <div className={`dm-quote ${m.mine ? 'mine' : 'theirs'}`}>
                  <span className="dm-quote-who"><svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 6 6v5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg> {m.mine ? 'You' : person?.name.split(' ')[0]} replied to {m.reply.deleted ? 'a message' : m.reply.mine === m.mine ? (m.mine ? 'yourself' : 'themselves') : m.mine ? person?.name.split(' ')[0] : 'you'}</span>
                  <button type="button" className="dm-quote-text" onClick={() => !m.reply.deleted && jumpTo(m.reply.id)}>
                    {m.reply.deleted ? 'Message was unsent' : m.reply.text}
                  </button>
                </div>
              )}
              <div className={`dm-msg ${m.mine ? 'mine' : 'theirs'} ${joinPrev ? 'join-prev' : ''} ${joinNext ? 'join-next' : ''} ${liked ? 'liked' : ''}`}>
                {!m.mine && <span className="dm-msg-avatar">{!joinNext && person && <Avatar name={person.name} src={person.avatar} size={28} />}</span>}
                <div
                  className={`dm-bubble ${big ? 'big' : ''} ${m.pending ? 'pending' : ''}`}
                  onDoubleClick={() => like(m)}
                  onPointerDown={() => pressStart(m)}
                  onPointerUp={pressEnd}
                  onPointerLeave={pressEnd}
                  onContextMenu={(e) => {
                    if (m.pending) return;
                    e.preventDefault();
                    setMenu(m.id);
                  }}
                  title={stamp(m.at)}
                >
                  {m.text}
                  {liked && (
                    <button className="dm-heart" onClick={() => like(m)} aria-label={m.likedByMe ? 'Unlike' : 'Like'}>
                      <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.7-4.7-9.4-9.5C1.3 7.9 3.7 4.5 7.2 4.5c2 0 3.7 1.1 4.8 2.8 1.1-1.7 2.8-2.8 4.8-2.8 3.5 0 5.9 3.4 4.6 7-1.7 4.8-9.4 9.5-9.4 9.5z" fill="#ed4956" /></svg>{m.likedByMe && m.likedByThem ? <b>2</b> : null}
                    </button>
                  )}
                </div>
                {menu === m.id && (
                  <div className="dm-menu" onClick={(e) => e.stopPropagation()}>
                    <button onClick={() => startReply(m)}>Reply</button>
                    <button onClick={() => like(m)}>{m.likedByMe ? 'Unlike' : 'Like'}</button>
                    <button onClick={() => navigator.clipboard?.writeText(m.text).then(() => setMenu(null))}>Copy</button>
                    {m.mine && <button className="danger" onClick={() => unsend(m)}>Unsend</button>}
                  </div>
                )}
              </div>
            </div>
          );
        })}
        {lastMineIsLast && <div className="dm-seen">{seen ? 'Seen' : 'Sent'}</div>}
      </div>

      {err && <div className="dm-err" role="alert">{err}</div>}

      {replyTo && canReply && (
        <div className="dm-replybar">
          <span className="dm-replybar-main">
            <span className="dm-replybar-who">Replying to {replyTo.mine ? 'yourself' : person?.name.split(' ')[0]}</span>
            <span className="dm-replybar-text">{replyTo.text}</span>
          </span>
          <button type="button" className="dm-replybar-x" onClick={() => setReplyTo(null)} aria-label="Cancel reply"><svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg></button>
        </div>
      )}

      {!canReply && (
        <div className="dm-noreply">You're not on a trip together any more, so you can't reply. Old messages stay here.</div>
      )}
      {canReply && <form
        className="dm-compose"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <input
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Message…"
          maxLength={2000}
          aria-label={`Message ${person?.name || ''}`}
          enterKeyHint="send"
        />
        <button className="dm-send-btn" disabled={!text.trim()} aria-label="Send">
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      </form>}
    </div>
  );
}
