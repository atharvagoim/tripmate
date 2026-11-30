// "Delete trip" sheet (owner only): says exactly what goes, and asks you to type the trip's name,
// because deleting can't be undone and it removes the trip for every mate too.
import { useState } from 'react';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default function DeleteTrip({ trip, people, onDelete, onCancel }) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const name = trip.title.trim();
  const ok = typed.trim().toLowerCase() === name.toLowerCase();
  const mates = people.filter((p) => !p.owner);

  const whatGoes = [
    trip.stays?.length && plural(trip.stays.length, 'stay'),
    trip.transports?.length && plural(trip.transports.length, 'ticket'),
    trip.expenses?.length && plural(trip.expenses.length, 'expense'),
    trip.saved?.length && plural(trip.saved.length, 'saved place'),
  ].filter(Boolean);

  const go = async (e) => {
    e.preventDefault();
    if (!ok) return;
    setBusy(true);
    setErr('');
    try {
      await onDelete();
    } catch (e2) {
      setErr(e2.message);
      setBusy(false);
    }
  };

  return (
    <form className="del-trip" onSubmit={go}>
      <p className="del-lead">
        This deletes <b>{name}</b> for good. It can't be undone.
      </p>
      <ul className="del-list">
        <li>{whatGoes.length ? `Everything in it: ${whatGoes.join(', ')}` : 'Everything in it (it has no stays, tickets or expenses yet)'}</li>
        {mates.length > 0 && (
          <li>
            {mates.length === 1 ? mates[0].name : `${mates[0].name} and ${plural(mates.length - 1, 'other')}`} will lose access too
          </li>
        )}
        <li>Your messages with trip mates stay in your DMs</li>
      </ul>
      <label className="del-confirm">
        <span>Type <b>{name}</b> to confirm</span>
        <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={name} autoComplete="off" autoCapitalize="off" spellCheck="false" />
      </label>
      {err && <div className="error">{err}</div>}
      <div className="del-actions">
        <button type="button" className="del-cancel" onClick={onCancel} disabled={busy}>Cancel</button>
        <button className="del-go" disabled={!ok || busy}>{busy ? 'Deleting…' : 'Delete trip'}</button>
      </div>
    </form>
  );
}
