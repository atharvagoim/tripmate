// Group chat: shared trip items. <ShareSheet> picks something from the trip; <ChatCard> shows it in the thread.
import { useEffect, useState } from 'react';
import { api } from '../api';
import Modal from './Modal';
import { SectionIcon, CategoryIcon } from './ui';
import { ModeIcon } from './GettingThere';

const PIN = 'M12 2.5a7 7 0 0 0-7 7c0 5.2 7 12 7 12s7-6.8 7-12a7 7 0 0 0-7-7zm0 4.3a2.7 2.7 0 1 1 0 5.4 2.7 2.7 0 0 1 0-5.4z';
const BED = 'M3 6.5a1 1 0 0 1 2 0V13h6V9.5A1.5 1.5 0 0 1 12.5 8H18a3 3 0 0 1 3 3v8a1 1 0 0 1-2 0v-2H5v2a1 1 0 0 1-2 0zm5 2a2 2 0 1 1 0 4 2 2 0 0 1 0-4z';
const Glyph = ({ d, size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d={d} fill="currentColor" fillRule="evenodd" /></svg>
);
const ItemIcon = ({ icon, size = 18 }) =>
  icon === 'stay' ? <Glyph d={BED} size={size} /> : icon === 'place' ? <Glyph d={PIN} size={size} /> : <ModeIcon mode={icon} size={size} />;

const KIND_LABEL = { stay: 'Stay', travel: 'Travel', place: 'Place', day: 'Itinerary' };
const dayFmt = (d) => new Date(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const timeFmt = (d) => new Date(d).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const localDay = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};

// A shared card inside a chat bubble. Tap opens the matching part of the trip.
export function ChatCard({ card, onOpen }) {
  const icon = card.kind === 'stay' ? 'stay' : card.kind === 'place' ? 'place' : card.kind === 'travel' ? card.mode : null;
  return (
    <div className={`cc cc-${card.kind}`} role="button" tabIndex={0} onClick={onOpen} onKeyDown={(e) => e.key === 'Enter' && onOpen()}>
      <div className="cc-top">
        <span className="cc-ico">{card.kind === 'day' ? <SectionIcon id="plan" /> : card.kind === 'place' && card.category ? <CategoryIcon id={card.category} size={18} /> : <ItemIcon icon={icon} />}</span>
        <span className="cc-kind">{KIND_LABEL[card.kind]}</span>
      </div>
      <div className="cc-title">{card.title}</div>
      {card.sub && <div className="cc-sub">{card.sub}</div>}
      {card.kind === 'day' && (
        <ol className="cc-items">
          {card.items.map((it, i) => (
            <li key={i}>
              <span className="cc-time">{it.time}</span>
              <span className="cc-item-ico"><ItemIcon icon={it.icon} size={14} /></span>
              <span className="cc-item-title">{it.title}</span>
            </li>
          ))}
          {card.more > 0 && <li className="cc-more">+{card.more} more</li>}
        </ol>
      )}
      {(card.mapsUrl || card.link) && (
        <div className="cc-links">
          {card.mapsUrl && (
            <a href={card.mapsUrl} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
              <img src="/ui/maps.png" alt="" width="13" height="13" /> Maps
            </a>
          )}
          {card.link && <a href={card.link} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>View booking</a>}
        </div>
      )}
    </div>
  );
}

// Where tapping a card goes on the trip page
export const cardTab = (card) => (card.kind === 'place' ? 'saved' : 'plan');

// Pick a trip item to share
export function ShareSheet({ tripId, onPick, onClose, title = 'Share in chat', action = 'Send' }) {
  const [trip, setTrip] = useState(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState('day');
  useEffect(() => {
    api(`/trips/${tripId}`).then((d) => setTrip(d.trip)).catch((e) => setErr(e.message));
  }, [tripId]);

  const days = (() => {
    if (!trip) return [];
    const events = [
      ...trip.transports.filter((t) => t.depart).map((t) => t.depart),
      ...trip.stays.filter((s) => s.checkIn).map((s) => s.checkIn),
      ...trip.saved.filter((p) => p.planAt).map((p) => p.planAt),
    ];
    const map = new Map();
    for (const at of events) map.set(localDay(at), (map.get(localDay(at)) || 0) + 1);
    const start = trip.startDate ? new Date(`${trip.startDate.slice(0, 10)}T00:00:00`) : null;
    return [...map.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, count]) => {
        const n = start ? Math.round((new Date(`${date}T00:00:00`) - start) / 86400000) + 1 : null;
        return { date, count, label: `${n >= 1 ? `Day ${n} · ` : ''}${dayFmt(`${date}T12:00:00`)}` };
      });
  })();

  const TABS = [
    ['day', 'Itinerary'],
    ['stay', 'Stays'],
    ['travel', 'Travel'],
    ['place', 'Places'],
  ];
  const rows = !trip
    ? []
    : tab === 'day'
      ? days.map((d) => ({ key: d.date, icon: <SectionIcon id="plan" />, title: d.label, sub: `${d.count} planned`, card: { kind: 'day', date: d.date } }))
      : tab === 'stay'
        ? trip.stays.map((s) => ({ key: s._id, icon: <ItemIcon icon="stay" size={20} />, title: s.name, sub: [s.city, s.checkIn && `${dayFmt(s.checkIn)} – ${dayFmt(s.checkOut)}`].filter(Boolean).join(' · '), card: { kind: 'stay', id: s._id } }))
        : tab === 'travel'
          ? trip.transports.map((t) => ({ key: t._id, icon: <ModeIcon mode={t.mode} size={20} />, title: `${t.from} → ${t.to}`, sub: t.depart ? `${dayFmt(t.depart)}, ${timeFmt(t.depart)}` : '', card: { kind: 'travel', id: t._id } }))
          : trip.saved.map((p) => ({ key: p._id, icon: p.category ? <CategoryIcon id={p.category} size={20} /> : <ItemIcon icon="place" size={20} />, title: p.name, sub: [p.area, p.planAt && `${dayFmt(p.planAt)}, ${timeFmt(p.planAt)}`].filter(Boolean).join(' · '), card: { kind: 'place', id: p._id } }));
  const empty = { day: 'Nothing on the itinerary yet.', stay: 'No stays added yet.', travel: 'No travel added yet.', place: 'No saved places yet.' }[tab];

  return (
    <Modal title={title} onClose={onClose} className="share-sheet">
      <div className="ss-tabs" role="tablist">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      {err && <div className="error">{err}</div>}
      {!trip && !err && <div className="spinner" />}
      {trip && !rows.length && <p className="ss-empty">{empty}</p>}
      <ul className="ss-list">
        {rows.map((r) => (
          <li key={r.key}>
            <button className="ss-row" onClick={() => onPick(r.card, r)}>
              <span className="ss-ico">{r.icon}</span>
              <span className="ss-main">
                <span className="ss-title">{r.title}</span>
                {r.sub && <span className="ss-sub">{r.sub}</span>}
              </span>
              <span className="ss-send">{action}</span>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
