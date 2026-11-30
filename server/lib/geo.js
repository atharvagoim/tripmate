// Coordinates for places so Explore can measure real distances.
// Uses LiteAPI's place search (already configured for hotels). Every lookup is cached for 30 days,
// so a place is only ever looked up once.
import { cached } from '../db.js';
import { searchPlaces, placeDetails, listHotels, liteEnabled } from './liteapi.js';
import { kmBetween } from './destinations.js';
import { sameName } from './places.js';

const TTL = 30 * 24 * 3600;
export const geoEnabled = () => liteEnabled();
export { kmBetween };

// Best match for a text query -> { lat, lng, name } or null.
// If `mustMatch` is given, the hit's name has to look like it (stops us pinning the wrong venue).
// "Not found" is cached; network/API errors are not, so a glitch can't hide a place for a month.
export async function geocode(text, { mustMatch } = {}) {
  const q = String(text || '').trim().replace(/\s+/g, ' ').slice(0, 200);
  if (!q || !geoEnabled()) return null;
  try {
    return await cached(`geo2:${q.toLowerCase()}:${mustMatch ? `m:${mustMatch.toLowerCase()}` : ''}`, TTL, async () => {
      const hits = await searchPlaces(q);
      const hit = mustMatch ? hits.find((h) => sameName(mustMatch, h.name)) : hits[0];
      if (!hit) return null;
      const p = await placeDetails(hit.placeId);
      // spanKm: rough half-size of the place (towns/regions are big, a cafe is a point)
      const spanKm = p.viewport ? Math.round((kmBetween(p.viewport.ne, p.viewport.sw) / 2) * 10) / 10 : 0;
      const region = (p.types || []).some((t) => /^(locality|administrative_area|sublocality|neighborhood|postal_town|colloquial_area|country)/.test(t));
      return { lat: p.lat, lng: p.lng, name: p.name || hit.name, spanKm: region ? spanKm : 0 };
    });
  } catch (e) {
    console.warn('geocode failed:', q, e.message);
    return null;
  }
}

// Find a named venue: tries short "name + hint" queries (long comma lists confuse the place search)
export async function locate(name, hints = []) {
  const parts = [...new Set(hints.flatMap((h) => String(h || '').split(',')).map((x) => x.trim()).filter(Boolean))];
  // Always include a location hint: a bare name can match a same-named venue on another continent
  const queries = [...new Set(parts.map((p) => `${name} ${p}`))].slice(0, 3);
  for (const q of queries) {
    const g = await geocode(q, { mustMatch: name });
    if (g) return g;
  }
  return null;
}

// First query in the list that resolves
export async function geocodeFirst(queries) {
  for (const q of queries.filter(Boolean)) {
    const g = await geocode(q);
    if (g) return g;
  }
  return null;
}

// Run fn over items with limited parallelism
export async function pool(items, size, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx], idx);
      }
    })
  );
  return out;
}

// Name the area around a GPS point (for "near me"), using the nearest hotels' addresses.
// Avoids sending the user's location to any extra service. Cached per ~100 m.
export async function areaNear({ lat, lng }) {
  if (!geoEnabled()) return null;
  const key = `areanear:${lat.toFixed(3)},${lng.toFixed(3)}`;
  try {
    return await cached(key, TTL, async () => {
      const hotels = (await listHotels({ lat, lng, radiusKm: 3 }, 200)).filter((h) => h.lat != null);
      if (!hotels.length) return null;
      const near = hotels
        .map((h) => ({ ...h, km: kmBetween({ lat, lng }, { lat: h.lat, lng: h.lng }) }))
        .sort((a, b) => a.km - b.km)
        .slice(0, 8);
      // most common town among the closest few
      const counts = {};
      near.forEach((h) => h.city && (counts[h.city] = (counts[h.city] || 0) + 1));
      const town = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || near[0].city;
      const streetParts = (near[0].address || '')
        .replace(/\b[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,3}\b/g, '') // Google plus codes like "HPMV+CQ9"
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean)
        .slice(0, 2);
      // join street + town without repeating anything ("Anjuna, Anjuna" -> "Anjuna")
      const seen = new Set();
      return [...streetParts, town]
        .filter((x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()))
        .join(', ');
    });
  } catch (e) {
    console.warn('areaNear failed:', e.message);
    return null;
  }
}
