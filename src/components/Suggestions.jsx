// Suggestions: trip mates' proposed changes. The host approves (applied) or rejects them;
// whoever suggested something can withdraw it while it's waiting.
import { useState } from 'react';
import { Avatar } from './Mates';
import { money } from '../utils';

const day = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '');
const dayTime = (d) => (d ? `${day(d)}, ${new Date(d).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : '');
const ago = (d) => {
  const m = Math.round((Date.now() - new Date(d).getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
};
const TRIP_LABELS = { title: 'Trip name', origin: 'Travelling from', destination: 'Destination', startDate: 'Start', endDate: 'End', cover: 'Cover' };
const MODE = { flight: 'Flight', train: 'Train', bus: 'Bus', car: 'Car', ferry: 'Ferry', other: 'Travel' };

const stayLine = (s) => [s.city, s.checkIn && `${day(s.checkIn)} – ${day(s.checkOut)}`, s.price != null && s.price !== '' && money(s.price)].filter(Boolean).join(' · ');
const legLine = (t) => [MODE[t.mode] || 'Travel', t.depart && dayTime(t.depart), t.price != null && t.price !== '' && money(t.price)].filter(Boolean).join(' · ');

// What the suggestion would do, in plain words: { title, lines[] }
function describe(sg, trip) {
  const d = sg.data || {};
  const list = sg.path === 'trip' ? null : trip[sg.path] || [];
  const cur = sg.subId ? list?.find((x) => String(x._id) === String(sg.subId)) : null;
  const gone = sg.subId && !cur;

  if (sg.path === 'trip') {
    const lines = Object.keys(d)
      .filter((k) => TRIP_LABELS[k] && String(d[k] ?? '') !== String(trip[k] ?? ''))
      .map((k) => `${TRIP_LABELS[k]}: ${/Date$/.test(k) ? day(d[k]) || 'not set' : d[k] || 'not set'}`);
    return { title: 'Change the trip details', lines: lines.length ? lines : ['No visible change'] };
  }
  if (sg.path === 'stays') {
    if (sg.action === 'add') return { title: `Add a stay: ${d.name || 'Stay'}`, lines: [stayLine(d)].filter(Boolean) };
    if (gone) return { title: 'Change a stay that no longer exists', lines: [] };
    if (sg.action === 'remove') return { title: `Remove the stay: ${cur.name}`, lines: [stayLine(cur)].filter(Boolean) };
    return { title: `Change the stay: ${cur.name}`, lines: [stayLine({ ...cur, ...d })].filter(Boolean) };
  }
  if (sg.path === 'transports') {
    const name = (t) => `${t.from || '?'} → ${t.to || '?'}`;
    if (sg.action === 'add') return { title: `Add travel: ${name(d)}`, lines: [legLine(d)].filter(Boolean) };
    if (gone) return { title: 'Change travel that no longer exists', lines: [] };
    if (sg.action === 'remove') return { title: `Remove travel: ${name(cur)}`, lines: [legLine(cur)].filter(Boolean) };
    return { title: `Change travel: ${name(cur)}`, lines: [legLine({ ...cur, ...d })].filter(Boolean) };
  }
  if (sg.path === 'saved') {
    if (gone) return { title: 'Plan a place that was removed', lines: [] };
    if (!d.planAt) return { title: `Take ${cur.name} off the itinerary`, lines: [] };
    return { title: `${cur.planAt ? 'Move' : 'Add'} ${cur.name} ${cur.planAt ? 'to' : 'to the itinerary on'} ${dayTime(d.planAt)}`, lines: [cur.area].filter(Boolean) };
  }
  return { title: 'Suggested change', lines: [] };
}

export default function Suggestions({ trip, me, isHost, onApprove, onReject }) {
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState('');
  const all = trip.suggestions || [];
  const visible = isHost ? all : all.filter((x) => String(x.by?._id) === String(me.id));
  const hostName = trip.user?.name?.split(' ')[0] || 'the host';

  const act = async (sg, fn) => {
    setBusy(sg._id);
    setErr('');
    try {
      await fn(sg);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="sg">
      {!isHost && <p className="sg-intro">Only {hostName} can change the plan directly. Your changes wait here until {hostName} approves them.</p>}
      {err && <div className="error">{err}</div>}

      {!visible.length ? (
        <p className="sg-empty">{isHost ? 'No suggestions right now.' : "You haven't suggested anything that's still waiting."}</p>
      ) : (
        <ul className="sg-list">
          {visible.map((sg) => {
            const { title, lines } = describe(sg, trip);
            const mine = String(sg.by?._id) === String(me.id);
            const who = mine ? 'You' : sg.by?.name?.split(' ')[0] || 'A mate';
            return (
              <li key={sg._id} className="sg-item">
                <div className="sg-head">
                  <Avatar name={sg.by?.name} src={sg.by?.avatar} size={36} />
                  <span className="sg-who">
                    <strong>{who}</strong> suggested
                    <span className="sg-when">{ago(sg.createdAt)}</span>
                  </span>
                </div>
                <div className="sg-body">
                  <div className="sg-title">{title}</div>
                  {lines.map((l, i) => <div key={i} className="sg-line">{l}</div>)}
                </div>
                <div className="sg-actions">
                  {isHost ? (
                    <>
                      <button className="sg-btn reject" disabled={busy === sg._id} onClick={() => act(sg, onReject)}>Reject</button>
                      <button className="sg-btn approve" disabled={busy === sg._id} onClick={() => act(sg, onApprove)}>Approve</button>
                    </>
                  ) : (
                    mine && (
                      <>
                        <span className="sg-wait">Waiting for {hostName}</span>
                        <button className="sg-btn reject" disabled={busy === sg._id} onClick={() => act(sg, onReject)}>Withdraw</button>
                      </>
                    )
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
