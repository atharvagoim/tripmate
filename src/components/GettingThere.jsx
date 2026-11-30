import { useState } from 'react';
import { api } from '../api';
import { toDateInput, fmtDay } from '../utils';

// Filled transport glyphs (Material icons, Apache 2.0)
const MODE_ICONS = {
  flight: 'M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z',
  train: 'M12 2c-4 0-8 .5-8 4v9.5C4 17.43 5.57 19 7.5 19L6 20.5v.5h2.23l2-2H14l2 2h2v-.5L16.5 19c1.93 0 3.5-1.57 3.5-3.5V6c0-3.5-3.58-4-8-4zM7.5 17c-.83 0-1.5-.67-1.5-1.5S6.67 14 7.5 14s1.5.67 1.5 1.5S8.33 17 7.5 17zm3.5-7H6V6h5v4zm2 0V6h5v4h-5zm3.5 7c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5z',
  bus: 'M4 16c0 .88.39 1.67 1 2.22V20c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h8v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1.78c.61-.55 1-1.34 1-2.22V6c0-3.5-3.58-4-8-4s-8 .5-8 4v10zm3.5 1c-.83 0-1.5-.67-1.5-1.5S6.67 14 7.5 14s1.5.67 1.5 1.5S8.33 17 7.5 17zm9 0c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm1.5-6H6V6h12v5z',
  car: 'M18.92 6.01C18.72 5.42 18.16 5 17.5 5h-11c-.66 0-1.21.42-1.42 1.01L3 12v8c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h12v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-8l-2.08-5.99zM6.5 16c-.83 0-1.5-.67-1.5-1.5S5.67 13 6.5 13s1.5.67 1.5 1.5S7.33 16 6.5 16zm11 0c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zM5 11l1.5-4.5h11L19 11H5z',
  ferry: 'M20 21c-1.39 0-2.78-.47-4-1.32-2.44 1.71-5.56 1.71-8 0C6.78 20.53 5.39 21 4 21H2v2h2c1.38 0 2.74-.35 4-.99 2.52 1.29 5.48 1.29 8 0 1.26.65 2.62.99 4 .99h2v-2h-2zM3.95 19H4c1.6 0 3.02-.88 4-2 .98 1.12 2.4 2 4 2s3.02-.88 4-2c.98 1.12 2.4 2 4 2h.05l1.89-6.68c.08-.26.06-.54-.06-.78s-.34-.42-.6-.5L20 10.62V6c0-1.1-.9-2-2-2h-3V1H9v3H6c-1.1 0-2 .9-2 2v4.62l-1.29.42c-.26.08-.48.26-.6.5s-.15.52-.06.78L3.95 19zM6 6h12v3.97L12 8 6 9.97V6z',
};
const MODE_LABEL = { flight: 'Flight', train: 'Train', bus: 'Bus', car: 'Car', ferry: 'Ferry', other: 'Other' };

export function ModeIcon({ mode, size = 22 }) {
  const d = MODE_ICONS[mode] || MODE_ICONS.car;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} fill="currentColor" />
    </svg>
  );
}

// "₹3,500–7,000 (est.)" -> "₹3,500–7,000" (the card already says it's approximate)
const cleanPrice = (s = '') => s.replace(/\s*\(?\b(est\.?|estimated?|approx\.?)\)?/gi, '').replace(/\s{2,}/g, ' ').trim();

// The AI writes prices freely: "₹4,500-₹7,000 per person (economy)", "₹6,000-₹9,000 total (fuel, tolls…)".
// Row shows just the range + a short unit ("per person", "per car", "total"); the full text goes in details.
const splitPrice = (raw = '') => {
  const s = cleanPrice(raw);
  const m = s.match(/^\s*((?:₹|rs\.?|inr)?\s?[\d,.]+\s*[kKlL]?(?:\s*(?:-|–|—|to)\s*(?:₹|rs\.?|inr)?\s?[\d,.]+\s*[kKlL]?)?)\s*(.*)$/i);
  if (!m) return { price: s, unit: '', extra: '' };
  const price = m[1].replace(/\s*(?:-|—|to)\s*/i, '–').replace(/\s+/g, ' ').trim();
  const rest = m[2].trim();
  const per = rest.match(/(?:\/|\bper\b)\s*([a-z]+)/i);
  const unit = per ? `per ${per[1].toLowerCase()}` : /\btotal\b/i.test(rest) ? 'total' : 'per person';
  return { price, unit, extra: rest };
};

// "₹4,500–₹7,000" -> 4500 ; "₹1.2k" -> 1200 ; "₹1.5L" -> 150000
const priceLow = (price = '') => {
  const m = price.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*([kKlL])?/);
  if (!m) return null;
  const n = parseFloat(m[1]);
  return m[2] ? n * (/k/i.test(m[2]) ? 1000 : 100000) : n;
};

// "1.5 h flight + 2 h road" -> 3.5 ; "12-14 hrs" -> 12 ; "1h 15m" -> 1.25 (ranges count their low end)
const hoursOf = (s = '') => {
  let total = 0;
  let found = false;
  const re = /(\d+(?:\.\d+)?)(?:\s*[-–]\s*\d+(?:\.\d+)?)?\s*(hours?|hrs?|h|minutes?|mins?|m)\b/gi;
  for (const m of s.matchAll(re)) {
    found = true;
    total += /^h/i.test(m[2]) ? parseFloat(m[1]) : parseFloat(m[1]) / 60;
  }
  return found ? total : null;
};

// "12-13 h (≈700 km) depending on traffic" -> "12-13 h"; the full text goes in details
const shortTime = (s = '') => s.split(/\s*[(,;]|\s+depending\b/i)[0].trim() || s;

// Which option the one-line recommendation points at
const pickMode = (text = '', modes) => {
  const t = text.toLowerCase();
  const words = { flight: ['flight', 'fly', 'flying'], train: ['train', 'rail'], bus: ['bus'], car: ['car', 'drive', 'driving', 'cab', 'road trip'], ferry: ['ferry', 'boat'] };
  let best = null;
  let at = Infinity;
  for (const m of modes) {
    for (const w of words[m] || [m]) {
      const i = t.indexOf(w);
      if (i >= 0 && i < at) {
        at = i;
        best = m;
      }
    }
  }
  return best;
};

// "2027-01-05" -> { day: "Tue", date: "5 Jan" }
const prettyDate = (v) => {
  if (!v) return null;
  const d = new Date(`${v}T00:00:00`);
  if (isNaN(d)) return null;
  return {
    day: d.toLocaleDateString('en-IN', { weekday: 'short' }),
    date: d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
    year: d.getFullYear(),
  };
};

export default function GettingThere({ trip, onAdd }) {
  const [from, setFrom] = useState(trip.origin || '');
  const [to, setTo] = useState(trip.stays[0]?.city || trip.destination || '');
  const [date, setDate] = useState(toDateInput(trip.startDate));
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [res, setRes] = useState(null);
  const [open, setOpen] = useState(null);
  const [sortBy, setSortBy] = useState('best');

  const run = async (e) => {
    e?.preventDefault();
    setLoading(true);
    setErr('');
    setOpen(null);
    try {
      setRes(await api(`/ai/trips/${trip._id}/getting-there`, { method: 'POST', body: { from, to, date: date || undefined } }));
    } catch (e) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  };
  const swap = () => {
    setFrom(to);
    setTo(from);
  };

  const booked = trip.transports;
  const options = res?.options || [];
  const best = res ? pickMode(res.recommendation, options.map((o) => o.mode)) : null;
  // Numbers for comparing: lowest price per person (a "total" is split across the group) and hours
  const groupSize = Math.max(1, 1 + (trip.members || []).length);
  const scored = options.map((o) => {
    const { price, unit } = splitPrice(o.costRange);
    const low = priceLow(price);
    return { o, cost: low == null ? null : unit === 'total' || unit === 'per car' ? low / groupSize : low, hours: hoursOf(o.duration) };
  });
  const minOf = (k) => {
    const v = scored.map((s) => s[k]).filter((x) => x != null);
    return v.length > 1 ? Math.min(...v) : null;
  };
  const cheapest = minOf('cost');
  const fastest = minOf('hours');
  const tagsFor = (s) => ({ best: s.o.mode === best, cheap: cheapest != null && s.cost === cheapest, fast: fastest != null && s.hours === fastest });
  const by = (k) => (a, b) => (a[k] ?? Infinity) - (b[k] ?? Infinity);
  const sorted = (
    sortBy === 'cheap' ? [...scored].sort(by('cost'))
    : sortBy === 'fast' ? [...scored].sort(by('hours'))
    : best ? [...scored.filter((s) => s.o.mode === best), ...scored.filter((s) => s.o.mode !== best)]
    : scored
  );
  const pd = prettyDate(date);

  return (
    <div className="gt">
      <form className="gt-search" onSubmit={run}>
        <div className="gt-route">
          <span className="gt-rail" aria-hidden="true"><i /><b /><i className="end" /></span>
          <div className="gt-fields">
            <label className="gt-field">
              <span>From</span>
              <input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="Mumbai" required />
            </label>
            <label className="gt-field">
              <span>To</span>
              <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="Goa" required />
            </label>
          </div>
          <button type="button" className="gt-swap" onClick={swap} aria-label="Swap from and to">
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4v14M4.5 14.5 8 18l3.5-3.5M16 20V6M12.5 9.5 16 6l3.5 3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
        </div>

        <label className="gt-when">
          <svg className="gt-when-ico" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 2.5a1 1 0 0 1 1 1V5h8V3.5a1 1 0 1 1 2 0V5h.5A2.5 2.5 0 0 1 21 7.5v11a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18.5v-11A2.5 2.5 0 0 1 5.5 5H6V3.5a1 1 0 0 1 1-1zM5 10v8.5c0 .28.22.5.5.5h13a.5.5 0 0 0 .5-.5V10H5z" fill="currentColor" fillRule="evenodd" /></svg>
          <span className="gt-when-text">
            <span className="gt-when-label">Travel date</span>
            {pd ? (
              <span className="gt-when-val"><strong>{pd.day}, {pd.date}</strong> {pd.year}</span>
            ) : (
              <span className="gt-when-val muted">Pick a date</span>
            )}
          </span>
          <span className="gt-when-change">Change</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Travel date" />
        </label>

        <button className="gt-go" disabled={loading}>{loading ? 'Comparing…' : 'Compare ways to get there'}</button>
        {err && <div className="error">{err}</div>}
      </form>

      {booked.length > 0 && (
        <section className="gt-sec">
          <h2 className="gt-h">Booked</h2>
          <ul className="gt-booked">
            {booked.map((t) => (
              <li key={t._id}>
                <span className={`gt-badge m-${t.mode}`}><ModeIcon mode={t.mode} size={24} /></span>
                <span className="gt-booked-main">
                  <strong>{t.from} → {t.to}</strong>
                  <span>{MODE_LABEL[t.mode] || 'Travel'}{t.depart ? ` · ${fmtDay(t.depart)}` : ''}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {loading && (
        <section className="gt-sec gt-results" aria-hidden="true">
          {[0, 1, 2].map((i) => <div key={i} className="gt-skel" />)}
        </section>
      )}

      {res && !loading && (
        <section className="gt-sec gt-results">
          <div className="gt-res-head">
            <h2 className="gt-h">{res.from} → {res.to}</h2>
            <span>{options.length} ways</span>
          </div>

          {res.recommendation && (
            <div className="gt-reco">
              <span className="gt-reco-label">Our pick</span>
              <p>{res.recommendation}</p>
            </div>
          )}

          <div className="gt-sort" role="tablist" aria-label="Sort options">
            {[['best', 'Best'], ['cheap', 'Cheapest'], ['fast', 'Fastest']].map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={sortBy === k} className={sortBy === k ? 'on' : ''} onClick={() => setSortBy(k)}>{label}</button>
            ))}
          </div>

          <ul className="gt-list">
            {sorted.map((sc) => {
              const o = sc.o;
              const i = options.indexOf(o);
              const tags = tagsFor(sc);
              const links = (res.links || []).filter((l) => l.mode === o.mode);
              const isOpen = open === i;
              const { price, unit, extra } = splitPrice(o.costRange);
              const time = shortTime(o.duration);
              return (
                <li key={i} className={`gt-item ${isOpen ? 'open' : ''}`}>
                  <button type="button" className="gt-item-row" onClick={() => setOpen(isOpen ? null : i)} aria-expanded={isOpen}>
                    <span className="gt-badge"><ModeIcon mode={o.mode} size={22} /></span>
                    <span className="gt-item-main">
                      <span className="gt-item-name">
                        {MODE_LABEL[o.mode] || o.mode}
                        {tags.best && <span className="gt-best">Best</span>}
                        {tags.cheap && <span className="gt-tag">Cheapest</span>}
                        {tags.fast && <span className="gt-tag">Fastest</span>}
                      </span>
                      <span className="gt-item-sub">{time}</span>
                    </span>
                    <span className="gt-item-price">
                      <strong>{price}</strong>
                      <span>{unit}</span>
                    </span>
                    <svg className="gt-chev" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  </button>
                  {isOpen && (
                    <div className="gt-item-more">
                      {(time !== o.duration || extra) && (
                        <dl className="gt-facts">
                          {time !== o.duration && <div><dt>Time</dt><dd>{o.duration}</dd></div>}
                          {extra && <div><dt>Price</dt><dd>{price} {extra}</dd></div>}
                        </dl>
                      )}
                      {o.summary && <p>{o.summary}</p>}
                      {o.tips && <p className="gt-tip">{o.tips}</p>}
                      <div className="gt-item-actions">
                        {links.map((l) => (
                          <a key={l.label} className="gt-link" href={l.url} target="_blank" rel="noreferrer">
                            {l.label}
                            <svg width="10" height="10" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
                          </a>
                        ))}
                        <button className="gt-booked-btn" onClick={() => onAdd({ from: res.from, to: res.to, mode: o.mode })}>I booked this</button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="gt-foot">Times and prices are rough estimates. Check live fares before booking.</p>
        </section>
      )}
    </div>
  );
}
