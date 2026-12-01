// Group chat polls: <PollComposer> builds one (text options or trip items), <PollCard> shows it with live votes.
import { useState } from 'react';
import Modal from './Modal';
import { ShareSheet } from './ChatCards';
import { Avatar } from './Mates';

const MAX = 6;

export function PollComposer({ tripId, onCreate, onClose }) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState([{ text: '' }, { text: '' }]);
  const [multi, setMulti] = useState(false);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const filled = options.filter((o) => o.card || o.text.trim());
  const canCreate = question.trim() && filled.length >= 2 && !busy;
  const setText = (i, text) => setOptions((all) => all.map((o, j) => (j === i ? { text } : o)));
  const remove = (i) => setOptions((all) => (all.length > 2 ? all.filter((_, j) => j !== i) : all.map((o, j) => (j === i ? { text: '' } : o))));
  const addTripItem = (card, row) => {
    setPicking(false);
    setOptions((all) => {
      const empty = all.findIndex((o) => !o.card && !o.text.trim());
      const item = { card, title: row?.title || 'Trip item' };
      if (empty >= 0) return all.map((o, j) => (j === empty ? item : o));
      return all.length < MAX ? [...all, item] : all;
    });
  };

  const create = async (e) => {
    e.preventDefault();
    if (!canCreate) return;
    setBusy(true);
    setErr('');
    try {
      await onCreate({ question: question.trim(), multi, options: filled.map((o) => (o.card ? { card: o.card } : { text: o.text.trim() })) });
    } catch (ex) {
      setErr(ex.message);
      setBusy(false);
    }
  };

  if (picking) return <ShareSheet tripId={tripId} title="Add a trip item as an option" action="Add" onPick={addTripItem} onClose={() => setPicking(false)} />;

  return (
    <Modal title="Create a poll" onClose={onClose} className="poll-sheet">
      <form className="pc" onSubmit={create}>
        <label className="pc-q">
          <span>Question</span>
          <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="e.g. Where should we eat on day 2?" maxLength={140} autoFocus />
        </label>
        <div className="pc-opts">
          <span className="pc-lbl">Options</span>
          {options.map((o, i) => (
            <div key={i} className="pc-opt">
              {o.card ? (
                <span className="pc-item">
                  <span className="pc-item-kind">{o.card.kind === 'day' ? 'Day' : o.card.kind === 'stay' ? 'Stay' : o.card.kind === 'travel' ? 'Travel' : 'Place'}</span>
                  {o.title}
                </span>
              ) : (
                <input value={o.text} onChange={(e) => setText(i, e.target.value)} placeholder={`Option ${i + 1}`} maxLength={80} />
              )}
              <button type="button" className="pc-x" onClick={() => remove(i)} aria-label={`Remove option ${i + 1}`}>
                <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
              </button>
            </div>
          ))}
          {options.length < MAX && (
            <div className="pc-add-row">
              <button type="button" className="pc-add" onClick={() => setOptions((all) => [...all, { text: '' }])}>+ Add option</button>
              <button type="button" className="pc-add" onClick={() => setPicking(true)}>+ From trip</button>
            </div>
          )}
        </div>
        <label className="tickbox pc-multi">
          <input type="checkbox" checked={multi} onChange={(e) => setMulti(e.target.checked)} />
          Allow more than one answer
        </label>
        {err && <div className="error">{err}</div>}
        <button className="pc-go" disabled={!canCreate}>{busy ? 'Creating…' : 'Create poll'}</button>
      </form>
    </Modal>
  );
}

// A poll inside the chat. Tap an option to vote (again to take it back).
export function PollCard({ poll, people, onVote, pending }) {
  const max = Math.max(1, ...poll.options.map((o) => o.count));
  const person = (id) => people.find((p) => p.id === id) || { id, name: '?', avatar: '' };
  return (
    <div className={`poll ${poll.closed ? 'closed' : ''}`}>
      <div className="poll-top">
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 20V10M12 20V4M19 20v-7" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg>
        <span>{poll.closed ? 'Poll closed' : poll.multi ? 'Poll · pick one or more' : 'Poll · pick one'}</span>
      </div>
      <div className="poll-q">{poll.question}</div>
      <ul className="poll-opts">
        {poll.options.map((o) => {
          const pct = poll.total ? Math.round((o.count / poll.total) * 100) : 0;
          const lead = poll.closed && o.count === max && o.count > 0;
          return (
            <li key={o.id}>
              <button type="button" className={`poll-opt ${o.mine ? 'mine' : ''} ${lead ? 'lead' : ''}`} disabled={poll.closed || pending} onClick={() => onVote(o.id)} aria-pressed={o.mine}>
                <span className="poll-bar" style={{ width: `${poll.total ? (o.count / poll.total) * 100 : 0}%` }} />
                <span className={`poll-tick ${poll.multi ? 'sq' : ''}`}>{o.mine && <svg width="11" height="11" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" /></svg>}</span>
                <span className="poll-text">
                  {o.card && <span className="poll-kind">{o.card.kind === 'day' ? 'Day' : o.card.kind === 'stay' ? 'Stay' : o.card.kind === 'travel' ? 'Travel' : 'Place'}</span>}
                  {o.text}
                </span>
                <span className="poll-faces">
                  {o.voters.slice(0, 3).map((v) => {
                    const p = person(v);
                    return <Avatar key={v} name={p.name} src={p.avatar} size={18} />;
                  })}
                </span>
                <span className="poll-count">{poll.total ? `${pct}%` : ''}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="poll-foot">{poll.total === 0 ? 'No votes yet' : `${poll.total} ${poll.total === 1 ? 'person' : 'people'} voted`}{!poll.closed && ' · tap to vote'}</div>
    </div>
  );
}
