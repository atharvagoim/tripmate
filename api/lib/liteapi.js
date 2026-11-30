// LiteAPI (Nuitee Connect) client: hotel lists, live rates, hotel details.
// Docs: https://docs.liteapi.travel  ·  Get a sandbox key free from the dashboard.
const BASE = 'https://api.liteapi.travel/v3.0';

export const liteEnabled = () => Boolean(process.env.LITEAPI_KEY);
export const isSandbox = () => (process.env.LITEAPI_KEY || '').startsWith('sand');

function err(message, status = 502) {
  return Object.assign(new Error(message), { status });
}

async function call(path, { method = 'GET', body, timeoutMs = 25000 } = {}) {
  if (!liteEnabled()) throw err('Hotel search is not configured. Add LITEAPI_KEY to the server .env', 503);
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(BASE + path, {
      method,
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'X-API-Key': process.env.LITEAPI_KEY,
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      // "no availability" comes back as an error on some endpoints; treat as empty
      if (res.status === 404 || data?.error?.code === 2001) return { data: [] };
      throw err(data?.error?.message || `Hotel API error (${res.status})`, res.status === 401 ? 503 : 502);
    }
    return data;
  } catch (e) {
    if (e.name === 'AbortError') throw err('Hotel API timed out, try again', 504);
    throw e;
  } finally {
    clearTimeout(t);
  }
}

const stripHtml = (s = '') => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

// ---------- Static content ----------
// Pages through /data/hotels until exhausted (or `max` reached).
export async function listHotels({ countryCode, cityName, lat, lng, radiusKm }, max = 2500) {
  const out = [];
  const limit = Math.min(1000, max);
  for (let offset = 0; offset < max; offset += limit) {
    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (countryCode) params.set('countryCode', countryCode);
    if (cityName) params.set('cityName', cityName);
    if (lat != null && lng != null) {
      params.set('latitude', String(lat));
      params.set('longitude', String(lng));
      params.set('radius', String(Math.max(1000, Math.round(radiusKm * 1000)))); // metres, API minimum is 1000
    }
    const res = await call(`/data/hotels?${params}`);
    const batch = res.data || [];
    out.push(...batch);
    if (batch.length < limit) break;
  }
  return out.map((h) => ({
    id: h.id,
    name: h.name,
    stars: Number(h.stars) || null,
    rating: Number(h.rating) || null,
    reviewCount: Number(h.reviewCount) || null,
    address: h.address || '',
    city: h.city || '',
    country: h.country || countryCode,
    lat: h.latitude ?? null,
    lng: h.longitude ?? null,
    photo: h.main_photo || h.thumbnail || '',
    thumbnail: h.thumbnail || h.main_photo || '',
    description: stripHtml(h.hotelDescription || '').slice(0, 400),
    typeId: h.hotelTypeId ?? null,
  }));
}

// ---------- Places (location autocomplete) ----------
// Suggestions for a typed location: areas, cities, landmarks, airports, hotels.
export async function searchPlaces(textQuery, { language = 'en' } = {}) {
  const params = new URLSearchParams({ textQuery, language });
  const res = await call(`/data/places?${params}`, { timeoutMs: 10000 });
  return (res.data || []).slice(0, 8).map((p) => ({
    placeId: p.placeId,
    name: p.displayName,
    address: p.formattedAddress || '',
    types: p.types || [],
  }));
}

// Exact centre, bounds and country of a place
export async function placeDetails(placeId) {
  const res = await call(`/data/places/${encodeURIComponent(placeId)}`, { timeoutMs: 10000 });
  const p = res.data || {};
  if (!p.location) throw err('Could not find that place, try another search', 400);
  const country = (p.addressComponents || []).find((c) => c.types?.includes('country'));
  return {
    placeId,
    name: p.displayName,
    lat: p.location.latitude,
    lng: p.location.longitude,
    viewport: p.viewport
      ? { ne: { lat: p.viewport.high.latitude, lng: p.viewport.high.longitude }, sw: { lat: p.viewport.low.latitude, lng: p.viewport.low.longitude } }
      : null,
    countryCode: country?.shortText || null,
    types: p.types || [],
  };
}

export async function hotelDetails(hotelId) {
  const res = await call(`/data/hotel?hotelId=${encodeURIComponent(hotelId)}`);
  const h = res.data || {};
  return {
    id: h.id || hotelId,
    name: h.name,
    description: stripHtml(h.hotelDescription || ''),
    importantInfo: stripHtml(h.hotelImportantInformation || ''),
    address: h.address,
    city: h.city,
    lat: h.location?.latitude ?? h.latitude ?? null,
    lng: h.location?.longitude ?? h.longitude ?? null,
    stars: Number(h.starRating ?? h.stars) || null,
    rating: Number(h.rating) || null,
    reviewCount: Number(h.reviewCount) || null,
    checkin: h.checkinCheckoutTimes?.checkin || h.checkinCheckoutTimes?.checkin_start || '',
    checkout: h.checkinCheckoutTimes?.checkout || '',
    photos: (h.hotelImages || [])
      .map((i) => i.urlHd || i.url)
      .filter(Boolean)
      .slice(0, 20),
    facilities: (h.hotelFacilities || h.facilities?.map((f) => f.name) || []).filter(Boolean).slice(0, 40),
    policies: (h.policies || []).map((p) => ({ name: p.name, text: stripHtml(p.description || '') })).slice(0, 8),
  };
}

// ---------- Rates ----------
function occupancies(adults = 2, rooms = 1, childAges = []) {
  rooms = Math.max(1, Math.min(Number(rooms) || 1, 8));
  adults = Math.max(rooms, Number(adults) || 2);
  const per = Math.floor(adults / rooms);
  let extra = adults % rooms;
  return Array.from({ length: rooms }, (_, i) => ({
    adults: per + (extra-- > 0 ? 1 : 0),
    children: i === 0 ? childAges.map(Number).filter((n) => n >= 0 && n < 18) : [],
  }));
}

const amountOf = (x) => {
  if (x == null) return null;
  if (typeof x === 'number') return x;
  if (Array.isArray(x)) return amountOf(x[0]);
  if (typeof x === 'object') return amountOf(x.amount ?? x.total ?? x.price);
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
};
const currencyOf = (x) => (Array.isArray(x) ? x[0]?.currency : x?.currency);

function baseBody({ checkin, checkout, adults, rooms, childAges }) {
  return {
    checkin,
    checkout,
    currency: process.env.HOTEL_CURRENCY || 'INR',
    guestNationality: process.env.GUEST_NATIONALITY || 'IN',
    occupancies: occupancies(adults, rooms, childAges),
  };
}

function chunk(arr, n) {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

async function pool(items, size, fn) {
  const results = [];
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        results[idx] = await fn(items[idx]).catch((e) => {
          console.warn('rates batch failed:', e.message);
          return [];
        });
      }
    })
  );
  return results.flat();
}

// Cheapest stay price for each hotel id: Map<hotelId, {total, currency, refundable}>
export async function minRates(hotelIds, query) {
  const body = baseBody(query);
  const prices = new Map();

  // 1) /hotels/min-rates (light, made for listing pages)
  const minRows = await pool(chunk(hotelIds, 200), 4, async (ids) => {
    const res = await call('/hotels/min-rates', { method: 'POST', body: { ...body, hotelIds: ids } });
    return res.data || [];
  });
  for (const r of minRows) {
    const total = amountOf(r.price ?? r.minRate ?? r.offerRetailRate ?? r.retailRate?.total);
    if (r.hotelId && total) prices.set(r.hotelId, { total, currency: currencyOf(r.offerRetailRate) || r.currency || body.currency });
  }

  // 2) Fallback to full rates for anything min-rates didn't price
  const missing = hotelIds.filter((id) => !prices.has(id));
  if (missing.length && prices.size === 0) {
    const fullRows = await pool(chunk(missing, 100), 4, async (ids) => {
      const res = await call('/hotels/rates', { method: 'POST', body: { ...body, hotelIds: ids }, timeoutMs: 40000 });
      return res.data || [];
    });
    for (const h of fullRows) {
      const rooms = normaliseRooms(h);
      if (rooms.length) prices.set(h.hotelId, { total: rooms[0].total, currency: rooms[0].currency, refundable: rooms.some((r) => r.refundable) });
    }
  }
  return prices;
}

function normaliseRooms(hotel) {
  const rooms = [];
  for (const rt of hotel?.roomTypes || []) {
    for (const rate of rt.rates || []) {
      const total = amountOf(rate.retailRate?.total) ?? amountOf(rt.offerRetailRate);
      if (!total) continue;
      const taxes = (rate.retailRate?.taxesAndFees || []).map((t) => ({
        included: Boolean(t.included),
        description: t.description || 'Taxes & fees',
        amount: amountOf(t.amount ?? t),
        currency: t.currency,
      }));
      const cancel = rate.cancellationPolicies || {};
      const firstPenalty = (cancel.cancelPolicyInfos || [])
        .map((c) => c.cancelTime)
        .filter(Boolean)
        .sort()[0];
      rooms.push({
        offerId: rt.offerId,
        rateId: rate.rateId,
        name: rate.name || 'Room',
        maxOccupancy: rate.maxOccupancy || null,
        board: rate.boardName || rate.boardType || 'Room only',
        total,
        currency: currencyOf(rate.retailRate?.total) || currencyOf(rt.offerRetailRate) || 'INR',
        msp: amountOf(rate.retailRate?.suggestedSellingPrice ?? rate.retailRate?.msp),
        refundable: cancel.refundableTag === 'RFN',
        freeCancelUntil: cancel.refundableTag === 'RFN' ? firstPenalty || null : null,
        taxesNotIncluded: taxes.filter((t) => !t.included && t.amount),
        remarks: (cancel.hotelRemarks || []).map(stripHtml).filter(Boolean).slice(0, 3),
      });
    }
  }
  return rooms.sort((a, b) => a.total - b.total);
}

export async function hotelRates(hotelId, query) {
  const res = await call('/hotels/rates', {
    method: 'POST',
    body: { ...baseBody(query), hotelIds: [hotelId] },
    timeoutMs: 40000,
  });
  const hotel = (res.data || []).find((h) => h.hotelId === hotelId) || (res.data || [])[0];
  return normaliseRooms(hotel);
}
