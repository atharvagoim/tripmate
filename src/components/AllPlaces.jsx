import { useEffect, useMemo, useState } from 'react';
import { CATEGORIES, catIcon } from '../utils';

const catLabel = (id) => CATEGORIES.find((c) => c.id === id)?.label || 'Other';
const PRICE_ORDER = { Free: 0, '₹': 1, '₹₹': 2, '₹₹₹': 3, '₹₹₹₹': 4 };
const PAGE = 40;

export const fmtKm = (km) => (km == null ? '' : km < 1 ? `${Math.round(km * 1000)} m` : `${km} km`);

// Every real place found around the search point, with distance, rating, price and hours
export default function AllPlaces({ places, fromLabel, savedNames, onSave, source, activeId, onHover, onVisible }) {
  const [cat, setCat] = useState('all');
  const [sort, setSort] = useState('near');
  const [maxKm, setMaxKm] = useState(0);
  const [q, setQ] = useState('');
  const [openOnly, setOpenOnly] = useState(false);
  const [minRating, setMinRating] = useState(0);
  const [shown, setShown] = useState(PAGE);
  const [saving, setSaving] = useState('');

  const hasRatings = places.some((p) => p.rating);
  const hasPrices = places.some((p) => p.priceLevel);
  const hasOpen = places.some((p) => p.openNow != null);
  const cats = [...new Set(places.map((p) => p.category))];

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out = places.filter(
      (p) =>
        (cat === 'all' || p.category === cat) &&
        (!maxKm || p.distanceKm <= maxKm) &&
        (!openOnly || p.openNow) &&
        (!minRating || (p.rating || 0) >= minRating) &&
        (!needle || [p.name, p.area, p.address, p.cuisine, p.kind, catLabel(p.category)].join(' ').toLowerCase().includes(needle))
    );
    const by = {
      near: (a, b) => a.distanceKm - b.distanceKm,
      rating: (a, b) => (b.rating || 0) - (a.rating || 0) || (b.ratingCount || 0) - (a.ratingCount || 0),
      reviews: (a, b) => (b.ratingCount || 0) - (a.ratingCount || 0),
      cheap: (a, b) => (PRICE_ORDER[a.priceLevel] ?? 9) - (PRICE_ORDER[b.priceLevel] ?? 9) || a.distanceKm - b.distanceKm,
      name: (a, b) => a.name.localeCompare(b.name),
    };
    return out.sort(by[sort] || by.near);
  }, [places, cat, sort, maxKm, q, openOnly, minRating]);

  // Tell the map which places are on screen (filtered, up to what's shown)
  const visible = useMemo(() => list.slice(0, shown), [list, shown]);
  useEffect(() => onVisible?.(visible), [visible, onVisible]);

  const save = async (p) => {
    setSaving(p.id);
    try {
      await onSave(p);
    } finally {
      setSaving('');
    }
  };

  return (
    <div className="all-places">
      <div className="refine-bar">
        <input type="search" className="within-input" value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE); }} placeholder="Search all places…" aria-label="Search all places" />
        <label className="refine-item">Sort
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="near">Nearest first</option>
            <option value="rating" disabled={!hasRatings}>Top rated</option>
            <option value="reviews" disabled={!hasRatings}>Most reviewed</option>
            <option value="cheap" disabled={!hasPrices}>Cheapest</option>
            <option value="name">A–Z</option>
          </select>
        </label>
        <div className="refine-item">
          <span>Within</span>
          <div className="chip-row">
            {[0, 0.5, 1, 2, 5].map((k) => (
              <button key={k} type="button" className={`chip sm ${maxKm === k ? 'on' : ''}`} onClick={() => { setMaxKm(k); setShown(PAGE); }}>
                {k ? fmtKm(k) : 'Any'}
              </button>
            ))}
          </div>
        </div>
        {hasRatings && (
          <label className="refine-item">Rating
            <select value={minRating} onChange={(e) => setMinRating(Number(e.target.value))}>
              <option value={0}>Any</option>
              <option value={3.5}>3.5+</option>
              <option value={4}>4.0+</option>
              <option value={4.5}>4.5+</option>
            </select>
          </label>
        )}
        {hasOpen && (
          <label className="toggle tiny">
            <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} /> Open now
          </label>
        )}
      </div>

      <div className="filter-row all-cats">
        <button className={`chip sm ${cat === 'all' ? 'on' : ''}`} onClick={() => { setCat('all'); setShown(PAGE); }}>All {places.length}</button>
        {cats.map((c) => (
          <button key={c} className={`chip sm ${cat === c ? 'on' : ''}`} onClick={() => { setCat(c); setShown(PAGE); }}>
            {catIcon(c)} {catLabel(c)} <span className="count">{places.filter((p) => p.category === c).length}</span>
          </button>
        ))}
      </div>

      {!hasRatings && (
        <p className="muted tiny">
          Ratings and prices aren't in OpenStreetMap data. Add a Google Places API key on the server to show them here.
        </p>
      )}

      {list.length === 0 ? (
        <div className="empty card"><p className="muted">No places match these filters.</p></div>
      ) : (
        <ul className="place-list">
          {list.slice(0, shown).map((p) => {
            const isSaved = savedNames.has(p.name.toLowerCase());
            return (
              <li
                key={p.id}
                id={`place-${p.id}`}
                className={`card place-row ${activeId === p.id ? 'hovered' : ''}`}
                onMouseEnter={() => onHover?.(p.id)}
                onMouseLeave={() => onHover?.(null)}
              >
                <span className="place-icon" aria-hidden="true">{catIcon(p.category)}</span>
                <div className="place-main">
                  <div className="place-name">{p.name}</div>
                  <div className="place-meta small">
                    {p.rating ? (
                      <span className="place-rating">★ {p.rating.toFixed(1)}{p.ratingCount ? <span className="muted"> ({p.ratingCount.toLocaleString()})</span> : null}</span>
                    ) : null}
                    {p.priceLevel && <span className="place-price">{p.priceLevel}{p.priceRange ? ` · ${p.priceRange}` : ''}</span>}
                    <span className="muted">{[catLabel(p.category), p.cuisine, p.area].filter(Boolean).join(' · ')}</span>
                  </div>
                  <div className="place-meta tiny">
                    {p.openNow != null && <span className={p.openNow ? 'open' : 'closed'}>{p.openNow ? 'Open now' : 'Closed now'}</span>}
                    {p.temporarilyClosed && <span className="warn">Temporarily closed</span>}
                    {p.hours && <span className="muted" title={p.hours}>{p.hours.length > 40 ? `${p.hours.slice(0, 40)}…` : p.hours}</span>}
                  </div>
                </div>
                <div className="place-side">
                  <div className="place-dist">{fmtKm(p.distanceKm)}</div>
                  <div className="muted tiny">{fromLabel === 'you' ? 'away' : `from ${fromLabel}`}</div>
                  <div className="place-actions">
                    {p.website && /^https?:\/\//.test(p.website) && (
                      <a className="icon-btn" href={p.website} target="_blank" rel="noreferrer" title="Website" aria-label={`${p.name} website`}>Website</a>
                    )}
                    <a className="icon-btn" href={p.mapsUrl} target="_blank" rel="noreferrer" title="Open in Maps" aria-label={`${p.name} on map`}>Map</a>
                    <button className="icon-btn" disabled={isSaved || saving === p.id} onClick={() => save(p)} title={isSaved ? 'Saved' : 'Save'} aria-label={isSaved ? 'Saved' : `Save ${p.name}`}>
                      {isSaved ? '★' : '☆'}
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {shown < list.length && (
        <button className="btn soft block" onClick={() => setShown((s) => s + PAGE)}>
          Show more ({list.length - shown} left)
        </button>
      )}
      <p className="muted tiny center">Places from {source === 'google' ? 'Google Maps' : 'OpenStreetMap'}.</p>
    </div>
  );
}
