// Shared pieces of the TripMate design (Figma: "iPhone 18 Pro Max" frames).
// Static icons live in /public/ui and were exported from the Figma file.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';

export const ui = (name) => `/ui/${name}`;

// Dates the way the design writes them: "5 Jan", "5 Jan - 9 Jan, 2027"
const dm = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
export const fmtDM = (d) => (d ? dm(d) : '');
export const fmtTripRange = (a, b) => {
  if (!a) return 'Dates to be decided';
  if (!b) return `${dm(a)}, ${new Date(a).getFullYear()}`;
  return `${dm(a)} - ${dm(b)}, ${new Date(b).getFullYear()}`;
};
export const monthShort = (d) => new Date(d).toLocaleDateString('en-GB', { month: 'short' });
export const dayNum = (d) => new Date(d).getDate();
export const fmtClock = (d) => (d ? new Date(d).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '');

// Destination photo from Wikipedia (via our API, cached). Shared across cards so each place is fetched once.
// Pass a trip to get the photo of where you're going (the server picks the place from its stays and destination).
const photos = new Map();
export function usePhoto(query) {
  const key = typeof query === 'object' && query ? (query._id ? `trip:${query._id}:${tripPlace(query)}:${query.cover || ''}` : '') : (query || '').trim();
  const [photo, setPhoto] = useState(null);
  useEffect(() => {
    if (!key) return setPhoto(null);
    let live = true;
    if (!photos.has(key)) {
      photos.set(
        key,
        api(key.startsWith('trip:') ? `/media/trip/${key.split(':')[1]}` : `/media/photo?q=${encodeURIComponent(key)}`)
          .then((d) => {
            if (d.retry) photos.delete(key); // Wikipedia was busy: ask again next time this place is shown
            return d.photo;
          })
          .catch(() => {
            photos.delete(key);
            return null;
          })
      );
    }
    photos.get(key).then((p) => live && setPhoto(p));
    return () => {
      live = false;
    };
  }, [key]);
  return photo;
}

// Cover drawings (public/scenes). Waterfall borrows the forest drawing until it has its own.
export const SCENES = [
  { id: 'beach', label: 'Beach', emoji: '' },
  { id: 'mountains', label: 'Mountains', emoji: '' },
  { id: 'snow', label: 'Snow', emoji: '' },
  { id: 'city', label: 'City', emoji: '' },
  { id: 'heritage', label: 'Heritage', emoji: '' },
  { id: 'europe', label: 'European town', emoji: '' },
  { id: 'american', label: 'American city', emoji: '' },
  { id: 'japan', label: 'Japan', emoji: '' },
  { id: 'japancity', label: 'Japanese city', emoji: '' },
  { id: 'indiantown', label: 'Indian town', emoji: '' },
  { id: 'indiacity', label: 'Indian city', emoji: '' },
  { id: 'rajasthan', label: 'Rajasthan', emoji: '' },
  { id: 'middleeast', label: 'Middle East', emoji: '' },
  { id: 'seasia', label: 'Southeast Asia', emoji: '' },
  { id: 'desert', label: 'Desert', emoji: '' },
  { id: 'lake', label: 'Lake', emoji: '' },
  { id: 'waterfall', label: 'Waterfall', emoji: '' },
  { id: 'forest', label: 'Forest', emoji: '' },
  { id: 'countryside', label: 'Countryside', emoji: '' },
];
// Soft colour of each cover drawing: home card glow and the trip page wash
export const SCENE_TINT = {
  beach: '#bfe5fa', mountains: '#cdeacb', snow: '#d9e8fb', city: '#c9c8f3', heritage: '#f6dcc0', europe: '#cfe3f7', american: '#cde0f7', japancity: '#cde0f7', japan: '#d3ecd0', indiantown: '#f6e0c4', indiacity: '#f6e0c4', rajasthan: '#f6e2c6', middleeast: '#f4dcc0', seasia: '#bfe8f0',
  desert: '#f7d9bb', lake: '#cde2f6', waterfall: '#cbe8d0', forest: '#cbe8d0', countryside: '#dcefc6',
};

const SCENE_FILE = { waterfall: 'forest', japancity: 'american', indiacity: 'indiantown' }; // scenes that borrow another drawing
export const sceneUrl = (id) => `/scenes/${SCENE_FILE[id] || id}.webp`;

// The place a trip is about, for its photo: destination, else the first stay's city, else the title
export const tripPlace = (t) => t.destination?.trim() || t.cities?.[0] || t.stays?.[0]?.city || t.title;

// Back button: a plain black chevron, no background
export function BackButton({ to = '/', label = 'Back', className = '' }) {
  const nav = useNavigate();
  return (
    <button
      type="button"
      className={`back-btn ${className}`}
      aria-label={label}
      onClick={() => (window.history.state?.idx > 0 ? nav(-1) : nav(to))}
    >
      <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M15 4.5 7.5 12l7.5 7.5" fill="none" stroke="#000" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

// 3D icons for the trip sections. All are transparent squares trimmed to their artwork,
// so they share one size (the map already has its little house baked in).
const SECTION_ICON_SIZE = 46;
export const SECTION_ICONS = {
  plan: { img: 'calendar.png' },
  budget: { img: 'budget.png' },
  stays: { img: 'house.png' },
  explore: { img: 'map.png' },
  travel: { img: 'travel.png' },
};

// Section icons: solid black glyphs (24×24), drawn for TripMate in a system-icon style.
// Holes (windows, the map pin, the suitcase handle, the tick) are cut out with even-odd fills so the
// selected tab's tint shows through them.
const GLYPHS = {
  plan: 'M7 2.5a1 1 0 0 1 1 1V5h8V3.5a1 1 0 1 1 2 0V5h.5A2.5 2.5 0 0 1 21 7.5v11a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18.5v-11A2.5 2.5 0 0 1 5.5 5H6V3.5a1 1 0 0 1 1-1zM5 10v8.5c0 .28.22.5.5.5h13a.5.5 0 0 0 .5-.5V10H5zm2 1.8h2.6v2.4H7zm3.7 0h2.6v2.4h-2.6zm3.7 0H17v2.4h-2.6zM7 15.5h2.6v2.3H7zm3.7 0h2.6v2.3h-2.6z',
  budget: 'M5.5 5h11A2.5 2.5 0 0 1 19 7.5V8h-.5A2.5 2.5 0 0 0 16 10.5v3a2.5 2.5 0 0 0 2.5 2.5h.5v.5a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 3 16.5v-9A2.5 2.5 0 0 1 5.5 5zm13 4.5H21v5h-2.5a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1z',
  stays: 'M4.5 21.5V4A1.5 1.5 0 0 1 6 2.5h8A1.5 1.5 0 0 1 15.5 4v5H18a1.5 1.5 0 0 1 1.5 1.5v11zM7 5.8h2.2V8H7zm3.8 0H13V8h-2.2zM7 9.8h2.2V12H7zm3.8 0H13V12h-2.2zM7 13.8h2.2V16H7zm3.8 0H13V16h-2.2zm5.6-1.3h1.6v2h-1.6zm0 3.6h1.6v2h-1.6zM8.6 18h2.8v3.5H8.6z',
  explore: 'M3 6.6l5.3-2.1 5.4 2.1 5.3-2.1 2 .8v13.6l-5.3 2.1-5.4-2.1-5.3 2.1-2-.8zM12 7.3a3.7 3.7 0 0 0-3.7 3.7c0 2.7 3.7 6.3 3.7 6.3s3.7-3.6 3.7-6.3A3.7 3.7 0 0 0 12 7.3zm0 2.4a1.3 1.3 0 1 1 0 2.6 1.3 1.3 0 0 1 0-2.6z',
  travel: 'M9 5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7h3.5A2.5 2.5 0 0 1 21 9.5v8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-8A2.5 2.5 0 0 1 5.5 7H9zm1.6.1V7h2.8V5.6z',
  edit: 'M15.6 3.6a2 2 0 0 1 2.8 0l2 2a2 2 0 0 1 0 2.8L9.1 19.7l-5.3 1.5a.8.8 0 0 1-1-1L4.3 15z',
  saved: 'M6.5 3h11A1.5 1.5 0 0 1 19 4.5V21l-7-4.4L5 21V4.5A1.5 1.5 0 0 1 6.5 3z',
  chat: 'M4.5 2.5h10A2.5 2.5 0 0 1 17 5v6a2.5 2.5 0 0 1-2.5 2.5H9.2l-3.7 2.9a.6.6 0 0 1-1-.5v-2.4A2.5 2.5 0 0 1 2 11V5a2.5 2.5 0 0 1 2.5-2.5zM18.5 7.5H19A2.5 2.5 0 0 1 21.5 10v6a2.5 2.5 0 0 1-2.5 2.5v2.4a.6.6 0 0 1-1 .5l-3.7-2.9H10A2.5 2.5 0 0 1 7.6 16.6h6.9a4 4 0 0 0 4-4z',
  suggest: 'M5 3.5h14A2.5 2.5 0 0 1 21.5 6v9a2.5 2.5 0 0 1-2.5 2.5h-6.6l-4.6 3.6a.7.7 0 0 1-1.1-.6v-3H5A2.5 2.5 0 0 1 2.5 15V6A2.5 2.5 0 0 1 5 3.5zm3 6.3a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zm4 0a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zm4 0a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z',
  day: 'M9 3.5A1.5 1.5 0 0 1 10.5 2h3A1.5 1.5 0 0 1 15 3.5V4h2.5A1.5 1.5 0 0 1 19 5.5v15a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 20.5v-15A1.5 1.5 0 0 1 6.5 4H9zm-.7 9.9l1.1-1.1 1.9 1.9 4.3-4.3 1.1 1.1-5.4 5.4z',
};

export function SectionIcon({ id }) {
  const d = GLYPHS[id];
  return (
    <span className="section-icon" aria-hidden="true">
      {d && (
        <svg width="26" height="26" viewBox="0 0 24 24">
          <path d={d} fill="currentColor" fillRule="evenodd" />
        </svg>
      )}
    </span>
  );
}

// Explore category chips use the 3D food icons where the design has them
export const CATEGORY_ICONS = { cafe: 'coffee.png', restaurant: 'sandwich.png', bar: 'cocktail.png', party: 'wellness.png', activity: 'activity.png', shopping: 'shopping.png', wellness: 'wellness.png' };
export function CategoryIcon({ id, emoji, size = 20 }) {
  const img = CATEGORY_ICONS[id];
  if (!img) return <span className="cat-emoji" aria-hidden="true">{emoji}</span>;
  return <img className="cat-img" src={ui(img)} alt="" width={size} height={size} />;
}
