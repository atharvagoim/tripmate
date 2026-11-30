import { CategoryIcon } from './ui';

const planLabel = (at) =>
  `${new Date(at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}, ${new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;

export default function Saved({ trip, onToggle, onRemove, onExplore, onPlan }) {
  if (!trip.saved.length) {
    return (
      <div className="empty card">
        <h3>Nothing saved yet</h3>
        <p className="muted">Save spots from Explore. They'll collect here, ready to add to your itinerary.</p>
        <button className="btn primary" onClick={onExplore}>Explore</button>
      </div>
    );
  }

  const stayName = (id) => trip.stays.find((s) => s._id === id)?.name || 'Other';
  const groups = trip.saved.reduce((acc, s) => {
    const k = s.stayId || 'none';
    (acc[k] ||= []).push(s);
    return acc;
  }, {});

  return (
    <div className="saved sv">
      {Object.entries(groups).map(([k, list]) => (
        <section key={k} className="sv-group">
          <h3 className="sv-h">Near {k === 'none' ? trip.destination || 'trip' : stayName(k)}</h3>
          <ul className="sv-list">
            {list.map((s) => (
              <li className={`sv-item ${s.done ? 'done' : ''}`} key={s._id}>
                <div className="sv-main">
                  <div className="sv-name">
                    {s.category && <CategoryIcon id={s.category} />}
                    <span>{s.name}</span>
                  </div>
                  {[s.area, s.priceLevel].filter(Boolean).length > 0 && <div className="sv-meta">{[s.area, s.priceLevel].filter(Boolean).join(' · ')}</div>}
                  {s.description && <p className="sv-desc">{s.description}</p>}
                  <div className="sv-actions">
                    {s.planAt ? (
                      <button className="sv-btn planned" onClick={() => onPlan(s)}>
                        <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>
                        {planLabel(s.planAt)}
                      </button>
                    ) : (
                      <button className="sv-btn add" onClick={() => onPlan(s)}>
                        <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" /></svg>
                        Add to itinerary
                      </button>
                    )}
                    {s.mapsUrl && (
                      <a className="sv-btn" href={s.mapsUrl} target="_blank" rel="noreferrer">
                        <img src="/ui/maps.png" alt="" aria-hidden="true" width="14" height="14" />
                        Maps
                      </a>
                    )}
                    <button className="sv-bin" onClick={() => onRemove(s)} aria-label={`Remove ${s.name}`} title="Remove">
                      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3.5h6M4.5 6.5h15M6.5 6.5l.8 12.2A2 2 0 0 0 9.3 20.5h5.4a2 2 0 0 0 2-1.8l.8-12.2M10 10.5v6M14 10.5v6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
