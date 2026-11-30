// Itinerary as a timeline: days, then each item with a dot on a vertical line, a time pill and a card
// (black icon, bold title, grey detail). Tap a card to edit it.
import { nights, money } from '../utils';
import { fmtClock } from './ui';

// Solid black glyphs (24×24) for each kind of item
const GLYPH = {
  flight: 'M21 15.6v-2l-8-5V3.9a1.5 1.5 0 0 0-3 0v4.7l-8 5v2l8-2.5V18l-2.2 1.6V21l3.7-1 3.7 1v-1.4L13 18v-4.9z',
  train: 'M7 3h10a3 3 0 0 1 3 3v9a3 3 0 0 1-2.2 2.9l1.9 2.6a.8.8 0 1 1-1.3.9L16.2 18H7.8l-2.2 3.4a.8.8 0 1 1-1.3-.9l1.9-2.6A3 3 0 0 1 4 15V6a3 3 0 0 1 3-3zM6 6.5V11h12V6.5a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1zm2 6.7a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zm8 0a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z',
  bus: 'M6.5 2.5h11A2.5 2.5 0 0 1 20 5v12a2 2 0 0 1-1 1.7V20a1 1 0 0 1-2 0v-1H7v1a1 1 0 0 1-2 0v-1.3A2 2 0 0 1 4 17V5a2.5 2.5 0 0 1 2.5-2.5zM6 6v5h12V6zm1.8 7.3a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zm8.4 0a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z',
  car: 'M6.5 6.5a2 2 0 0 1 1.8-1.2h7.4a2 2 0 0 1 1.8 1.2L19 10h.5a1.5 1.5 0 0 1 1.5 1.5V16a1 1 0 0 1-1 1h-1v1.5a1 1 0 0 1-2 0V17H7v1.5a1 1 0 0 1-2 0V17H4a1 1 0 0 1-1-1v-4.5A1.5 1.5 0 0 1 4.5 10H5zM7.2 10h9.6l-1-2.6a.5.5 0 0 0-.5-.3H8.7a.5.5 0 0 0-.5.3zm-.4 2.2a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zm10.4 0a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z',
  ferry: 'M4 14h16l-2.2 4.4A2 2 0 0 1 16 19.5H8a2 2 0 0 1-1.8-1.1zM7 13V8.5A1.5 1.5 0 0 1 8.5 7H11V4.5a1 1 0 0 1 2 0V7h2.5A1.5 1.5 0 0 1 17 8.5V13z',
  other: 'M12 2.5a7 7 0 0 0-7 7c0 5.2 7 12 7 12s7-6.8 7-12a7 7 0 0 0-7-7zm0 4.3a2.7 2.7 0 1 1 0 5.4 2.7 2.7 0 0 1 0-5.4z',
  stay: 'M3 6.5a1 1 0 0 1 2 0V13h6V9.5A1.5 1.5 0 0 1 12.5 8H18a3 3 0 0 1 3 3v8a1 1 0 0 1-2 0v-2H5v2a1 1 0 0 1-2 0zm5 2a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
};
const Glyph = ({ kind }) => (
  <svg className="tl-glyph" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
    <path d={GLYPH[kind] || GLYPH.other} fill="currentColor" fillRule="evenodd" />
  </svg>
);

const DAY = 86400000;
// Group by the day on the user's own calendar (a 1 AM party belongs to the next day, not UTC's)
const dayKey = (at) => new Date(at).toDateString();
const dayLabel = (at) => new Date(at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

export default function Itinerary({ trip, onAddStay, onAddTransport, onEditStay, onEditTransport, onExploreCat, onExplore, onAddMenu, onEditPlace }) {
  // One chronological list of travel legs and check-ins
  const events = [
    ...trip.transports.map((t) => ({ kind: 'transport', at: t.depart, item: t })),
    ...trip.stays.map((s) => ({ kind: 'checkin', at: s.checkIn, item: s })),
    ...trip.saved.filter((p) => p.planAt).map((p) => ({ kind: 'place', at: p.planAt, item: p })),
  ].sort((a, b) => new Date(a.at) - new Date(b.at));

  // Group by day
  const days = [];
  for (const e of events) {
    const key = dayKey(e.at);
    if (!days.length || days[days.length - 1].key !== key) days.push({ key, at: e.at, items: [] });
    days[days.length - 1].items.push(e);
  }
  const start = trip.startDate ? new Date(new Date(trip.startDate).toDateString()).getTime() : null;
  const dayNo = (at, i) => (start != null ? Math.round((new Date(new Date(at).toDateString()).getTime() - start) / DAY) + 1 : i + 1);

  return (
    <div className="itinerary tl">

      {!events.length && <p className="tl-empty">Nothing planned yet. Add your tickets and where you're staying, and they'll line up here.</p>}

      {days.map((d, di) => {
        const n = dayNo(d.at, di);
        return (
          <section key={d.key} className="tl-day">
            <h3 className="tl-day-head">
              {n >= 1 && <b>Day {n}</b>}
              <span>{dayLabel(d.at)}</span>
            </h3>
            <ol className="tl-list">
              {d.items.map((e) => {
                if (e.kind === 'transport') {
                  const t = e.item;
                  const sub = [[t.carrier, t.number].filter(Boolean).join(' '), t.price != null && money(t.price), t.pnr && `PNR ${t.pnr}`].filter(Boolean).join(' · ');
                  return (
                    <li key={`t${t._id}`} className="tl-row">
                      <span className="tl-time">{fmtClock(t.depart)}</span>
                      <div className="tl-card" role="button" tabIndex={0} onClick={() => onEditTransport(t)} onKeyDown={(ev) => ev.key === 'Enter' && onEditTransport(t)}>
                        <Glyph kind={t.mode} />
                        <div className="tl-main">
                          <div className="tl-title">{t.from} to {t.to}</div>
                          {sub && <div className="tl-sub">{sub}</div>}
                          {t.link && (
                            <div className="tl-links">
                              <a className="tl-link" href={t.link} target="_blank" rel="noreferrer" onClick={(ev) => ev.stopPropagation()}>View tickets</a>
                            </div>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                }
                if (e.kind === 'place') {
                  const p = e.item;
                  const sub = [p.area, p.priceLevel].filter(Boolean).join(' · ');
                  return (
                    <li key={`p${p._id}`} className="tl-row">
                      <span className="tl-time">{fmtClock(p.planAt)}</span>
                      <div className="tl-card" role="button" tabIndex={0} onClick={() => onEditPlace?.(p)} onKeyDown={(ev) => ev.key === 'Enter' && onEditPlace?.(p)}>
                        <Glyph kind="other" />
                        <div className="tl-main">
                          <div className="tl-title">{p.name}</div>
                          {sub && <div className="tl-sub">{sub}</div>}
                          {p.mapsUrl && (
                            <div className="tl-links">
                              <a className="tl-link" href={p.mapsUrl} target="_blank" rel="noreferrer" onClick={(ev) => ev.stopPropagation()}>Maps</a>
                            </div>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                }
                const s = e.item;
                const nn = nights(s.checkIn, s.checkOut);
                const sub = [`${nn} night${nn === 1 ? '' : 's'}`, s.city, s.price != null && money(s.price)].filter(Boolean).join(' · ');
                return (
                  <li key={`s${s._id}`} className="tl-row">
                    <span className="tl-time">{fmtClock(s.checkIn)}</span>
                    <div className="tl-card" role="button" tabIndex={0} onClick={() => onEditStay(s)} onKeyDown={(ev) => ev.key === 'Enter' && onEditStay(s)}>
                      <Glyph kind="stay" />
                      <div className="tl-main">
                        <div className="tl-title">Check-in at {s.name}</div>
                        <div className="tl-sub">{sub}</div>
                        <div className="tl-links">
                          {s.link && (
                            <a className="tl-link" href={s.link} target="_blank" rel="noreferrer" onClick={(ev) => ev.stopPropagation()}>View booking</a>
                          )}
                          <button
                            className="tl-link"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              onExplore(s._id);
                            }}
                          >
                            Nearby
                          </button>
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}

      <button className="tl-add" onClick={onAddMenu}>
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
        Add Activity
      </button>
    </div>
  );
}
