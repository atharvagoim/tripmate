// Trip group chat: everyone on the trip. Same feel as DMs (polls while open, double-tap to like,
// press and hold to unsend), but each message shows who sent it. The host can remove any message.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { Avatar } from '../components/Mates';
import { BackButton } from '../components/ui';
import { ChatCard, ShareSheet, cardTab } from '../components/ChatCards';
import { PollComposer, PollCard } from '../components/Polls';
import Modal from '../components/Modal';

const POLL_MS = 3000;
const GAP_MS = 60 * 60 * 1000; // a time stamp row when an hour has passed
const GROUP_MS = 5 * 60 * 1000; // bubbles from the same person within 5 min stick together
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

export default function TripChat() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const [title, setTitle] = useState('');
  const [people, setPeople] = useState([]);
  const [msgs, setMsgs] = useState([]);
  const [pending, setPending] = useState([]);
  const [more, setMore] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState('');
  const [text, setText] = useState('');
  const [menu, setMenu] = useState(null);
  const [sharing, setSharing] = useState(false);
  const [plusMenu, setPlusMenu] = useState(false); // + : share a trip item or create a poll
  const [polling, setPolling] = useState(false);
  const [replyTo, setReplyTo] = useState(null); // the message being replied to
  const list = useRef(null);
  const nearBottom = useRef(true);
  const lastIncoming = useRef(null);
  const older = useRef([]);
  const input = useRef(null);

  const markRead = useCallback(() => api(`/trips/${id}/chat/read`, { method: 'POST' }).catch(() => {}), [id]);

  const load = useCallback(async () => {
    try {
      const d = await api(`/trips/${id}/chat`);
      setTitle(d.title);
      setPeople(d.people);
      setMore((m) => (older.current.length ? m : d.more));
      const seen = new Set(d.messages.map((m) => m.id));
      setMsgs([...older.current.filter((m) => !seen.has(m.id)), ...d.messages]);
      setLoaded(true);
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

  const onScroll = () => {
    const el = list.current;
    if (el) nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };
  const count = msgs.length + pending.length;
  useLayoutEffect(() => {
    const el = list.current;
    if (el && nearBottom.current) el.scrollTop = el.scrollHeight;
  }, [count, loaded]);

  const loadOlder = async () => {
    const first = msgs[0];
    if (!first) return;
    const el = list.current;
    const before = el ? el.scrollHeight : 0;
    try {
      const d = await api(`/trips/${id}/chat?before=${encodeURIComponent(first.at)}`);
      older.current = [...d.messages, ...older.current];
      setMore(d.more);
      setMsgs((m) => [...d.messages, ...m]);
      requestAnimationFrame(() => el && (el.scrollTop = el.scrollHeight - before));
    } catch (e) {
      setErr(e.message);
    }
  };

  const send = async (body, card) => {
    const t = card ? '' : (body ?? text).trim();
    if (!t && !card) return;
    if (body === undefined && !card) setText('');
    const rt = replyTo;
    setReplyTo(null);
    const tmp = { id: `tmp-${Date.now()}`, text: t, mine: true, from: String(user.id), at: new Date().toISOString(), pending: true, likes: 0, sharing: Boolean(card), reply: rt ? { id: rt.id, from: rt.from, text: rt.text, card: rt.card ? { kind: rt.card.kind, title: rt.card.title } : null } : null };
    setPending((p) => [...p, tmp]);
    nearBottom.current = true;
    try {
      const d = await api(`/trips/${id}/chat`, { method: 'POST', body: { ...(card ? { card, tz: new Date().getTimezoneOffset() } : { text: t }), ...(rt ? { replyTo: rt.id } : {}) } });
      setMsgs((m) => [...m, d.message]);
    } catch (e) {
      setErr(e.message);
      if (body === undefined && !card) setText(t);
    }
    setPending((p) => p.filter((x) => x.id !== tmp.id));
    input.current?.focus();
  };

  const createPoll = async (poll) => {
    const rt = replyTo;
    const d = await api(`/trips/${id}/chat`, { method: 'POST', body: { poll, tz: new Date().getTimezoneOffset(), ...(rt ? { replyTo: rt.id } : {}) } });
    setReplyTo(null);
    setPolling(false);
    nearBottom.current = true;
    setMsgs((m) => [...m, d.message]);
  };
  const vote = async (m, option) => {
    // optimistic: move / toggle my vote right away
    const me = String(user.id);
    const bump = (msg) => {
      if (msg.id !== m.id || !msg.poll) return msg;
      const had = msg.poll.options.find((o) => o.id === option)?.mine;
      const options = msg.poll.options.map((o) => {
        let voters = o.voters;
        if (o.id === option) voters = had ? voters.filter((v) => v !== me) : [...voters, me];
        else if (!msg.poll.multi && !had) voters = voters.filter((v) => v !== me);
        return { ...o, voters, count: voters.length, mine: voters.includes(me) };
      });
      const total = new Set(options.flatMap((o) => o.voters)).size;
      return { ...msg, poll: { ...msg.poll, options, total } };
    };
    setMsgs((all) => all.map(bump));
    try {
      const d = await api(`/trips/${id}/chat/${m.id}/vote`, { method: 'POST', body: { option } });
      setMsgs((all) => all.map((x) => (x.id === m.id ? d.message : x)));
      older.current = older.current.map((x) => (x.id === m.id ? d.message : x));
    } catch (e) {
      setErr(e.message);
      load();
    }
  };
  const closePoll = async (m) => {
    setMenu(null);
    try {
      const d = await api(`/trips/${id}/chat/${m.id}/close`, { method: 'POST' });
      setMsgs((all) => all.map((x) => (x.id === m.id ? d.message : x)));
    } catch (e) {
      setErr(e.message);
    }
  };

  const like = async (m) => {
    if (m.pending) return;
    setMenu(null);
    setMsgs((all) => all.map((x) => (x.id === m.id ? { ...x, likedByMe: !x.likedByMe, likes: x.likes + (x.likedByMe ? -1 : 1) } : x)));
    try {
      const d = await api(`/trips/${id}/chat/${m.id}/like`, { method: 'POST' });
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
      await api(`/trips/${id}/chat/${m.id}`, { method: 'DELETE' });
    } catch (e) {
      setErr(e.message);
      load();
    }
  };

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
  const firstName = (fromId) => (fromId === String(user.id) ? 'you' : who(fromId).name.split(' ')[0]);
  const meIsHost = people.some((p) => p.host && p.id === String(user.id));
  const hold = useRef(null);
  const justHeld = useRef(false);
  const pressStart = (m) => {
    if (m.pending) return;
    hold.current = setTimeout(() => {
      justHeld.current = true; // the release that follows shouldn't count as a tap
      setMenu(m.id);
    }, 450);
  };
  const pressEnd = () => clearTimeout(hold.current);

  const who = (fromId) => people.find((p) => p.id === fromId) || { id: fromId, name: 'Former member', avatar: '' };
  const all = [...msgs, ...pending];
  const faces = people.slice(0, 3);

  return (
    <div className="dm-chat gc" onClick={() => {
        if (justHeld.current) {
          justHeld.current = false;
          return;
        }
        if (menu) setMenu(null);
      }}>
      <header className="dm-chat-head">
        <BackButton to={`/trips/${id}`} />
        <button className="dm-chat-who gc-who" onClick={() => nav(`/trips/${id}/edit`)}>
          <span className="gc-faces" aria-hidden="true">
            {faces.map((p) => <Avatar key={p.id} name={p.name} src={p.avatar} size={30} />)}
          </span>
          <span>
            <span className="dm-chat-name">{title || 'Group chat'}</span>
            <span className="dm-chat-handle">{people.length} {people.length === 1 ? 'person' : 'people'}</span>
          </span>
        </button>
      </header>

      <div className="dm-thread" ref={list} onScroll={onScroll}>
        {loaded && !more && (
          <div className="dm-intro gc-intro">
            <span className="gc-intro-faces">
              {people.slice(0, 4).map((p) => <Avatar key={p.id} name={p.name} src={p.avatar} size={52} />)}
            </span>
            <div className="dm-intro-name">{title}</div>
            <div className="dm-intro-handle">Group chat · {people.map((p) => (p.id === String(user.id) ? 'You' : p.name.split(' ')[0])).join(', ')}</div>
          </div>
        )}
        {more && <button className="dm-older" onClick={loadOlder}>Load earlier messages</button>}

        {all.map((m, i) => {
          const prev = all[i - 1];
          const next = all[i + 1];
          const showStamp = !prev || new Date(m.at) - new Date(prev.at) > GAP_MS;
          const joinPrev = prev && !showStamp && prev.from === m.from && new Date(m.at) - new Date(prev.at) < GROUP_MS;
          const joinNext = next && next.from === m.from && new Date(next.at) - new Date(m.at) < GROUP_MS && new Date(next.at) - new Date(m.at) <= GAP_MS;
          const big = !m.card && !m.poll && EMOJI_ONLY.test(m.text || '');
          const sender = who(m.from);
          return (
            <div key={m.id} id={`msg-${m.id}`} className="dm-item">
              {showStamp && <div className="dm-stamp">{stamp(m.at)}</div>}
              {!m.mine && !joinPrev && !m.reply && <div className="gc-name">{sender.name.split(' ')[0]}</div>}
              {m.reply && (
                <div className={`dm-quote ${m.mine ? 'mine' : 'theirs'}`}>
                  <span className="dm-quote-who"><svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 6 6v5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg> {m.mine ? 'You' : sender.name.split(' ')[0]} replied to {m.reply.deleted ? 'a message' : firstName(m.reply.from) === 'you' && m.mine ? 'yourself' : firstName(m.reply.from)}</span>
                  <button type="button" className="dm-quote-text" onClick={() => !m.reply.deleted && jumpTo(m.reply.id)}>
                    {m.reply.deleted ? 'Message was unsent' : m.reply.card ? `${m.reply.card.title}` : m.reply.text}
                  </button>
                </div>
              )}
              <div className={`dm-msg ${m.mine ? 'mine' : 'theirs'} ${joinPrev ? 'join-prev' : ''} ${joinNext ? 'join-next' : ''} ${m.likes ? 'liked' : ''}`}>
                {!m.mine && <span className="dm-msg-avatar">{!joinNext && <Avatar name={sender.name} src={sender.avatar} size={28} />}</span>}
                <div
                  className={`dm-bubble ${big ? 'big' : ''} ${m.pending ? 'pending' : ''} ${m.card || m.sharing || m.poll ? 'has-card' : ''}`}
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
                  {m.poll ? (
                    <PollCard poll={m.poll} people={people} onVote={(opt) => vote(m, opt)} pending={m.pending} />
                  ) : m.card ? (
                    <ChatCard card={m.card} onOpen={() => nav(`/trips/${id}?tab=${cardTab(m.card)}`)} />
                  ) : m.sharing ? (
                    <span className="cc cc-loading">Sharing…</span>
                  ) : (
                    m.text
                  )}
                  {m.likes > 0 && (
                    <button className="dm-heart" onClick={() => like(m)} aria-label={m.likedByMe ? 'Unlike' : 'Like'}>
                      <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.7-4.7-9.4-9.5C1.3 7.9 3.7 4.5 7.2 4.5c2 0 3.7 1.1 4.8 2.8 1.1-1.7 2.8-2.8 4.8-2.8 3.5 0 5.9 3.4 4.6 7-1.7 4.8-9.4 9.5-9.4 9.5z" fill="#ed4956" /></svg>
                      {m.likes > 1 && <b>{m.likes}</b>}
                    </button>
                  )}
                </div>
                {menu === m.id && (
                  <div className="dm-menu" onClick={(e) => e.stopPropagation()}>
                    <button onClick={() => startReply(m)}>Reply</button>
                    <button onClick={() => like(m)}>{m.likedByMe ? 'Unlike' : 'Like'}</button>
                    {!m.card && !m.poll && <button onClick={() => navigator.clipboard?.writeText(m.text).then(() => setMenu(null))}>Copy</button>}
                    {m.poll && !m.poll.closed && (m.mine || meIsHost) && <button onClick={() => closePoll(m)}>Close poll</button>}
                    {(m.mine || meIsHost) && <button className="danger" onClick={() => unsend(m)}>{m.mine ? 'Unsend' : 'Remove'}</button>}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {err && <div className="dm-err" role="alert">{err}</div>}

      {replyTo && (
        <div className="dm-replybar">
          <span className="dm-replybar-main">
            <span className="dm-replybar-who">Replying to {replyTo.mine ? 'yourself' : who(replyTo.from).name.split(' ')[0]}</span>
            <span className="dm-replybar-text">{replyTo.card ? replyTo.card.title : replyTo.text}</span>
          </span>
          <button type="button" className="dm-replybar-x" onClick={() => setReplyTo(null)} aria-label="Cancel reply"><svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg></button>
        </div>
      )}

      <form
        className="dm-compose"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <button type="button" className="gc-plus" onClick={() => setPlusMenu(true)} aria-label="Share a trip item or create a poll">
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg>
        </button>
        <input ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder="Message the group…" maxLength={2000} aria-label="Message the group" enterKeyHint="send" />
        <button className="dm-send-btn" disabled={!text.trim()} aria-label="Send">
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      </form>

      {plusMenu && (
        <Modal title="Add to chat" onClose={() => setPlusMenu(false)} className="plus-sheet">
          <div className="plus-opts">
            <button type="button" className="plus-opt" onClick={() => { setPlusMenu(false); setSharing(true); }}>
              <span className="plus-ico"><svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5a7 7 0 0 0-7 7c0 5.2 7 12 7 12s7-6.8 7-12a7 7 0 0 0-7-7zm0 4.3a2.7 2.7 0 1 1 0 5.4 2.7 2.7 0 0 1 0-5.4z" fill="currentColor" fillRule="evenodd" /></svg></span>
              <span className="plus-text"><b>Share a trip item</b><span>A stay, travel, saved place or a day's plan</span></span>
            </button>
            <button type="button" className="plus-opt" onClick={() => { setPlusMenu(false); setPolling(true); }}>
              <span className="plus-ico"><svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 20V10M12 20V4M19 20v-7" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" /></svg></span>
              <span className="plus-text"><b>Create a poll</b><span>Let the group vote: places, dates, anything</span></span>
            </button>
          </div>
        </Modal>
      )}
      {polling && <PollComposer tripId={id} onCreate={createPoll} onClose={() => setPolling(false)} />}
      {sharing && (
        <ShareSheet
          tripId={id}
          onClose={() => setSharing(false)}
          onPick={(card) => {
            setSharing(false);
            send(undefined, card);
          }}
        />
      )}
    </div>
  );
}
