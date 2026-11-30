// Preset areas searched by coordinates + radius (km). LiteAPI files Goa properties under many town names,
// so a geo search is far more complete than a single cityName query.
// Add more destinations here in the same shape.
export const AREAS = {
  'goa-all': { label: 'All of Goa', region: 'Goa', lat: 15.38, lng: 73.95, radiusKm: 55, countryCode: 'IN' },
  'goa-north-party': { label: 'Anjuna · Vagator · Assagao', region: 'Goa', lat: 15.59, lng: 73.75, radiusKm: 4, countryCode: 'IN' },
  'goa-baga': { label: 'Baga · Calangute · Arpora', region: 'Goa', lat: 15.55, lng: 73.765, radiusKm: 3.5, countryCode: 'IN' },
  'goa-candolim': { label: 'Candolim · Sinquerim', region: 'Goa', lat: 15.515, lng: 73.765, radiusKm: 3, countryCode: 'IN' },
  'goa-far-north': { label: 'Morjim · Ashvem · Mandrem · Arambol', region: 'Goa', lat: 15.66, lng: 73.715, radiusKm: 6, countryCode: 'IN' },
  'goa-panjim': { label: 'Panjim · Miramar · Dona Paula', region: 'Goa', lat: 15.48, lng: 73.82, radiusKm: 5, countryCode: 'IN' },
  'goa-colva': { label: 'Colva · Benaulim · Varca', region: 'Goa', lat: 15.25, lng: 73.925, radiusKm: 7, countryCode: 'IN' },
  'goa-palolem': { label: 'Palolem · Agonda · Patnem', region: 'Goa', lat: 15.0, lng: 74.03, radiusKm: 7, countryCode: 'IN' },
  'goa-cavelossim': { label: 'Cavelossim · Mobor', region: 'Goa', lat: 15.16, lng: 73.945, radiusKm: 4, countryCode: 'IN' },
};

export function kmBetween(a, b) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

// Which preset areas (other than the catch-all) a coordinate falls into
export function areasFor(lat, lng) {
  if (lat == null || lng == null) return [];
  return Object.entries(AREAS)
    .filter(([, a]) => kmBetween(a, { lat, lng }) <= a.radiusKm)
    .map(([k]) => k);
}

export function guessKind(name = '', typeId) {
  const n = name.toLowerCase();
  if (/hostel|backpacker|dorm/.test(n)) return 'hostel';
  if (/villa|bungalow/.test(n)) return 'villa';
  if (/apartment|suites?\b|studio|flat|residency|serviced/.test(n)) return 'apartment';
  if (/homestay|home stay|guest ?house|cottage|b&b|bed and breakfast|inn\b/.test(n)) return 'guesthouse';
  if (/resort|spa\b|beach club/.test(n)) return 'resort';
  return 'hotel';
}
