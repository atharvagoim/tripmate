import { Router } from 'express';
import { requireAuth } from './auth.js';
import { Property, cached } from './db.js';
import { AREAS, areasFor, guessKind, kmBetween } from './lib/destinations.js';
import { listHotels, minRates, hotelDetails, hotelRates, liteEnabled, isSandbox, searchPlaces, placeDetails } from './lib/liteapi.js';

const r = Router();
r.use(requireAuth);

const LIST_TTL = 7 * 24 * 3600; // static hotel lists: 1 week
const RATE_TTL = 30 * 60; // prices: 30 min
const SAMPLE_RATE_TTL = 6 * 3600; // indicative "from" prices when no dates are set

// A typical 1-night stay ~2 weeks out, used for "from" prices before the user picks dates
function sampleDates() {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 14);
  const checkin = d.toISOString().slice(0, 10);
  d.setUTCDate(d.getUTCDate() + 1);
  return { checkin, checkout: d.toISOString().slice(0, 10) };
}
const DAY = 86400000;

const validDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(new Date(s));

function nightsBetween(a, b) {
  return Math.round((new Date(b) - new Date(a)) / DAY);
}

// Booking-site deep links so you can compare or book outside the app (Airbnb has no public API)
export function externalLinks({ name, region, checkin, checkout, adults = 2, rooms = 1 }) {
  const e = encodeURIComponent;
  const q = [name, region].filter(Boolean).join(' ');
  const hasDates = checkin && checkout;
  return {
    booking: `https://www.booking.com/searchresults.html?ss=${e(q)}${hasDates ? `&checkin=${checkin}&checkout=${checkout}` : ''}&group_adults=${adults}&no_rooms=${rooms}`,
    google: `https://www.google.com/travel/search?q=${e(q)}${hasDates ? `&checkin=${checkin}&checkout=${checkout}` : ''}`,
    airbnb: `https://www.airbnb.co.in/s/${e(name ? region || name : q)}/homes?adults=${adults}${hasDates ? `&checkin=${checkin}&checkout=${checkout}` : ''}`,
    maps: `https://www.google.com/maps/search/?api=1&query=${e(q)}`,
  };
}

const PLACE_TTL = 30 * 24 * 3600; // place coordinates barely change
const LODGING = ['lodging', 'hotel', 'resort_hotel', 'motel', 'hostel', 'bed_and_breakfast', 'guest_house', 'campground'];
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

// How far to search around a place, by what kind of place it is.
// The viewport is only a "good map view" (a beach gets ~30 km), so it's used for towns and regions only.
function autoRadius(place) {
  const is = (...ts) => place.types.some((t) => ts.includes(t));
  if (is(...LODGING)) return 1.5; // a specific hotel: show it and its neighbours
  if (is('airport')) return 5;
  if (is('neighborhood', 'sublocality', 'sublocality_level_1', 'sublocality_level_2', 'route', 'premise', 'street_address', 'postal_code')) return 2.5;
  const halfDiagonal = place.viewport ? kmBetween(place.viewport.ne, place.viewport.sw) / 2 : 0;
  if (is('locality', 'postal_town')) return Math.round(clamp(halfDiagonal * 0.7 || 8, 3, 20) * 10) / 10;
  if (is('administrative_area_level_1', 'administrative_area_level_2', 'administrative_area_level_3', 'country')) {
    return Math.round(clamp(halfDiagonal * 0.7 || 30, 10, 50) * 10) / 10;
  }
  return 2; // beaches, landmarks, attractions and other points
}

async function resolvePlace({ placeId, query }) {
  if (!placeId && query) {
    const hits = await cached(`places:${query.toLowerCase().trim()}`, 24 * 3600, () => searchPlaces(query.trim()));
    if (!hits.length) throw Object.assign(new Error(`Couldn't find "${query}". Try a nearby town or landmark.`), { status: 404 });
    placeId = hits[0].placeId;
  }
  return cached(`place:${placeId}`, PLACE_TTL, () => placeDetails(placeId));
}

// Resolve where to search into { ids, region, center, radiusKm }. Hotel lists are cached for a week.
async function propertyIdsFor({ area, placeId, query, radiusKm, city, countryCode = 'IN', mapCenter }) {
  let key, listQuery, region, center = null, radius = null, place = null;
  if (area) {
    const a = AREAS[area];
    if (!a) throw Object.assign(new Error('Unknown area'), { status: 400 });
    key = `hotels:area:${area}`;
    listQuery = { countryCode: a.countryCode, lat: a.lat, lng: a.lng, radiusKm: a.radiusKm };
    region = `${a.label}, ${a.region}`;
    center = { lat: a.lat, lng: a.lng };
    radius = a.radiusKm;
  } else if (mapCenter) {
    // "Search this area" from the map
    radius = clamp(Number(radiusKm) || 3, 1, 25);
    center = { lat: mapCenter.lat, lng: mapCenter.lng };
    key = `hotels:geo:${center.lat.toFixed(3)},${center.lng.toFixed(3)}:${radius}`;
    listQuery = { lat: center.lat, lng: center.lng, radiusKm: radius };
    region = 'this map area';
  } else if (placeId || query) {
    place = await resolvePlace({ placeId, query });
    radius = Number(radiusKm) > 0 ? clamp(Number(radiusKm), 1, 50) : autoRadius(place);
    center = { lat: place.lat, lng: place.lng };
    key = `hotels:geo:${place.lat.toFixed(4)},${place.lng.toFixed(4)}:${radius}`;
    listQuery = { countryCode: place.countryCode, lat: place.lat, lng: place.lng, radiusKm: radius };
    region = place.name;
  } else if (city) {
    // legacy: plain city name match
    key = `hotels:city:${countryCode}:${city.toLowerCase().trim()}`;
    listQuery = { countryCode, cityName: city.trim() };
    region = city;
  } else {
    throw Object.assign(new Error('Search for a place or pick an area'), { status: 400 });
  }

  const ids = await cached(key, LIST_TTL, async () => {
    const hotels = await listHotels(listQuery);
    if (hotels.length) {
      await Property.bulkWrite(
        hotels.map((h) => ({
          updateOne: {
            filter: { _id: h.id },
            update: {
              $set: {
                name: h.name,
                kind: guessKind(h.name, h.typeId),
                stars: h.stars,
                rating: h.rating,
                reviewCount: h.reviewCount,
                address: h.address,
                city: h.city,
                country: h.country,
                lat: h.lat,
                lng: h.lng,
                photo: h.photo,
                thumbnail: h.thumbnail,
                description: h.description,
                areas: areasFor(h.lat, h.lng),
              },
            },
            upsert: true,
          },
        })),
        { ordered: false }
      );
    }
    return hotels.map((h) => h.id);
  });
  return { ids, key, region, center, radiusKm: radius, place };
}

// GET /api/stays/places?q=vagator  ->  location suggestions for the search box
r.get('/places', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 3) return res.json({ places: [] });
    const places = await cached(`places:${q.toLowerCase()}`, 24 * 3600, () => searchPlaces(q.slice(0, 100)));
    res.json({ places });
  } catch (e) {
    next(e);
  }
});

r.get('/areas', (_req, res) => {
  res.json({
    enabled: liteEnabled(),
    sandbox: isSandbox(),
    areas: Object.entries(AREAS).map(([key, a]) => ({ key, label: a.label, region: a.region })),
  });
});

/*
POST /api/stays/search
{
  area?: "goa-all" | ..., city?: "Jaipur", countryCode?: "IN",
  checkin?: "2026-12-28", checkout?: "2027-01-02", adults?: 2, rooms?: 1, childAges?: [],
  filters?: { kinds?: [], minStars?: 0, minRating?: 0, minPerNight?: null, maxPerNight?: null, q?: "", onlyAvailable?: true },
  sort?: "recommended" | "price_asc" | "price_desc" | "rating" | "stars" | "reviews",
  page?: 1, pageSize?: 24
}
*/
r.post('/search', async (req, res, next) => {
  try {
    const {
      area,
      placeId,
      query,
      radiusKm,
      mapCenter: rawMapCenter,
      city,
      countryCode = 'IN',
      checkin,
      checkout,
      adults = 2,
      rooms = 1,
      childAges = [],
      filters = {},
      sort = 'recommended',
      page = 1,
      pageSize = 24,
    } = req.body || {};

    const datesSet = validDate(checkin) && validDate(checkout);
    if (datesSet) {
      const n = nightsBetween(checkin, checkout);
      if (n < 1) return res.status(400).json({ error: 'Check-out must be after check-in' });
      if (n > 30) return res.status(400).json({ error: 'Max 30 nights per search' });
      if (new Date(checkin) < new Date(new Date().toISOString().slice(0, 10))) {
        return res.status(400).json({ error: 'Check-in date is in the past' });
      }
    }

    const mlat = Number(rawMapCenter?.lat);
    const mlng = Number(rawMapCenter?.lng);
    const mapCenter = Number.isFinite(mlat) && Number.isFinite(mlng) && Math.abs(mlat) <= 90 && Math.abs(mlng) <= 180 ? { lat: mlat, lng: mlng } : null;
    const where = await propertyIdsFor({ area, placeId, query, radiusKm, city, countryCode, mapCenter });
    const { center } = where;
    let props = await Property.find({ _id: { $in: where.ids } }).lean();
    // Distance from the searched spot; drop anything the API returned outside the radius
    if (center) {
      props = props
        .map((p) => ({ ...p, distanceKm: p.lat != null ? kmBetween(center, { lat: p.lat, lng: p.lng }) : null }))
        .filter((p) => p.distanceKm == null || p.distanceKm <= where.radiusKm * 1.15);
    }
    const ids = props.map((p) => p._id);

    // Prices for every property in the area (batched + cached), so filters and sort-by-price cover all of them
    // No dates? Quote a sample 1-night stay two weeks out so every card still shows a "from" price.
    const sample = datesSet ? null : sampleDates();
    const rateIn = datesSet ? checkin : sample.checkin;
    const rateOut = datesSet ? checkout : sample.checkout;
    let prices = new Map();
    if (ids.length) {
      const rateKey = `rates:${where.key}:${rateIn}:${rateOut}:${adults}:${rooms}:${childAges.join('-')}`;
      const obj = await cached(rateKey, datesSet ? RATE_TTL : SAMPLE_RATE_TTL, async () =>
        Object.fromEntries(await minRates(ids, { checkin: rateIn, checkout: rateOut, adults, rooms, childAges }))
      );
      prices = new Map(Object.entries(obj));
    }
    const nights = nightsBetween(rateIn, rateOut);

    let list = props.map((p) => {
      const pr = prices.get(p._id);
      return {
        id: p._id,
        name: p.name,
        kind: p.kind,
        stars: p.stars,
        rating: p.rating,
        reviewCount: p.reviewCount,
        address: p.address,
        city: p.city,
        lat: p.lat,
        lng: p.lng,
        photo: p.thumbnail || p.photo,
        areas: p.areas,
        distanceKm: p.distanceKm != null ? Math.round(p.distanceKm * 10) / 10 : null,
        price: pr ? { total: Math.round(pr.total), perNight: Math.round(pr.total / nights), currency: pr.currency } : null,
      };
    });

    // ---- facets (before filters, so counts stay useful) ----
    const facets = { kinds: {}, priced: 0 };
    for (const h of list) {
      facets.kinds[h.kind] = (facets.kinds[h.kind] || 0) + 1;
      if (h.price) facets.priced++;
    }
    const perNightPrices = list.filter((h) => h.price).map((h) => h.price.perNight).sort((a, b) => a - b);
    facets.priceRange = perNightPrices.length
      ? { min: perNightPrices[0], max: perNightPrices[perNightPrices.length - 1], median: perNightPrices[Math.floor(perNightPrices.length / 2)] }
      : null;

    // ---- filters ----
    const { kinds = [], minStars = 0, minRating = 0, minPerNight = null, maxPerNight = null, q = '', onlyAvailable = true } = filters;
    const needle = q.toLowerCase().trim();
    list = list.filter(
      (h) =>
        (!kinds.length || kinds.includes(h.kind)) &&
        (!minStars || (h.stars || 0) >= minStars) &&
        (!minRating || (h.rating || 0) >= minRating) &&
        (!minPerNight || (h.price && h.price.perNight >= minPerNight)) &&
        (!maxPerNight || (h.price && h.price.perNight <= maxPerNight)) &&
        (!needle || `${h.name} ${h.address} ${h.city}`.toLowerCase().includes(needle)) &&
        (!datesSet || !onlyAvailable || h.price) // sample prices never hide anything
    );

    // ---- sort ----
    const score = (h) => (h.rating || 6) * Math.log10((h.reviewCount || 1) + 9) + (h.stars || 0) * 0.3 + (h.photo ? 0.5 : 0);
    const P = (h, dir) => (h.price ? h.price.perNight : dir > 0 ? Infinity : -Infinity);
    const sorters = {
      recommended: (a, b) => score(b) - score(a),
      price_asc: (a, b) => P(a, 1) - P(b, 1),
      price_desc: (a, b) => P(b, -1) - P(a, -1),
      rating: (a, b) => (b.rating || 0) - (a.rating || 0) || (b.reviewCount || 0) - (a.reviewCount || 0),
      reviews: (a, b) => (b.reviewCount || 0) - (a.reviewCount || 0),
      stars: (a, b) => (b.stars || 0) - (a.stars || 0) || score(b) - score(a),
      distance: (a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity),
    };
    list.sort(sorters[sort] || sorters.recommended);

    const size = Math.min(Math.max(Number(pageSize) || 24, 6), 60);
    const pages = Math.max(1, Math.ceil(list.length / size));
    const pg = Math.min(Math.max(Number(page) || 1, 1), pages);
    const region = where.region;

    res.json({
      region,
      center,
      radiusKm: where.radiusKm,
      place: where.place && { placeId: where.place.placeId, name: where.place.name },
      totalInArea: props.length,
      total: list.length,
      page: pg,
      pages,
      nights: datesSet ? nights : null,
      priced: datesSet,
      samplePrices: sample, // { checkin, checkout } when prices are indicative
      sandbox: isSandbox(),
      facets,
      hotels: list.slice((pg - 1) * size, pg * size).map((h) => ({
        ...h,
        links: externalLinks({ name: h.name, region, checkin, checkout, adults, rooms }),
      })),
      areaLinks: externalLinks({ region, name: '', checkin, checkout, adults, rooms }),
    });
  } catch (e) {
    next(e);
  }
});

// GET /api/stays/hotel/:id?checkin&checkout&adults&rooms  ->  full details + every room & rate
r.get('/hotel/:id', async (req, res, next) => {
  try {
    const { checkin, checkout, adults = 2, rooms = 1, region = '' } = req.query;
    const id = req.params.id;
    const datesSet = validDate(checkin) && validDate(checkout) && nightsBetween(checkin, checkout) > 0;

    const [details, roomRates] = await Promise.all([
      cached(`hotel:${id}`, LIST_TTL, () => hotelDetails(id)),
      datesSet
        ? cached(`hotelrates:${id}:${checkin}:${checkout}:${adults}:${rooms}`, RATE_TTL, () =>
            hotelRates(id, { checkin, checkout, adults, rooms })
          )
        : Promise.resolve(null),
    ]);
    const prop = await Property.findById(id).lean();
    const nights = datesSet ? nightsBetween(checkin, checkout) : null;

    res.json({
      hotel: {
        ...details,
        name: details.name || prop?.name,
        rating: details.rating ?? prop?.rating,
        reviewCount: details.reviewCount ?? prop?.reviewCount,
        kind: prop?.kind || guessKind(details.name),
        photos: details.photos?.length ? details.photos : [prop?.photo].filter(Boolean),
      },
      nights,
      sandbox: isSandbox(),
      rooms: roomRates?.map((r) => ({ ...r, perNight: Math.round(r.total / nights) })) ?? null,
      links: externalLinks({ name: details.name || prop?.name, region: region || prop?.city, checkin, checkout, adults, rooms }),
    });
  } catch (e) {
    next(e);
  }
});

export default r;
