// Real places from OpenStreetMap (Nominatim search), so Explore never shows made-up venues.
// Nominatim is free but asks for at most 1 request per second and a clear User-Agent:
// https://operations.osmfoundation.org/policies/nominatim/
// We queue requests 1.1 s apart and cache every result for a week, so repeat searches cost nothing.
import { cached } from '../db.js';
import { kmBetween } from './destinations.js';
import { placesEnabled } from './places.js';

const URL = 'https://nominatim.openstreetmap.org/search';
const UA = 'TripMate/2.0 (trip planner; server-side, cached)';
const TTL = 7 * 24 * 3600;

// Kinds of place we can search for: id -> [OSM key, value, Explore category]
export const KINDS = {
  cafe: ['amenity', 'cafe', 'cafe'],
  ice_cream: ['amenity', 'ice_cream', 'cafe'],
  bakery: ['shop', 'bakery', 'cafe'],
  restaurant: ['amenity', 'restaurant', 'restaurant'],
  fast_food: ['amenity', 'fast_food', 'restaurant'],
  bar: ['amenity', 'bar', 'bar'],
  pub: ['amenity', 'pub', 'bar'],
  nightclub: ['amenity', 'nightclub', 'party'],
  beach: ['natural', 'beach', 'beach'],
  viewpoint: ['tourism', 'viewpoint', 'sight'],
  attraction: ['tourism', 'attraction', 'sight'],
  museum: ['tourism', 'museum', 'sight'],
  fort: ['historic', 'fort', 'sight'],
  worship: ['amenity', 'place_of_worship', 'sight'],
  waterfall: ['waterway', 'waterfall', 'sight'],
  park: ['leisure', 'park', 'activity'],
  nature_reserve: ['leisure', 'nature_reserve', 'activity'],
  water_park: ['leisure', 'water_park', 'activity'],
  dive_centre: ['amenity', 'dive_centre', 'activity'],
  marina: ['leisure', 'marina', 'activity'],
  sports_centre: ['leisure', 'sports_centre', 'activity'],
  theatre: ['amenity', 'theatre', 'event'],
  arts_centre: ['amenity', 'arts_centre', 'event'],
  cinema: ['amenity', 'cinema', 'event'],
  market: ['amenity', 'marketplace', 'shopping'],
  mall: ['shop', 'mall', 'shopping'],
  clothes: ['shop', 'clothes', 'shopping'],
  gift: ['shop', 'gift', 'shopping'],
  spa: ['leisure', 'spa', 'wellness'],
  massage: ['shop', 'massage', 'wellness'],
  beauty: ['shop', 'beauty', 'wellness'],
};

// Explore categories -> kinds to search
export const CATEGORY_KINDS = {
  beach: ['beach'],
  cafe: ['cafe', 'bakery'],
  restaurant: ['restaurant'],
  bar: ['bar', 'pub'],
  party: ['nightclub', 'bar'],
  event: ['nightclub', 'market', 'theatre', 'arts_centre'],
  activity: ['water_park', 'dive_centre', 'park', 'nature_reserve'],
  sight: ['attraction', 'viewpoint', 'museum', 'fort', 'worship'],
  shopping: ['market', 'mall', 'gift'],
  wellness: ['spa', 'massage'],
};
export const DEFAULT_KINDS = ['restaurant', 'cafe', 'bar', 'beach', 'attraction', 'nightclub'];

// ---- polite request queue (max ~1 request / second) ----
let last = Promise.resolve();
function throttled(fn) {
  const run = last.then(fn, fn);
  last = run.then(
    () => new Promise((r) => setTimeout(r, 1100)),
    () => new Promise((r) => setTimeout(r, 1100))
  );
  return run;
}

async function nominatim(params) {
  return throttled(async () => {
    const res = await fetch(`${URL}?${new URLSearchParams({ format: 'jsonv2', extratags: '1', addressdetails: '1', 'accept-language': 'en', ...params })}`, {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`OpenStreetMap search failed (${res.status})`);
    return res.json();
  });
}

const areaOf = (a = {}) => a.suburb || a.neighbourhood || a.village || a.hamlet || a.town || a.city_district || a.city || '';

// All places of one kind inside a box around the centre
async function placesOfKind(kind, center, radiusKm) {
  const [key, value, category] = KINDS[kind];
  const dLat = radiusKm / 111;
  const dLng = radiusKm / (111 * Math.cos((center.lat * Math.PI) / 180));
  const box = [center.lng - dLng, center.lat + dLat, center.lng + dLng, center.lat - dLat].map((n) => n.toFixed(4)).join(',');
  const cacheKey = `osm2:${kind}:${center.lat.toFixed(3)},${center.lng.toFixed(3)}:${radiusKm}`;
  // Nominatim returns at most 40 per request; ask for further pages (excluding what we have) up to 160
  const rows = await cached(cacheKey, TTL, async () => {
    const all = [];
    for (let page = 0; page < 4; page++) {
      const params = { q: `[${key}=${value}]`, viewbox: box, bounded: '1', limit: '40' };
      if (all.length) params.exclude_place_ids = all.map((r) => r.place_id).join(',');
      const batch = await nominatim(params);
      if (!Array.isArray(batch) || !batch.length) break;
      all.push(...batch);
      if (batch.length < 40) break;
    }
    return all;
  });
  return (Array.isArray(rows) ? rows : [])
    .filter((r) => r.name && r.name.trim())
    .map((r) => {
      const t = r.extratags || {};
      return {
        osmId: `${r.osm_type}/${r.osm_id}`,
        name: r.name.trim(),
        kind,
        category,
        lat: Number(r.lat),
        lng: Number(r.lon),
        area: areaOf(r.address),
        address: [r.address?.road, areaOf(r.address)].filter(Boolean).join(', '),
        cuisine: (t.cuisine || '').replace(/[_;]/g, (m) => (m === '_' ? ' ' : ', ')),
        hours: t.opening_hours || '',
        website: t.website || t['contact:website'] || '',
        // more tags filled in usually means a better-known place
        detail: Object.keys(t).length,
      };
    });
}

// ---------- Google Places (used when GOOGLE_PLACES_API_KEY is set): adds ratings, prices, open now ----------
const GOOGLE_TYPES = {
  cafe: 'cafe', ice_cream: 'ice_cream_shop', bakery: 'bakery', restaurant: 'restaurant', fast_food: 'fast_food_restaurant',
  bar: 'bar', pub: 'pub', nightclub: 'night_club', beach: 'beach', viewpoint: 'tourist_attraction', attraction: 'tourist_attraction',
  museum: 'museum', fort: 'historical_landmark', worship: 'church', park: 'park', nature_reserve: 'national_park',
  water_park: 'water_park', marina: 'marina', theatre: 'performing_arts_theater', arts_centre: 'art_gallery',
  cinema: 'movie_theater', market: 'market', mall: 'shopping_mall', clothes: 'clothing_store', gift: 'gift_shop',
  spa: 'spa', massage: 'massage', beauty: 'beauty_salon',
};
const PRICE_LEVEL = {
  PRICE_LEVEL_FREE: 'Free', PRICE_LEVEL_INEXPENSIVE: '₹', PRICE_LEVEL_MODERATE: '₹₹', PRICE_LEVEL_EXPENSIVE: '₹₹₹', PRICE_LEVEL_VERY_EXPENSIVE: '₹₹₹₹',
};
const G_FIELDS = [
  'places.id', 'places.displayName', 'places.location', 'places.shortFormattedAddress', 'places.formattedAddress',
  'places.rating', 'places.userRatingCount', 'places.priceLevel', 'places.priceRange', 'places.googleMapsUri',
  'places.websiteUri', 'places.currentOpeningHours.openNow', 'places.businessStatus',
].join(',');
// Google's terms don't allow storing place details long-term, so results are only kept in memory for 15 minutes
const gMemo = new Map();
const money = (m) => (m?.units ? new Intl.NumberFormat('en-IN', { style: 'currency', currency: m.currencyCode || 'INR', maximumFractionDigits: 0 }).format(Number(m.units)) : '');

async function googleOfKind(kind, center, radiusKm) {
  const type = GOOGLE_TYPES[kind];
  if (!type) return [];
  const key = `${kind}:${center.lat.toFixed(3)},${center.lng.toFixed(3)}:${radiusKm}`;
  const hit = gMemo.get(key);
  if (hit && Date.now() - hit.at < 15 * 60 * 1000) return hit.data;
  const res = await fetch('https://places.googleapis.com/v1/places:searchNearby', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': process.env.GOOGLE_PLACES_API_KEY, 'X-Goog-FieldMask': G_FIELDS },
    body: JSON.stringify({
      includedTypes: [type],
      maxResultCount: 20,
      rankPreference: 'POPULARITY',
      locationRestriction: { circle: { center: { latitude: center.lat, longitude: center.lng }, radius: Math.min(50000, radiusKm * 1000) } },
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    console.warn(`google places ${kind} failed (${res.status}):`, (await res.text()).slice(0, 200));
    return [];
  }
  const data = ((await res.json()).places || [])
    .filter((g) => g.displayName?.text && g.location && g.businessStatus !== 'CLOSED_PERMANENTLY')
    .map((g) => {
      const short = g.shortFormattedAddress || g.formattedAddress || '';
      const pr = g.priceRange;
      return {
        osmId: `g/${g.id}`,
        name: g.displayName.text,
        kind,
        category: KINDS[kind][2],
        lat: g.location.latitude,
        lng: g.location.longitude,
        area: short.split(',').map((x) => x.trim()).filter(Boolean).slice(-1)[0] || '',
        address: short,
        rating: g.rating ?? null,
        ratingCount: g.userRatingCount ?? null,
        priceLevel: PRICE_LEVEL[g.priceLevel] || '',
        priceRange: pr?.startPrice ? [money(pr.startPrice), money(pr.endPrice)].filter(Boolean).join('–') : '',
        openNow: g.currentOpeningHours?.openNow ?? null,
        temporarilyClosed: g.businessStatus === 'CLOSED_TEMPORARILY',
        website: g.websiteUri || '',
        mapsUrl: g.googleMapsUri || '',
        verified: true,
        detail: Math.min(12, Math.log10((g.userRatingCount || 0) + 1) * 4),
      };
    });
  gMemo.set(key, { at: Date.now(), data });
  return data;
}

// Real places around a point, nearest first -> { places, source }
// Google (ratings + prices) when a key is set, otherwise OpenStreetMap.
export async function realPlaces(center, kinds, radiusKm) {
  const wanted = [...new Set(kinds)].filter((k) => KINDS[k]).slice(0, 6);
  let lists = [];
  let source = 'openstreetmap';
  if (placesEnabled()) {
    lists = await Promise.all(wanted.map((k) => googleOfKind(k, center, radiusKm).catch((e) => (console.warn('google failed:', k, e.message), []))));
    if (lists.flat().length) source = 'google';
  }
  if (source !== 'google') {
    lists = [];
    for (const k of wanted) {
      try {
        lists.push(await placesOfKind(k, center, radiusKm));
      } catch (e) {
        console.warn('osm search failed:', k, e.message);
      }
    }
  }
  const seen = new Set();
  const places = lists
    .flat()
    .filter((p) => !seen.has(p.osmId) && seen.add(p.osmId))
    .map((p) => ({ ...p, distanceKm: Math.round(kmBetween(center, p) * 10) / 10 }))
    .filter((p) => p.distanceKm <= radiusKm * 1.15)
    .sort((a, b) => a.distanceKm - b.distanceKm);
  return { places, source };
}

// Map link that opens the exact spot
export const mapsAt = (p) => `https://www.google.com/maps/search/${encodeURIComponent(p.name)}/@${p.lat},${p.lng},18z`;
