import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { CATEGORIES, catIcon } from '../utils';
import AllPlaces from './AllPlaces';
import { ui, CategoryIcon } from './ui';

const PlacesMap = lazy(() => import('./PlacesMap'));
const pickId = (s) => `pick:${s.name}|${s.lat}|${s.lng}`;

const catLabel = (id) => CATEGORIES.find((c) => c.id === id)?.label || 'Other';

// Single-choice chip groups for the advanced options ('' = no preference)
const OPTIONS = {
  distance: { label: 'How far', choices: [['', '~4 km'], ['walk', 'Walkable · 1.5 km'], ['near', '4 km'], ['mid', '12 km'], ['any', '20 km']] },
  price: { label: 'Budget', choices: [['', 'Any'], ['cheap', '₹ Cheap'], ['mid', '₹₹ Mid'], ['splurge', '₹₹₹ Splurge']] },
  timeOfDay: { label: 'When', choices: [['', 'Any time'], ['morning', 'Morning'], ['afternoon', 'Afternoon'], ['evening', 'Evening'], ['late', 'Late night']] },
  style: { label: 'Style', choices: [['', 'Any'], ['popular', 'Popular'], ['hidden', 'Hidden gems'], ['mix', 'Mix']] },
  count: { label: 'How many', choices: [['6', '6'], ['9', '9'], ['12', '12'], ['15', '15']] },
};

// Figma order first: Cafes, Food, Bars, Parties, then the rest
const FIRST = ['cafe', 'restaurant', 'bar', 'party'];
const SHOWN = CATEGORIES.filter((c) => !c.hidden); // Beaches, Events and Sights aren't offered any more
const CHIP_ORDER = [...FIRST.map((id) => SHOWN.find((c) => c.id === id)).filter(Boolean), ...SHOWN.filter((c) => !FIRST.includes(c.id))];
const WITHIN = [0, 1, 2, 3, 5, 10]; // "With in" cycles through these (0 = whole search area)
const kmText = (km) => (km < 1 ? `${Math.round(km * 1000)}m` : `${km} km`);

export default function Explore({ trip, initialStay, initialCat, onSave, onAddStay }) {
  // Where to look when the search doesn't name a place: the chosen stay, else the first stay, else the destination
  const [stayPick, setStayPick] = useState(initialStay || trip.stays[0]?._id || '');
  // Where results are measured from: 'search' = place in the text, 'me' = device location, 'stay' = a stay
  const [anchor, setAnchor] = useState(initialStay ? 'stay' : 'search');
  const nearStay = anchor === 'stay';
  const [me, setMe] = useState(null); // { lat, lng, at }
  const [locating, setLocating] = useState(false);
  const [locErr, setLocErr] = useState('');
  // Refine results
  const [sortBy, setSortBy] = useState('near'); // near | best | rating
  const [maxKm, setMaxKm] = useState(0); // 0 = any
  const defaultStay = trip.stays.find((s) => s._id === stayPick) || trip.stays[0];
  const fallbackLabel = defaultStay ? `${defaultStay.name}, ${defaultStay.city}` : trip.destination;
  const [query, setQuery] = useState('');
  const [cats, setCats] = useState(SHOWN.some((c) => c.id === initialCat) ? [initialCat] : []); // none = any kind
  const [opts, setOpts] = useState({ distance: '', price: '', timeOfDay: '', style: '', count: '9' });
  const [showPanel, setShowPanel] = useState(false); // filter icon: search-around, sort, view, more options
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [result, setResult] = useState(null);
  const [filter, setFilter] = useState('all');
  const [hideSaved, setHideSaved] = useState(false);
  const [within, setWithin] = useState(''); // search inside the results
  const [view, setView] = useState('picks'); // picks | all
  const [hover, setHover] = useState(null); // place highlighted on list + map
  const [visibleAll, setVisibleAll] = useState([]); // All places currently listed (after filters)
  const [mobileMap, setMobileMap] = useState(false);
  const onVisible = useCallback((l) => setVisibleAll(l), []);
  const [savingName, setSavingName] = useState('');
  const lastBody = useRef(null);

  const savedNames = new Set(trip.saved.map((s) => s.name.toLowerCase()));
  const toggle = (id) => setCats((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const advancedCount = ['distance', 'price', 'timeOfDay', 'style'].filter((k) => opts[k]).length;

  // Ask the browser for the device location (cached for 5 minutes)
  const getLocation = () =>
    new Promise((resolve, reject) => {
      if (me && Date.now() - me.at < 5 * 60 * 1000) return resolve(me);
      if (!navigator.geolocation) return reject(new Error('This browser cannot share your location'));
      setLocating(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const loc = { lat: pos.coords.latitude, lng: pos.coords.longitude, at: Date.now() };
          setMe(loc);
          setLocating(false);
          setLocErr('');
          resolve(loc);
        },
        (e) => {
          setLocating(false);
          const msg =
            e.code === 1
              ? 'Location is blocked. Allow location for this site in your browser, then try again.'
              : 'Could not get your location. Check that location is on and try again.';
          setLocErr(msg);
          reject(new Error(msg));
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
      );
    });

  const pickAnchor = (a) => {
    setAnchor(a);
    setLocErr('');
    if (a === 'me') getLocation().catch(() => {});
  };

  const run = async (append = false, mapArea = null) => {
    let loc = null;
    if (!append && anchor === 'me' && !mapArea) {
      try {
        loc = await getLocation();
      } catch (e) {
        return setErr(e.message);
      }
    }
    if (!append && !mapArea && anchor === 'search' && !fallbackLabel && !query.trim()) {
      return setErr('Type what you want and where, e.g. "cafes in Assagao"');
    }
    const body = append
      ? { ...lastBody.current, exclude: result.suggestions.map((s) => s.name) }
      : {
          query: query.trim() || undefined,
          categories: cats,
          stayId: defaultStay?._id,
          nearStay: nearStay && Boolean(defaultStay),
          near: loc ? { lat: loc.lat, lng: loc.lng } : undefined,
          mapCenter: mapArea || undefined,
          ...opts,
          count: Number(opts.count),
        };
    setLoading(true);
    setErr('');
    try {
      const d = await api(`/ai/trips/${trip._id}/suggest`, { method: 'POST', body });
      if (append && result) {
        const seen = new Set(result.suggestions.map((s) => s.name.toLowerCase()));
        const fresh = d.suggestions.filter((s) => !seen.has(s.name.toLowerCase()));
        if (!fresh.length) setErr('No new places found for this search. Try changing the description or options.');
        // keep the whole list nearest first
        d.suggestions = [...result.suggestions, ...fresh]
          .map((s, i) => ({ s, i }))
          .sort((a, b) => (a.s.distanceKm ?? Infinity) - (b.s.distanceKm ?? Infinity) || a.i - b.i)
          .map((x) => x.s);
      } else {
        lastBody.current = body;
        setFilter('all');
        setWithin('');
        setMaxKm(0);
        setSortBy('near');
        setView(d.suggestions.length ? 'picks' : 'all');
      }
      d.query = body.query;
      setResult(d);
    } catch (e) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialCat) run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = async (s) => {
    setSavingName(s.name);
    try {
      await onSave({
        stayId: result.stayId,
        category: s.category,
        name: s.name,
        description: s.description,
        area: s.area,
        bestTime: s.bestTime,
        priceLevel: s.priceLevel,
        date: s.date,
        mapsUrl: s.mapsUrl,
        rating: s.rating,
        address: s.address,
      });
    } catch (e) {
      setErr(e.message);
    } finally {
      setSavingName('');
    }
  };


  const all = result?.suggestions || [];
  const hasDistances = all.some((s) => s.distanceKm != null);
  const hasRatings = all.some((s) => s.rating);
  const sorters = {
    near: (a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity) || (a.rank ?? 0) - (b.rank ?? 0),
    best: (a, b) => (a.rank ?? 0) - (b.rank ?? 0),
    rating: (a, b) => (b.rating || 0) - (a.rating || 0) || (b.ratingCount || 0) - (a.ratingCount || 0),
  };
  const fromLabel = result?.nearMe ? 'you' : result?.center?.name?.split(',')[0] || 'search point';
  const list = all.filter(
    (s) =>
      (filter === 'all' || s.category === filter) &&
      (!maxKm || (s.distanceKm != null && s.distanceKm <= maxKm)) &&
      (!hideSaved || !savedNames.has(s.name.toLowerCase())) &&
      (!within.trim() ||
        [s.name, s.area, s.description, s.category, catLabel(s.category), s.priceLevel, s.bestTime, ...(s.tags || [])]
          .join(' ')
          .toLowerCase()
          .includes(within.trim().toLowerCase()))
  );
  list.sort(sorters[sortBy] || sorters.near);
  const present = [...new Set(all.map((s) => s.category))];
  const noDistance = maxKm ? all.filter((s) => s.distanceKm == null).length : 0;

  return (
    <div className="explore">
      <form
        className="explore-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!loading) run();
        }}
      >
        <div className="ex-search">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search places, e.g. cafes in south goa"
            aria-label="Search places: what and where"
            maxLength={300}
          />
          <button className="ex-go" disabled={loading} aria-label={query.trim() ? 'Search' : 'Suggest places'}>
            {loading && !result ? (
              <span className="ex-go-spin" />
            ) : (
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M7 12V2M2.5 6.5 7 2l4.5 4.5" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
            )}
          </button>
        </div>

        <div className="ex-row">
          {trip.stays.length > 0 && (
            <label className="ex-switch">
              <input type="checkbox" role="switch" checked={nearStay} onChange={(e) => pickAnchor(e.target.checked ? 'stay' : 'search')} />
              <span>near my stay</span>
            </label>
          )}
          <div className="ex-chips">
            {CHIP_ORDER.map((c) => (
              <button key={c.id} type="button" className={`ex-chip ${cats.includes(c.id) ? 'on' : ''}`} onClick={() => toggle(c.id)} aria-pressed={cats.includes(c.id)}>
                {c.label} <CategoryIcon id={c.id} emoji={c.icon} />
              </button>
            ))}
          </div>
        </div>

        {(anchor === 'me' || (nearStay && trip.stays.length > 1)) && (
          <p className={`ex-note ${locErr && anchor === 'me' ? 'warn' : ''}`}>
            {anchor === 'me'
              ? locating ? 'Getting your location…' : locErr || (me ? 'Searching near your current location.' : 'Allow location access when your browser asks.')
              : <>Near <strong>{defaultStay?.name}</strong> · change the stay in filters</>}
          </p>
        )}
        {loading && !result && <p className="ex-note">Finding every real place nearby… the first search in a new area can take up to 30 seconds.</p>}
        {err && <div className="error">{err}</div>}
      </form>

      <div className="within-line">
        <button
          type="button"
          className="within-btn"
          onClick={() => setMaxKm((k) => WITHIN[(WITHIN.indexOf(k) + 1) % WITHIN.length])}
          title="Change distance"
        >
          With in : {maxKm ? `${maxKm}km` : result?.radiusKm ? `${result.radiusKm}km` : opts.distance === 'walk' ? '1.5km' : '4km'}
        </button>
        <div className="sort-tools">
          {result && (
            <button type="button" className="text-btn map-toggle" onClick={() => setMobileMap((v) => !v)}>
              {mobileMap ? 'List' : 'Map'}
            </button>
          )}
          <button type="button" className={`filter-btn ${showPanel ? 'on' : ''}`} onClick={() => setShowPanel((v) => !v)} aria-label="Filters" aria-expanded={showPanel}>
            <img src={ui('filter.png')} alt="" width="17" height="17" />
            {advancedCount + (anchor === 'me' ? 1 : 0) > 0 && <i className="dot" />}
          </button>
        </div>
      </div>

      {showPanel && (
        <div className="filters card open ex-panel">
          <div className="anchor-row">
            <span className="sf-label">Search around</span>
            <div className="seg-mini" role="group" aria-label="Search around">
              <button type="button" className={anchor === 'search' ? 'on' : ''} onClick={() => pickAnchor('search')} aria-pressed={anchor === 'search'}>Place I mention</button>
              <button type="button" className={anchor === 'me' ? 'on' : ''} onClick={() => pickAnchor('me')} aria-pressed={anchor === 'me'}>Near me</button>
              {trip.stays.length > 0 && (
                <button type="button" className={nearStay ? 'on' : ''} onClick={() => pickAnchor('stay')} aria-pressed={nearStay}>My stay</button>
              )}
            </div>
            {nearStay && trip.stays.length > 1 && (
              <select className="stay-pick" value={stayPick} onChange={(e) => setStayPick(e.target.value)} aria-label="Which stay">
                {trip.stays.map((st) => <option key={st._id} value={st._id}>{st.name}, {st.city}</option>)}
              </select>
            )}
          </div>
          {result && (
            <div className="anchor-row">
              <span className="sf-label">Show</span>
              <div className="seg-mini" role="tablist">
                <button type="button" role="tab" aria-selected={view === 'picks'} className={view === 'picks' ? 'on' : ''} onClick={() => setView('picks')}>Top picks {all.length}</button>
                <button type="button" role="tab" aria-selected={view === 'all'} className={view === 'all' ? 'on' : ''} onClick={() => setView('all')}>All places {result.places?.length || 0}</button>
              </div>
              {view === 'picks' && (
                <label className="refine-item">Sort
                  <select value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
                    <option value="near" disabled={!hasDistances}>Nearest first</option>
                    <option value="best">Best match</option>
                    <option value="rating" disabled={!hasRatings}>Top rated</option>
                  </select>
                </label>
              )}
            </div>
          )}
          {Object.entries(OPTIONS).map(([key, o]) => (
            <div key={key} className="chip-row">
              <span className="sf-label">{o.label}</span>
              {o.choices.map(([v, l]) => (
                <button key={v || 'any'} type="button" className={`chip sm ${opts[key] === v ? 'on' : ''}`} onClick={() => setOpts({ ...opts, [key]: v })}>
                  {l}
                </button>
              ))}
            </div>
          ))}
          <p className="muted tiny">Options apply to your next search.</p>
        </div>
      )}

      {loading && !result && (
        <div className="ex-list">
          {Array.from({ length: 4 }).map((_, i) => <div key={i} className="ex-item skeleton" />)}
        </div>
      )}

      {result && (
        <>
          <div className="results-summary">
            {all.length} {all.length === 1 ? 'place' : 'places'}
            {result.query ? <> for “{result.query}”</> : null}{' '}
            {result.nearMe ? 'near you' : <>{result.nearStay ? 'close to' : 'in'} {result.nearStay ? result.center?.name || fallbackLabel : result.searchArea || fallbackLabel || result.city}</>}
            {view === 'all' && ` · showing all ${result.places?.length || 0}`}
          </div>
          <div className={`split-view explore-split ${mobileMap ? 'show-map' : 'show-list'}`}>
          <div className="split-list">
          {view === 'all' && (
            <AllPlaces
              activeId={hover}
              onHover={setHover}
              onVisible={onVisible}
              places={result.places || []}
              fromLabel={fromLabel}
              savedNames={savedNames}
              source={result.source}
              onSave={(p) =>
                onSave({
                  stayId: result.stayId,
                  category: p.category,
                  name: p.name,
                  description: [p.cuisine, p.area].filter(Boolean).join(' · '),
                  area: p.area,
                  priceLevel: p.priceLevel,
                  mapsUrl: p.mapsUrl,
                  rating: p.rating,
                  address: p.address,
                })
              }
            />
          )}
          {view === 'picks' && (<>
          {noDistance > 0 && <p className="ex-note">{noDistance} without a known distance hidden</p>}
          {(within || all.length > 8) && (
            <input
              type="search"
              className="within-input"
              value={within}
              onChange={(e) => setWithin(e.target.value)}
              placeholder="Search these results…"
              aria-label="Search within results"
            />
          )}
          {all.length === 0 && (
            <div className="empty card">
              
              <p className="muted">{result.note || 'No real places found here. Try different words or a wider distance in More options.'}</p>
            </div>
          )}
          {all.length > 0 && list.length === 0 && (
            <div className="empty card">
              <p className="muted">Nothing in this filter. <button className="link-btn" onClick={() => { setFilter('all'); setHideSaved(false); setWithin(''); setMaxKm(0); }}>Show all</button></p>
            </div>
          )}

          <div className="ex-list">
            {list.map((s, i) => {
              const isSaved = savedNames.has(s.name.toLowerCase());
              return (
                <div
                  className={`ex-item ${hover === pickId(s) ? 'hovered' : ''}`}
                  key={`${s.name}|${s.area || ''}|${i}`}
                  id={pickId(s)}
                  onMouseEnter={() => setHover(pickId(s))}
                  onMouseLeave={() => setHover(null)}
                >
                  <div className="ex-item-top">
                    <div className="ex-name">{s.name}</div>
                    <span className="ex-cat">{catLabel(s.category)} <CategoryIcon id={s.category} emoji={catIcon(s.category)} size={11} /></span>
                  </div>
                  {(s.distanceKm != null || s.area) && (
                    <div className="ex-dist">
                      <img src={ui('pin.png')} alt="" width="13" height="13" />
                      {s.distanceKm != null ? `${kmText(s.distanceKm)} ${fromLabel === 'you' ? 'away' : `from ${fromLabel}`}` : s.area}
                    </div>
                  )}
                  {(s.rating || s.temporarilyClosed) && (
                    <div className="ex-meta">
                      {s.rating && <>★ {s.rating}{s.ratingCount ? ` (${s.ratingCount.toLocaleString()})` : ''}</>}
                      {s.openNow != null && <span className={s.openNow ? 'open' : 'closed'}> · {s.openNow ? 'Open now' : 'Closed now'}</span>}
                      {s.priceLevel && ` · ${s.priceLevel}`}
                      {s.temporarilyClosed && <span className="warn"> · Temporarily closed</span>}
                    </div>
                  )}
                  {s.description && <p className="ex-desc">“{s.description}”</p>}
                  <div className="ex-actions">
                    {s.website && /^https?:\/\//.test(s.website) && (
                      <a className="ex-web" href={s.website} target="_blank" rel="noreferrer">Website</a>
                    )}
                    <a className="maps-btn" href={s.mapsUrl} target="_blank" rel="noreferrer">
                      Maps <img src={ui('pin-white.png')} alt="" width="8" height="10" />
                    </a>
                    <button
                      className={`bookmark-btn ${isSaved ? 'saved' : ''}`}
                      disabled={isSaved || savingName === s.name}
                      onClick={() => save(s)}
                      aria-label={isSaved ? `${s.name} saved` : `Save ${s.name}`}
                      title={isSaved ? 'Saved' : 'Save'}
                    >
                      <img src={ui('bookmark.png')} alt="" width="14" height="14" />
                    </button>
                  </div>
                </div>
              );
            })}
            {loading && Array.from({ length: 3 }).map((_, i) => <div key={`sk${i}`} className="ex-item skeleton" />)}
          </div>
          {all.length > 0 && (
            <button className="more-btn" onClick={() => run(true)} disabled={loading}>
              {loading ? 'Finding more…' : 'Show me more'}
            </button>
          )}
          </>)}
          </div>
          <div className="split-map">
            <Suspense fallback={<div className="places-map map-loading">Loading map…</div>}>
              <PlacesMap
                fitKey={`${view}|${result.center?.lat}|${result.center?.lng}|${(view === 'all' ? visibleAll : list).length}|${filter}|${maxKm}`}
                center={result.center ? { lat: result.center.lat, lng: result.center.lng, label: result.nearMe ? 'You' : (result.center.name || '').split(',')[0] } : null}
                radiusKm={result.radiusKm}
                markers={
                  view === 'all'
                    ? visibleAll.map((p) => ({ id: p.id, lat: p.lat, lng: p.lng, icon: catIcon(p.category), text: p.rating ? `★ ${p.rating.toFixed(1)}` : '', title: p.name }))
                    : list.map((s) => ({ id: pickId(s), lat: s.lat, lng: s.lng, icon: catIcon(s.category), text: s.name.length > 18 ? `${s.name.slice(0, 17)}…` : s.name, title: s.name }))
                }
                activeId={hover}
                onHover={setHover}
                onSelect={(id) => {
                  setHover(id);
                  const el = document.getElementById(view === 'all' ? `place-${id}` : id);
                  el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  if (window.innerWidth <= 900) setMobileMap(false);
                }}
                onSearchArea={(c) => run(false, c)}
              />
            </Suspense>
          </div>
          </div>
        </>
      )}

      {!result && !loading && !trip.stays.length && (
        <p className="muted small center">
          Tip: <button className="link-btn" onClick={onAddStay}>add your stay</button> and suggestions will be based around it.
        </p>
      )}
    </div>
  );
}
