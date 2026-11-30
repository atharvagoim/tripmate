// Airbnb-style map: pins for places, a marker for the search point, "Search this area" after moving.
// Leaflet + OpenStreetMap's standard tiles (free, no API key). OSM asks for attribution and light use:
// https://operations.osmfoundation.org/policies/tiles/ — switch TILES to a paid provider for heavy traffic.
import { useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, TileLayer, Marker, Circle, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Pin: a pill with text (price) or a round icon bubble
function pinIcon({ text, icon, active, muted }) {
  const cls = `map-pin ${text ? 'pill' : 'dot'} ${active ? 'active' : ''} ${muted ? 'muted' : ''}`;
  const html = `<div class="${cls}">${icon ? `<span class="pin-ic">${esc(icon)}</span>` : ''}${text ? `<span>${esc(text)}</span>` : ''}</div>`;
  return L.divIcon({ html, className: 'map-pin-wrap', iconSize: null, iconAnchor: [0, 0] });
}

const centerIcon = (label) =>
  L.divIcon({
    html: `<div class="map-center"><span class="map-center-dot"></span>${label ? `<span class="map-center-label">${esc(label)}</span>` : ''}</div>`,
    className: 'map-pin-wrap',
    iconSize: null,
    iconAnchor: [0, 0],
  });

// Fit the view to the pins whenever the set of places changes (not on every hover)
function FitBounds({ points, center, fitKey }) {
  const map = useMap();
  useEffect(() => {
    map.invalidateSize(); // the box may have just appeared (lazy load / mobile toggle)
    const pts = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
    if (pts.length) {
      const b = L.latLngBounds(pts.map((p) => [p.lat, p.lng]));
      if (center) b.extend([center.lat, center.lng]);
      map.fitBounds(b, { padding: [40, 40], maxZoom: 16 });
    } else if (center) map.setView([center.lat, center.lng], 14);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);
  return null;
}

// Leaflet must be told when its box changes size (sticky panel, window resize, Map/List toggle)
function KeepSized() {
  const map = useMap();
  useEffect(() => {
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(map.getContainer());
    return () => ro.disconnect();
  }, [map]);
  return null;
}

// Pan to the active pin if it's off screen
function FollowActive({ marker }) {
  const map = useMap();
  useEffect(() => {
    if (marker && !map.getBounds().pad(-0.1).contains([marker.lat, marker.lng])) map.panTo([marker.lat, marker.lng]);
  }, [marker, map]);
  return null;
}

// Show "Search this area" once the user drags/zooms the map themselves
function MoveWatcher({ onMoved }) {
  const user = useRef(false);
  const map = useMap();
  // Only real gestures count, so fitting the map to new results never shows the button
  useEffect(() => {
    const el = map.getContainer();
    const mark = () => (user.current = true);
    const onClick = (e) => e.target.closest?.('.leaflet-control-zoom') && mark();
    el.addEventListener('wheel', mark, { passive: true });
    el.addEventListener('dblclick', mark);
    el.addEventListener('click', onClick);
    return () => {
      el.removeEventListener('wheel', mark);
      el.removeEventListener('dblclick', mark);
      el.removeEventListener('click', onClick);
    };
  }, [map]);
  useMapEvents({
    dragstart: () => (user.current = true),
    moveend: (e) => {
      if (!user.current) return;
      user.current = false;
      const m = e.target;
      const c = m.getCenter();
      const b = m.getBounds();
      const radiusKm = Math.max(1, Math.min(25, b.getNorthEast().distanceTo(b.getSouthWest()) / 2000));
      onMoved({ lat: c.lat, lng: c.lng, radiusKm: Math.round(radiusKm * 10) / 10 });
    },
  });
  return null;
}

/**
 * markers: [{ id, lat, lng, text?, icon?, muted? }]
 * center: { lat, lng, label? }   radiusKm: draw the search circle
 * activeId / onHover(id|null) / onSelect(id)
 * onSearchArea({lat,lng,radiusKm}) shows a "Search this area" button after the user moves the map
 */
export default function PlacesMap({ markers, center, radiusKm, activeId, onHover, onSelect, onSearchArea, fitKey, height = '100%' }) {
  const [moved, setMoved] = useState(null);
  const valid = useMemo(() => markers.filter((m) => Number.isFinite(m.lat) && Number.isFinite(m.lng)), [markers]);
  const active = valid.find((m) => m.id === activeId);
  const start = center || valid[0] || { lat: 15.5, lng: 73.8 };

  useEffect(() => setMoved(null), [fitKey]);

  return (
    <div className="places-map" style={{ height }}>
      <MapContainer center={[start.lat, start.lng]} zoom={13} scrollWheelZoom zoomControl attributionControl className="places-map-inner">
        <TileLayer url={TILES} attribution={ATTRIBUTION} maxZoom={19} />
        <KeepSized />
        <FitBounds points={valid} center={center} fitKey={fitKey} />
        <FollowActive marker={active} />
        {onSearchArea && <MoveWatcher onMoved={setMoved} />}
        {center && radiusKm ? (
          <Circle center={[center.lat, center.lng]} radius={radiusKm * 1000} pathOptions={{ color: '#1a5c5d', weight: 1, fillOpacity: 0.04, dashArray: '4 6' }} interactive={false} />
        ) : null}
        {center && <Marker position={[center.lat, center.lng]} icon={centerIcon(center.label)} interactive={false} zIndexOffset={500} />}
        {valid.map((m) => (
          <Marker
            key={m.id}
            position={[m.lat, m.lng]}
            icon={pinIcon({ text: m.text, icon: m.icon, active: m.id === activeId, muted: m.muted })}
            zIndexOffset={m.id === activeId ? 1000 : 0}
            eventHandlers={{
              click: () => onSelect?.(m.id),
              mouseover: () => onHover?.(m.id),
              mouseout: () => onHover?.(null),
            }}
            title={m.title || ''}
          />
        ))}
      </MapContainer>
      {moved && onSearchArea && (
        <button
          type="button"
          className="btn primary sm map-search-area"
          onClick={() => {
            onSearchArea(moved);
            setMoved(null);
          }}
        >
          Search this area
        </button>
      )}
    </div>
  );
}
