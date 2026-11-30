import { Router } from 'express';
import { requireAuth } from './auth.js';
import { loadTrip } from './trips.js';
import { askJson } from './lib/ai.js';
import { enrich, placesEnabled } from './lib/places.js';
import { bookingLinks, mapsSearch, fmtDate } from './lib/links.js';
import { geocode, geocodeFirst, locate, areaNear } from './lib/geo.js';
import { realPlaces, KINDS, CATEGORY_KINDS, DEFAULT_KINDS, mapsAt } from './lib/realplaces.js';

const r = Router();
r.use(requireAuth);

export const CATEGORIES = {
  beach: 'beaches, beach shacks and beach clubs',
  cafe: 'cafes, brunch spots and coffee places',
  restaurant: 'restaurants and local food worth trying',
  bar: 'bars, pubs, rooftop bars and cocktail lounges',
  party: 'nightclubs, parties, DJ nights and late-night spots',
  event: 'events, festivals, concerts, markets and shows happening during the dates',
  activity: 'activities and adventures (water sports, hikes, tours, classes)',
  sight: 'sightseeing, viewpoints, landmarks and hidden gems',
  shopping: 'shopping, flea markets and local craft stores',
  wellness: 'spas, yoga and wellness',
};

const SYSTEM = `You are TripMate, a sharp local travel guide. You recommend REAL, currently operating places that are well known enough to be findable on Google Maps.
Rules:
- Never invent venues. If unsure a place exists, leave it out.
- Prefer places near the user's stay; say roughly how far.
- For events: only list recurring or well-established events (weekly flea markets, regular club nights, annual festivals) that plausibly fall in the given dates, and set "confidence" honestly. Tell the user to confirm dates.
- Prices in the local currency symbol. Be concise and specific, no fluff.
- Respond with JSON only.`;

const SYSTEM_PICK = `You are TripMate, a sharp local travel guide. You are given a list of REAL places near the traveller.
Pick the ones that genuinely fit what they asked for and describe them honestly. Never invent places, never pick anything not on the list,
and never make up specifics (menus, prices, events) you are not confident about. JSON only.`;

function tripContext(trip) {
  return `Trip: "${trip.title}". Travellers: ${trip.travellers}. Budget: ${trip.budget}. Vibe: ${trip.vibe || 'not specified'}.`;
}

// Advanced explore options -> plain-English constraints for the prompt
const DISTANCES = {
  walk: 'walking distance',
  near: 'a short ride away',
  mid: 'up to ~40 minutes away',
  any: 'anywhere in the wider area',
};
// Search radius (km) for each distance option; default when not set
const RADIUS = { walk: 1.5, near: 4, mid: 12, any: 20 };
const DEFAULT_RADIUS = 4;
const PRICES = { cheap: 'cheap / budget (₹)', mid: 'mid-range (₹₹)', splurge: 'high-end / splurge (₹₹₹+)' };
const TIMES = { morning: 'morning', afternoon: 'afternoon', evening: 'evening / sunset', late: 'late night' };
const STYLES = {
  popular: 'well-known, popular favourites',
  hidden: 'lesser-known gems over the obvious tourist picks',
  mix: 'a mix of popular favourites and hidden gems',
};
const clip = (v, n) => String(v || '').trim().slice(0, n);

// Step 1: understand the search text -> where (if named) + what kinds of places
async function parseSearch(query, cats) {
  if (!query) return { place: null, kinds: [] };
  const out = await askJson(
    'You turn a travel search into structured filters. JSON only.',
    `Search: "${query}"
Allowed kinds: ${Object.keys(KINDS).join(', ')}.
Return {"place": string | null (a place NAMED in the search, e.g. "Panjim, Goa"; null if none is named), "kinds": string[] (1-5 allowed kinds that would contain matching places${cats.length ? `; the user also picked: ${cats.join(', ')}` : ''})}`,
    { maxTokens: 1024 }
  ).catch((e) => {
    console.warn('search parse failed, using simple fallback:', e.message);
    return {};
  });
  // Backup if the AI step failed: "... in Panjim" / "near Baga beach" / "around Fontainhas"
  const simple = query.match(/\b(?:in|near|around|at)\s+([A-Za-z][\w\s'.-]{2,60})$/i)?.[1]?.trim() || null;
  return {
    place: typeof out.place === 'string' && out.place.trim() ? clip(out.place, 120) : simple,
    kinds: (Array.isArray(out.kinds) ? out.kinds : []).filter((k) => KINDS[k]),
  };
}

/* POST /api/ai/trips/:id/suggest
{
  query?: "cheap thali in Panjim",          // free text: what + optionally where
  categories?: [],                          // optional
  stayId?, nearStay?: true,                 // search close to a stay
  near?: { lat, lng },                      // the traveller's current location
  place?: { name },                         // fallback area (trip destination)
  distance?, price?, timeOfDay?, style?, count?, exclude?: [names already shown]
}
Results are REAL places from OpenStreetMap; the AI only chooses and describes them.
*/
r.post('/trips/:id/suggest', async (req, res, next) => {
  try {
    const trip = await loadTrip(req, res);
    if (!trip) return;
    const b = req.body || {};
    const query = clip(b.query ?? b.extra, 300);
    const cats = (Array.isArray(b.categories) ? b.categories : []).filter((c) => CATEGORIES[c]);
    const n = Math.min(Math.max(Number(b.count) || 9, 3), 15);
    const exclude = new Set(
      [...(Array.isArray(b.exclude) ? b.exclude : []), ...trip.saved.map((s) => s.name)].map((x) => clip(x, 80).toLowerCase())
    );

    const lat = Number(b.near?.lat);
    const lng = Number(b.near?.lng);
    const me = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
    // "Search this area" from the map
    const mlat = Number(b.mapCenter?.lat);
    const mlng = Number(b.mapCenter?.lng);
    const mapArea = !me && Number.isFinite(mlat) && Number.isFinite(mlng) && Math.abs(mlat) <= 90 && Math.abs(mlng) <= 180
      ? { lat: mlat, lng: mlng, radiusKm: Math.min(20, Math.max(1, Number(b.mapCenter.radiusKm) || 3)) }
      : null;
    const nearStay = !me && !mapArea && Boolean(b.nearStay) && trip.stays.length > 0;
    const stay = (b.stayId && trip.stays.id(b.stayId)) || trip.stays[0] || null;

    // ---- 1. what + where from the text ----
    const parsed = await parseSearch(query, cats);
    const kinds = [...new Set([...parsed.kinds, ...cats.flatMap((c) => CATEGORY_KINDS[c] || [])])];
    const searchKinds = kinds.length ? kinds : DEFAULT_KINDS;

    // ---- 2. the search point ----
    let center = null;
    let label = '';
    let searchArea = null;
    if (mapArea) {
      center = { lat: mapArea.lat, lng: mapArea.lng };
      label = (await areaNear(mapArea)) || 'this map area';
    } else if (me) {
      center = me;
      label = (await areaNear(me)) || 'you';
    } else if (!nearStay && parsed.place) {
      center = await geocode(parsed.place);
      if (center) {
        searchArea = parsed.place;
        label = parsed.place;
      }
    }
    if (!center && parsed.place && !me && !nearStay) {
      return res.status(400).json({ error: `Couldn't find "${parsed.place}" on the map. Try a nearby town or landmark.` });
    }
    if (!center && stay) {
      center =
        (await locate(stay.name, [stay.city])) || (await geocodeFirst([stay.address && `${stay.address}, ${stay.city}`, stay.city]));
      label = stay.name;
    }
    if (!center) {
      const fallback = clip(b.place?.name, 150) || trip.destination;
      if (fallback) {
        center = await geocode(fallback);
        label = fallback;
      }
    }
    if (!center) {
      return res.status(400).json({
        error: parsed.place
          ? `Couldn't find "${parsed.place}" on the map. Try a nearby town or landmark.`
          : 'Say where, e.g. "cafes in Assagao", or add a stay or destination',
      });
    }

    // ---- 3. real places around it (widen once if the area is sparse) ----
    // A named town/region is searched across its real size (South Goa is far bigger than 4 km)
    let radius = mapArea ? mapArea.radiusKm : RADIUS[b.distance] || (searchArea && center.spanKm ? Math.min(20, Math.max(DEFAULT_RADIUS, center.spanKm * 0.8)) : DEFAULT_RADIUS);
    radius = Math.round(radius * 10) / 10;
    let { places: allPlaces, source } = await realPlaces(center, searchKinds, radius);
    if (allPlaces.length < Math.min(n, 6) && radius < 20) {
      radius = Math.min(20, radius * 3);
      ({ places: allPlaces, source } = await realPlaces(center, searchKinds, radius));
    }
    // Every real place found, for the "All places" list (nothing hidden)
    const placesOut = allPlaces.map((p) => ({
      id: p.osmId, name: p.name, category: p.category, kind: p.kind, area: p.area, address: p.address,
      lat: p.lat, lng: p.lng, distanceKm: p.distanceKm, cuisine: p.cuisine || '', hours: p.hours || '',
      website: p.website || '', rating: p.rating ?? null, ratingCount: p.ratingCount ?? null,
      priceLevel: p.priceLevel || '', priceRange: p.priceRange || '', openNow: p.openNow ?? null,
      temporarilyClosed: Boolean(p.temporarilyClosed), verified: Boolean(p.verified), real: true,
      mapsUrl: p.mapsUrl || mapsAt(p),
    }));
    const candidates = allPlaces.filter((p) => !exclude.has(p.name.toLowerCase()));
    const base = {
      city: label, searchArea, nearStay, nearMe: Boolean(me), meArea: me ? label : null,
      center: { lat: center.lat, lng: center.lng, name: me ? 'you' : label },
      radiusKm: radius, candidates: allPlaces.length, source, places: placesOut,
      stayId: nearStay || (!me && !searchArea) ? stay?._id || null : null,
      verifiedWithPlaces: source === 'google',
    };
    if (!candidates.length) {
      return res.json({ ...base, closedRemoved: 0, suggestions: [], note: allPlaces.length ? 'You have already seen every place here.' : null });
    }
    // Keep the prompt small: nearest + best-documented first
    const pool = candidates
      .map((p) => ({ p, score: p.distanceKm - Math.min(p.detail, 12) * 0.15 }))
      .sort((a, b) => a.score - b.score)
      .slice(0, 90)
      .map((x) => x.p);

    // ---- 4. AI picks from the list only ----
    const constraints = [
      DISTANCES[b.distance] && `Distance preference: ${DISTANCES[b.distance]}.`,
      PRICES[b.price] && `Budget: ${PRICES[b.price]}.`,
      TIMES[b.timeOfDay] && `Best for the ${TIMES[b.timeOfDay]}.`,
      STYLES[b.style] && `Style: ${STYLES[b.style]}.`,
    ].filter(Boolean);
    const lines = pool.map(
      (p, i) =>
        `${i}|${p.name}|${p.kind}|${p.distanceKm} km|${[
          p.area,
          p.rating && `rating ${p.rating} (${p.ratingCount || 0})`,
          p.priceLevel && `price ${p.priceLevel}`,
          p.cuisine && `cuisine: ${p.cuisine}`,
          p.hours && `hours: ${p.hours}`,
        ].filter(Boolean).join('; ')}`
    );
    const prompt = `${tripContext(trip)}
Searching around ${me ? 'the traveller\'s current location' : label}. Trip dates: ${fmtDate(stay?.checkIn || trip.startDate) || 'not set'} to ${fmtDate(stay?.checkOut || trip.endDate) || 'not set'}.
${query ? `What they want: "${query}".` : cats.length ? `They want: ${cats.map((c) => CATEGORIES[c]).join('; ')}.` : 'They want a varied mix of the best things to do.'}
${constraints.length ? `Constraints:\n- ${constraints.join('\n- ')}` : ''}
Below are REAL places near them (id|name|kind|distance|details). Choose up to ${n} that best fit, preferring closer ones when the fit is similar.
You may ONLY choose from this list, by id. Never add places that are not listed. If few fit, return fewer.
For each, write what it's like. Only state specifics (dishes, prices, events) you are genuinely confident about for THIS place; otherwise describe it from its kind/details and set confidence "low".
${lines.join('\n')}
Return {"picks": [{"id": number, "name": string (copy the name exactly as listed for that id), "description": string (1-2 sentences), "bestTime": string, "priceLevel": string, "tags": string[] (max 3), "date": string | null (only for a recurring event you are sure of), "confidence": "high"|"medium"|"low"}]}`;

    const out = await askJson(SYSTEM_PICK, prompt, { maxTokens: 6144 });
    const used = new Set();
    let suggestions = (Array.isArray(out?.picks) ? out.picks : [])
      .map((pk) => {
        // The id and the copied name must agree, or the description may belong to another place
        const byId = pool[Number(pk?.id)];
        const named = String(pk?.name || '').trim().toLowerCase();
        if (byId && (!named || byId.name.toLowerCase() === named)) return { pk, p: byId };
        const byName = named && pool.find((x) => x.name.toLowerCase() === named);
        return { pk, p: byName || null };
      })
      .filter(({ p }) => p && !used.has(p.osmId) && used.add(p.osmId))
      .slice(0, n)
      .map(({ pk, p }, i) => ({
        name: p.name,
        category: p.category,
        kind: p.kind,
        area: p.area,
        address: p.address,
        cuisine: p.cuisine,
        hours: p.hours,
        website: p.website,
        lat: p.lat,
        lng: p.lng,
        distanceKm: p.distanceKm,
        description: clip(pk.description, 400),
        bestTime: clip(pk.bestTime, 80),
        // real data beats the AI's guess
        priceLevel: p.priceLevel || clip(pk.priceLevel, 60),
        priceRange: p.priceRange || '',
        rating: p.rating ?? null,
        ratingCount: p.ratingCount ?? null,
        openNow: p.openNow ?? null,
        temporarilyClosed: Boolean(p.temporarilyClosed),
        verified: Boolean(p.verified),
        tags: Array.isArray(pk.tags) ? pk.tags.slice(0, 3).map((t) => clip(t, 30)) : [],
        date: pk.date ? clip(pk.date, 60) : null,
        confidence: ['high', 'medium', 'low'].includes(pk.confidence) ? pk.confidence : 'medium',
        rank: i,
        real: true,
        mapsUrl: p.mapsUrl || mapsAt(p),
      }));

    const note = suggestions.length
      ? null
      : `None of the ${pool.length} real places within ${radius} km matched${query ? ` "${query}"` : ''}. Try different words or a wider distance in More options.`;

    // Google data is already attached when Google is the source; otherwise try the optional check
    if (source !== 'google') suggestions = await enrich(suggestions, label);
    const closed = suggestions.filter((s) => s.closed).length;
    suggestions = suggestions.filter((s) => !s.closed);
    suggestions.sort((a, b) => a.distanceKm - b.distanceKm || a.rank - b.rank);

    res.json({ ...base, closedRemoved: closed, note, suggestions });
  } catch (e) {
    next(e);
  }
});

// POST /api/ai/trips/:id/getting-there  { from?, to?, date? }
r.post('/trips/:id/getting-there', async (req, res, next) => {
  try {
    const trip = await loadTrip(req, res);
    if (!trip) return;
    const from = req.body?.from || trip.origin;
    const to = req.body?.to || trip.stays[0]?.city || trip.destination;
    const date = req.body?.date || trip.startDate;
    if (!from || !to) return res.status(400).json({ error: 'Need both "from" and "to". Set where you\'re travelling from on the trip.' });

    const prompt = `${tripContext(trip)}
Travelling from ${from} to ${to}${date ? ` around ${fmtDate(date)}` : ''}.
Compare realistic ways to get there (flight, train, bus, self-drive car / cab). Skip modes that make no sense for this route.
Return {"options": [{
  "mode": "flight"|"train"|"bus"|"car"|"ferry",
  "summary": string (e.g. "Direct flights BOM→GOI, IndiGo/Air India"),
  "duration": string,
  "costRange": string (rough per person, local currency, say it's an estimate),
  "tips": string (booking tips, best trains/airports, tolls etc.),
  "bestFor": string
}], "recommendation": string (one line)}`;

    const out = await askJson(
      'You are a practical travel logistics expert. Give honest rough estimates, never claim live prices or exact schedules. JSON only.',
      prompt
    );
    res.json({ from, to, date: fmtDate(date), ...out, links: bookingLinks(from, to, date) });
  } catch (e) {
    next(e);
  }
});

// POST /api/ai/trips/:id/day-plan  { date }  -> builds a plan for one day using saved spots first
r.post('/trips/:id/day-plan', async (req, res, next) => {
  try {
    const trip = await loadTrip(req, res);
    if (!trip) return;
    const date = req.body?.date ? new Date(req.body.date) : trip.startDate;
    if (!date) return res.status(400).json({ error: 'Pick a date' });
    const stay =
      trip.stays.find((s) => date >= new Date(fmtDate(s.checkIn)) && date < new Date(s.checkOut)) || trip.stays[0];
    if (!stay) return res.status(400).json({ error: 'Add a stay first' });

    const legs = trip.transports.filter((t) => fmtDate(t.depart) === fmtDate(date) || fmtDate(t.arrive) === fmtDate(date));
    const saved = trip.saved.filter((s) => !s.stayId || String(s.stayId) === String(stay._id));

    const prompt = `${tripContext(trip)}
Plan ${fmtDate(date)} for someone staying at ${stay.name}, ${stay.address || ''} ${stay.city}.
${legs.length ? `Travel that day (work around it): ${legs.map((l) => `${l.mode} ${l.from}→${l.to} departs ${new Date(l.depart).toISOString()}`).join('; ')}` : ''}
Saved spots to prioritise: ${saved.map((s) => `${s.name} (${s.category})`).join(', ') || 'none, suggest real places'}.
Return {"title": string, "slots": [{"time": "09:00", "name": string, "what": string, "area": string, "category": string}]} with 5-8 slots, morning to late night, geographically sensible.`;

    const out = await askJson(SYSTEM, prompt);
    out.slots = (out.slots || []).map((s) => ({ ...s, mapsUrl: mapsSearch(s.name, s.area, stay.city) }));
    res.json({ date: fmtDate(date), stay: { id: stay._id, name: stay.name, city: stay.city }, ...out });
  } catch (e) {
    next(e);
  }
});

r.get('/categories', (_req, res) => res.json({ categories: CATEGORIES }));

export default r;
