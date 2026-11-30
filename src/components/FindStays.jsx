import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { toDateInput, fmtDay } from '../utils';
import LocationSearch from './LocationSearch';
import { ui, fmtDM } from './ui';

// The map library is loaded only when a map is shown
const PlacesMap = lazy(() => import('./PlacesMap'));

export const KIND_META = {
  hotel: { label: 'Hotels', icon: '' },
  resort: { label: 'Resorts', icon: '' },
  hostel: { label: 'Hostels', icon: '' },
  villa: { label: 'Villas', icon: '' },
  apartment: { label: 'Apartments', icon: '' },
  guesthouse: { label: 'Homestays', icon: '' },
};

export const price = (n, currency = 'INR') =>
  n == null ? '' : new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(n);

const SORTS = [
  ['recommended', 'Recommended'],
  ['price_asc', 'Price: low → high'],
  ['price_desc', 'Price: high → low'],
  ['rating', 'Guest rating'],
  ['reviews', 'Most reviewed'],
  ['stars', 'Star rating'],
  ['distance', 'Closest first'],
];

const RADII = [
  ['', 'Auto'],
  ['1', '1 km'],
  ['2', '2 km'],
  ['5', '5 km'],
  ['10', '10 km'],
];
const LODGING = ['lodging', 'hotel', 'resort_hotel', 'hostel', 'motel', 'guest_house', 'bed_and_breakfast'];

const todayStr = () => new Date().toISOString().slice(0, 10);
const kmText = (km) => (km < 1 ? `${Math.round(km * 1000)}m` : `${km} km`);

// Line icons for the search form (24x24, stroked)
const ICON = {
  pin: <path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z M12 7.8a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4z" />,
  cal: <path d="M5.5 5.5h13a1.5 1.5 0 0 1 1.5 1.5v11.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5V7a1.5 1.5 0 0 1 1.5-1.5zM4 10h16M8 3.5v4M16 3.5v4" />,
  people: <path d="M9 11a3.2 3.2 0 1 0 0-6.4A3.2 3.2 0 0 0 9 11zm-6 8.5c.6-3 3-4.8 6-4.8s5.4 1.8 6 4.8M16 4.8a3 3 0 0 1 0 5.9M17.5 14.9c2 .5 3.3 2.1 3.5 4.6" />,
  bed: <path d="M3 18.5V6.5M3 15h18v3.5M21 15v-3a3 3 0 0 0-3-3h-6.5V15M7.3 12.6a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6z" />,
  chevron: <path d="M6 9l6 6 6-6" />,
  search: <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16.2 16.2 21 21" />,
  map: <path d="M9 4.5 3.5 6.5v13L9 17.5l6 2 5.5-2v-13L15 6.5l-6-2zM9 4.5v13M15 6.5v13" />,
};
const Ico = ({ name, size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    {ICON[name]}
  </svg>
);

// Guests / Rooms box: icon, small label, "2 Guests", round - / + buttons
function Stepper({ label, icon, unit, value, min, max, onChange }) {
  return (
    <div className="sf-box sf-stepper">
      <span className="sf-ico"><Ico name={icon} /></span>
      <span className="sf-text">
        <span className="sf-cap">{label}</span>
        <span className="sf-val" aria-live="polite">{value} {value === 1 ? unit : unit + 's'}</span>
      </span>
      <span className="sf-step">
        <button type="button" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} aria-label={'Fewer ' + label.toLowerCase()}>
          <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg>
        </button>
        <span className="sf-step-div" aria-hidden="true" />
        <button type="button" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label={'More ' + label.toLowerCase()}>
          <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg>
        </button>
      </span>
    </div>
  );
}

// Check-in / check-out box: calendar icon, small label, "Add date" or "5 Jan 2027" (date input on top, invisible)
function DatePill({ label, value, min, onChange }) {
  return (
    <label className="sf-box sf-date">
      <span className="sf-ico"><Ico name="cal" /></span>
      <span className="sf-text">
        <span className="sf-cap">{label}</span>
        <span className={'sf-val ' + (value ? '' : 'placeholder')}>{value ? fmtDM(value) + ' ' + value.slice(0, 4) : 'Add date'}</span>
      </span>
      <input type="date" min={min} value={value} onChange={onChange} onClick={(e) => e.currentTarget.showPicker?.()} aria-label={label} />
    </label>
  );
}

// Pool-and-beach illustration with a frosted card: "Find stays" / "No results found yet"
function StaysEmpty({ title, children }) {
  return (
    <div className="stays-empty" style={{ backgroundImage: 'url("/scenes/stays-empty.webp")' }}>
      <div className="stays-empty-card">
        <h3 className="stays-empty-title">{title}</h3>
        {children}
      </div>
    </div>
  );
}

// Two-handle price slider. Bounds come from the current results; a handle at its end = no limit that side.
function PriceSlider({ lo, hi: rawHi, min, max, onChange, fmt }) {
  const step = Math.max(100, Math.round((rawHi - lo) / 100 / 100) * 100);
  // End the track on a whole step so the handle can reach it (= "no maximum")
  const hi = lo + Math.ceil((rawHi - lo) / step) * step;
  const vMin = min === '' || min == null ? lo : Math.max(lo, Math.min(Number(min), hi));
  const vMax = max === '' || max == null ? hi : Math.min(hi, Math.max(Number(max), lo));
  const pct = (v) => (hi > lo ? ((v - lo) / (hi - lo)) * 100 : 0);
  const set = (a, b) => onChange(a <= lo ? '' : a, b >= hi ? '' : b);
  return (
    <div className="ps">
      <div className="ps-head">
        <span>Price per night</span>
        <b>{fmt(vMin)} – {fmt(vMax)}{vMax >= hi ? '+' : ''}</b>
      </div>
      <div className="ps-track">
        <span className="ps-fill" style={{ left: pct(vMin) + '%', right: 100 - pct(vMax) + '%' }} />
        <input type="range" min={lo} max={hi} step={step} value={vMin} aria-label="Minimum price per night"
          onChange={(e) => set(Math.min(Number(e.target.value), vMax - step), vMax)} />
        <input type="range" min={lo} max={hi} step={step} value={vMax} aria-label="Maximum price per night"
          onChange={(e) => set(vMin, Math.max(Number(e.target.value), vMin + step))} />
      </div>
      <div className="ps-ends"><span>{fmt(lo)}</span><span>{fmt(hi)}+</span></div>
    </div>
  );
}

// Hearted stays, remembered on this device per trip
function useShortlist(tripId) {
  const key = 'tm_shortlist_' + tripId;
  const [ids, setIds] = useState(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(key) || '[]'));
    } catch {
      return new Set();
    }
  });
  const toggle = (id) =>
    setIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      localStorage.setItem(key, JSON.stringify([...next]));
      return next;
    });
  return [ids, toggle];
}

function Stars({ n }) {
  const full = Math.round(n || 0);
  return (
    <span className="stars-row" aria-label={n ? `${n} star` : 'No star rating'}>
      {[1, 2, 3, 4, 5].map((i) => <img key={i} src={ui('star.png')} alt="" width="10" height="10" className={i <= full ? '' : 'off'} />)}
    </span>
  );
}

// Start from the trip's destination (or latest stay); fall back to the Goa preset
function defaultWhere(trip) {
  const text = trip?.destination?.trim() || trip?.stays?.[trip.stays.length - 1]?.city || '';
  return text ? { area: '', loc: { name: text } } : { area: 'goa-all', loc: null };
}

export default function FindStays({ trip }) {
  const nav = useNavigate();
  const [liked, toggleLike] = useShortlist(trip?._id || 'none');
  // Last search for this trip (kept while the tab is open), so "back" from a hotel page restores it
  const cacheKey = 'tm_stays_' + (trip?._id || 'none');
  const saved = useRef(null);
  if (saved.current === null) {
    try {
      saved.current = JSON.parse(sessionStorage.getItem(cacheKey) || 'false') || false;
    } catch {
      saved.current = false;
    }
  }
  const sv = saved.current || {};
  const lastKey = useRef(sv.key || null);
  const future = (d) => (d && toDateInput(d) >= todayStr() ? toDateInput(d) : '');
  const [meta, setMeta] = useState(null);
  const [q, setQ] = useState(() => sv.q || {
    ...defaultWhere(trip),
    radius: '',
    checkin: future(trip?.startDate),
    checkout: future(trip?.endDate),
    adults: Math.max(1, trip?.travellers || 2),
    rooms: Math.max(1, Math.ceil((trip?.travellers || 2) / 2)),
  });
  const [filters, setFilters] = useState(() => (sv.filters && { ...sv.filters, minStars: 0, minRating: 0 }) || { kinds: [], minStars: 0, minRating: 0, minPerNight: '', maxPerNight: '', q: '', onlyAvailable: true });
  const [sort, setSort] = useState(sv.sort || 'recommended');
  const [page, setPage] = useState(sv.page || 1);
  const [data, setData] = useState(sv.data || null);
  const [hotels, setHotels] = useState(sv.hotels || []);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [hover, setHover] = useState(null); // hotel id highlighted on card + map
  const [mobileMap, setMobileMap] = useState(false); // phones: map or list
  const [showFilters, setShowFilters] = useState(false);
  const reqId = useRef(0);

  useEffect(() => {
    api('/stays/areas').then(setMeta).catch((e) => setErr(e.message));
  }, []);
  useEffect(() => {
    try {
      sessionStorage.setItem(cacheKey, JSON.stringify({ q, filters, sort, page, data, hotels, key: lastKey.current, scroll: saved.current?.scroll || 0 }));
    } catch {
      /* storage full: just don't cache */
    }
  }, [q, filters, sort, page, data, hotels, cacheKey]);
  useEffect(() => {
    if (sv.scroll) requestAnimationFrame(() => window.scrollTo(0, sv.scroll));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Open a hotel on its own page (remember where we were in the list)
  const openHotel = (hid) => {
    try {
      const cur = JSON.parse(sessionStorage.getItem(cacheKey) || '{}');
      sessionStorage.setItem(cacheKey, JSON.stringify({ ...cur, scroll: window.scrollY }));
    } catch {
      /* ignore */
    }
    const p = new URLSearchParams({ adults: String(q.adults), rooms: String(q.rooms), region: data?.region || '' });
    if (q.checkin && q.checkout) {
      p.set('checkin', q.checkin);
      p.set('checkout', q.checkout);
    }
    nav('/trips/' + trip._id + '/stay/' + encodeURIComponent(hid) + '?' + p);
  };

  const run = async (pg = 1, qq = q, sortBy = sort) => {
    if (!qq.area && !qq.loc?.name?.trim()) return setErr('Search for a place or pick an area');
    if ((qq.checkin && !qq.checkout) || (!qq.checkin && qq.checkout)) return setErr('Set both check-in and check-out (or neither)');
    lastKey.current = JSON.stringify([filters, sortBy]);
    const id = ++reqId.current;
    setLoading(true);
    setErr('');
    try {
      const d = await api('/stays/search', {
        method: 'POST',
        body: {
          area: qq.mapCenter ? undefined : qq.area || undefined,
          mapCenter: qq.mapCenter ? { lat: qq.mapCenter.lat, lng: qq.mapCenter.lng } : undefined,
          placeId: qq.area || qq.mapCenter ? undefined : qq.loc?.placeId,
          query: qq.area || qq.mapCenter || qq.loc?.placeId ? undefined : qq.loc?.name?.trim(),
          radiusKm: qq.mapCenter ? qq.mapCenter.radiusKm : qq.area || !qq.radius ? undefined : Number(qq.radius),
          checkin: qq.checkin || undefined,
          checkout: qq.checkout || undefined,
          adults: Number(qq.adults),
          rooms: Number(qq.rooms),
          filters: { ...filters, minPerNight: filters.minPerNight ? Number(filters.minPerNight) : null, maxPerNight: filters.maxPerNight ? Number(filters.maxPerNight) : null },
          sort: sortBy,
          page: pg,
          pageSize: 24,
        },
      });
      if (id !== reqId.current) return;
      setData(d);
      setHotels((prev) => (pg === 1 ? d.hotels : [...prev, ...d.hotels]));
      setPage(pg);
    } catch (e) {
      if (id === reqId.current) setErr(e.message);
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  };

  // Re-run when filters/sort change after a first search (debounced for the text box)
  useEffect(() => {
    if (!data) return;
    if (JSON.stringify([filters, sort]) === lastKey.current) return; // nothing changed since that search
    const t = setTimeout(() => run(1), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters, sort]);

  const toggleKind = (k) =>
    setFilters((f) => ({ ...f, kinds: f.kinds.includes(k) ? f.kinds.filter((x) => x !== k) : [...f.kinds, k] }));

  if (meta && !meta.enabled) {
    return (
      <div className="empty card">
        
        <h3>Hotel search needs an API key</h3>
        <p className="muted">
          Add <code>LITEAPI_KEY</code> to <code>server/.env</code>. A free sandbox key is on the LiteAPI dashboard. Then restart the API.
        </p>
      </div>
    );
  }

  const set = (k) => (e) => setQ({ ...q, [k]: e.target.value });
  const hasPrices = Boolean(data && (data.priced || data.samplePrices));

  // "Search this area" on the map
  const searchMapArea = (c) => {
    const next = { ...q, area: '', loc: { name: 'Map area' }, mapCenter: c };
    setQ(next);
    run(1, next);
  };
  const pinText = (h) => (h.price ? price(h.price.perNight, h.price.currency) : h.rating ? `★ ${h.rating.toFixed(1)}` : '');

  // Picking a suggestion or preset searches straight away
  const pickPlace = (loc) => {
    const next = { ...q, area: '', loc, mapCenter: null };
    setQ(next);
    if (loc?.placeId) {
      const isHotel = loc.types?.some((t) => LODGING.includes(t));
      const nextSort = isHotel ? 'distance' : sort === 'distance' ? 'recommended' : sort;
      if (nextSort !== sort) setSort(nextSort);
      run(1, next, nextSort);
    }
  };
  const pickArea = (key) => {
    const a = meta?.areas.find((x) => x.key === key);
    const next = { ...q, area: key, loc: a ? { name: `${a.label}, ${a.region}` } : null, mapCenter: null };
    setQ(next);
    run(1, next);
  };

  return (
    <div className="findstays">
      <form
        className="stays-form"
        onSubmit={(e) => {
          e.preventDefault();
          run(1);
        }}
      >
        <div className="sf-box sf-where">
          <span className="sf-ico"><Ico name="pin" /></span>
          <span className="sf-text">
            <span className="sf-cap">Destination</span>
            <LocationSearch value={q.loc} onChange={pickPlace} onSubmit={() => run(1)} />
          </span>
          <span className="sf-chev"><Ico name="chevron" size={18} /></span>
        </div>
        <div className="sf-pair">
          <DatePill label="Check in" min={todayStr()} value={q.checkin} onChange={set('checkin')} />
          <DatePill label="Check out" min={q.checkin || todayStr()} value={q.checkout} onChange={set('checkout')} />
        </div>
        <div className="sf-pair">
          <Stepper label="Guests" icon="people" unit="Guest" value={Number(q.adults)} min={1} max={16} onChange={(v) => setQ({ ...q, adults: v })} />
          <Stepper label="Rooms" icon="bed" unit="Room" value={Number(q.rooms)} min={1} max={8} onChange={(v) => setQ({ ...q, rooms: v })} />
        </div>
        <button className="sf-search" disabled={loading}>
          <Ico name="search" size={18} />
          {loading && page === 1 ? 'Searching…' : 'Search stays'}
        </button>
      </form>

      {!q.checkin && !data && <div className="hint small">Add dates for exact prices and to only show places with rooms free.</div>}
      {err && <div className="error">{err}</div>}

      {data && (
        <>
          {/* prices exist either for the chosen dates or as sample "from" prices */}
          <div className="sort-line">
            <label className="sr-pill sr-sort">
              <span>Sort: {SORTS.find(([v]) => v === sort)?.[1]}</span>
              <Ico name="chevron" size={16} />
              <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort by">
                {SORTS.map(([v, l]) => (
                  <option key={v} value={v} disabled={(!hasPrices && v.startsWith('price')) || (v === 'distance' && !data.center)}>{l}</option>
                ))}
              </select>
            </label>
            <div className="sort-tools">
              <button type="button" className="sr-pill map-toggle" onClick={() => setMobileMap((v) => !v)}>
                <Ico name="map" size={16} />
                {mobileMap ? 'List' : 'Map'}
              </button>
              <button
                type="button"
                className={`filter-btn ${showFilters ? 'on' : ''}`}
                onClick={() => setShowFilters((v) => !v)}
                aria-label="Filters"
                aria-expanded={showFilters}
              >
                <img src={ui('filter.png')} alt="" width="17" height="17" />
                {filters.kinds.length + (filters.minStars ? 1 : 0) + (filters.minRating ? 1 : 0) + (filters.maxPerNight || filters.minPerNight ? 1 : 0) + (q.radius ? 1 : 0) > 0 && <i className="dot" />}
              </button>
            </div>
          </div>


          <div className={`filters card ${showFilters ? 'open' : ''}`}>
            {hasPrices && data.facets.priceRange && data.facets.priceRange.max > data.facets.priceRange.min ? (
              <PriceSlider
                lo={Math.floor(data.facets.priceRange.min / 100) * 100}
                hi={Math.ceil(data.facets.priceRange.max / 100) * 100}
                min={filters.minPerNight}
                max={filters.maxPerNight}
                fmt={(v) => price(v)}
                onChange={(mn, mx) => setFilters((fl) => ({ ...fl, minPerNight: mn, maxPerNight: mx }))}
              />
            ) : (
              <div className="ps-off">Add your dates to filter by price.</div>
            )}
            {!q.area && (
              <div className="chip-row">
                <span className="sf-label">Within</span>
                {RADII.map(([v, l]) => (
                  <button
                    key={v || 'auto'}
                    type="button"
                    className={`chip sm ${q.radius === v ? 'on' : ''}`}
                    onClick={() => {
                      const next = { ...q, radius: v };
                      setQ(next);
                      run(1, next);
                    }}
                  >
                    {l}
                  </button>
                ))}
              </div>
            )}
            <div className="chip-row">
              {Object.entries(KIND_META).map(([k, m]) =>
                data.facets.kinds[k] ? (
                  <button key={k} type="button" className={`chip sm ${filters.kinds.includes(k) ? 'on' : ''}`} onClick={() => toggleKind(k)}>
                    {m.icon} {m.label} <span className="count">{data.facets.kinds[k]}</span>
                  </button>
                ) : null
              )}
            </div>
            <div className="filter-grid">
              <label>Search name
                <input value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} placeholder="Taj, Zostel…" />
              </label>
            </div>
            {data.priced && (
              <label className="tickbox">
                <input type="checkbox" checked={filters.onlyAvailable} onChange={(e) => setFilters({ ...filters, onlyAvailable: e.target.checked })} />
                Only show places with rooms available ({data.facets.priced.toLocaleString()})
              </label>
            )}
          </div>

          {hotels.length === 0 && !loading && (
            <StaysEmpty title="No results found yet">
              <div className="stays-empty-links">
                <a href={data.areaLinks.booking} target="_blank" rel="noreferrer">Booking.com ↗</a>
                <a href={data.areaLinks.airbnb} target="_blank" rel="noreferrer">Airbnb ↗</a>
              </div>
            </StaysEmpty>
          )}

          <div className={`split-view ${mobileMap ? 'show-map' : 'show-list'}`}>
          <div className="split-list">
          <div className="hotel-grid">
            {hotels.map((h) => (
              <button
                key={h.id}
                className={`hotel-card ${hover === h.id ? 'hovered' : ''}`}
                id={`hotel-${h.id}`}
                onClick={() => openHotel(h.id)}
                onMouseEnter={() => setHover(h.id)}
                onMouseLeave={() => setHover(null)}
              >
                <div className="hotel-photo" style={h.photo ? { backgroundImage: `url("${h.photo}")` } : undefined}>
                  {!h.photo && <span>{KIND_META[h.kind]?.icon || ''}</span>}
                  <span
                    role="button"
                    tabIndex={0}
                    className={'heart ' + (liked.has(h.id) ? 'on' : '')}
                    aria-label={liked.has(h.id) ? 'Remove from shortlist' : 'Add to shortlist'}
                    aria-pressed={liked.has(h.id)}
                    onClick={(ev) => { ev.stopPropagation(); toggleLike(h.id); }}
                    onKeyDown={(ev) => { if (ev.key === 'Enter') { ev.stopPropagation(); toggleLike(h.id); } }}
                  >
                    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.3s-7.4-4.5-9-9.1C1.8 7.7 4 4.6 7.3 4.6c2 0 3.6 1.1 4.7 2.7 1.1-1.6 2.7-2.7 4.7-2.7 3.3 0 5.5 3.1 4.3 6.6-1.6 4.6-9 9.1-9 9.1z" /></svg>
                  </span>
                </div>
                <div className="hotel-body">
                  <div className="hotel-top">
                    <div className="hotel-name">{h.name}</div>
                  </div>
                  <div className="hotel-dist">
                    <img src={ui('pin.png')} alt="" width="13" height="13" />
                    <span className="ellipsis">{h.distanceKm != null ? `${kmText(h.distanceKm)} from ${data.region}` : h.address || h.city}</span>
                  </div>
                  <div className="hotel-foot">
                    <div>
                      <div className="hotel-reviews">{h.reviewCount ? `${h.reviewCount.toLocaleString()} Reviews` : 'No reviews yet'}</div>
                      {h.rating ? <span className="score-pill">★ {h.rating.toFixed(1)}</span> : h.stars ? <Stars n={h.stars} /> : null}
                    </div>
                    {h.price ? (
                      <div className="hotel-price">
                        {!data.priced && <span>from</span>}
                        <b>{price(h.price.perNight, h.price.currency)}</b>
                        <span>per night</span>
                      </div>
                    ) : (
                      <div className="hotel-price muted">{data.priced ? 'Sold out' : 'No price yet'}</div>
                    )}
                  </div>
                </div>
              </button>
            ))}
            {loading && Array.from({ length: page === 1 && !hotels.length ? 6 : 3 }).map((_, i) => <div key={`s${i}`} className="hotel-card skeleton" />)}
          </div>

          {page < data.pages && (
            <button className="btn soft block" disabled={loading} onClick={() => run(page + 1)}>
              {loading ? 'Loading…' : `Show more (${(data.total - hotels.length).toLocaleString()} left)`}
            </button>
          )}

          <div className="ext-row small muted">
            Not finding it? Compare on{' '}
            <a href={data.areaLinks.booking} target="_blank" rel="noreferrer">Booking.com</a>,{' '}
            <a href={data.areaLinks.airbnb} target="_blank" rel="noreferrer">Airbnb</a>,{' '}
            <a href={data.areaLinks.google} target="_blank" rel="noreferrer">Google Hotels</a>
          </div>
          </div>
          <div className="split-map">
            <Suspense fallback={<div className="places-map map-loading">Loading map…</div>}>
              <PlacesMap
                fitKey={`${data.region}|${data.center?.lat}|${data.center?.lng}|${data.page === 1 ? hotels.length && hotels[0]?.id : ''}|${filters.kinds.join()}|${sort}`}
                center={data.center ? { lat: data.center.lat, lng: data.center.lng, label: data.region === 'this map area' ? '' : data.region } : null}
                radiusKm={data.radiusKm}
                markers={hotels.map((h) => ({ id: h.id, lat: h.lat, lng: h.lng, text: pinText(h) || '•', muted: data.priced && !h.price, title: h.name }))}
                activeId={hover}
                onHover={setHover}
                onSelect={(id) => openHotel(id)}
                onSearchArea={searchMapArea}
              />
            </Suspense>
          </div>
          </div>
        </>
      )}

      {!data && !loading && meta && (
        <StaysEmpty title="Find stays?" />
      )}
      {loading && !data && (
        <div className="hotel-grid">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="hotel-card skeleton" />)}</div>
      )}

    </div>
  );
}
