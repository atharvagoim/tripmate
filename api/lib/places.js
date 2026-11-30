// Optional: verify AI suggestions against Google Places (New) Text Search.
const FIELDS = [
  'places.displayName',
  'places.formattedAddress',
  'places.rating',
  'places.userRatingCount',
  'places.googleMapsUri',
  'places.currentOpeningHours.openNow',
  'places.businessStatus',
  'places.location',
].join(',');

export const placesEnabled = () => Boolean(process.env.GOOGLE_PLACES_API_KEY);

async function lookup(query) {
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': process.env.GOOGLE_PLACES_API_KEY,
      'X-Goog-FieldMask': FIELDS,
    },
    body: JSON.stringify({ textQuery: query, maxResultCount: 1 }),
  });
  if (!res.ok) return null;
  const data = await res.json();
  return data.places?.[0] || null;
}

// Does the Google result actually look like the place the AI meant? (avoids verifying/hiding the wrong business)
const STOP = new Set(['the', 'a', 'an', 'and', 'of', 'by', 'at', 'cafe', 'bar', 'restaurant', 'club', 'shack']);
const norm = (x = '') => x.toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w && !STOP.has(w));
export function sameName(a, b) {
  const A = norm(a);
  const B = new Set(norm(b));
  if (!A.length || !B.size) return false;
  const hits = A.filter((w) => B.has(w)).length;
  // Most of the wanted name must appear, and the found name can't be mostly other words
  // ("Thalassa" must not match "Villa near Boilermaker and Thalassa")
  return hits / A.length >= 0.6 && hits / B.size >= 0.34;
}

export async function enrich(suggestions, city) {
  if (!placesEnabled()) return suggestions;
  return Promise.all(
    suggestions.map(async (s) => {
      // Events are time-bound; we only verify the venue if one is given
      const target = s.venue || s.name;
      const query = [target, s.area, city].filter(Boolean).join(', ');
      try {
        const p = await lookup(query);
        if (!p || !sameName(target, p.displayName?.text)) return { ...s, verified: false };
        if (p.businessStatus === 'CLOSED_PERMANENTLY') return { ...s, verified: false, closed: true };
        return {
          ...s,
          verified: true,
          temporarilyClosed: p.businessStatus === 'CLOSED_TEMPORARILY',
          address: p.formattedAddress,
          rating: p.rating ?? null,
          ratingCount: p.userRatingCount ?? null,
          openNow: p.currentOpeningHours?.openNow ?? null,
          mapsUrl: p.googleMapsUri || s.mapsUrl,
          lat: p.location?.latitude ?? null,
          lng: p.location?.longitude ?? null,
        };
      } catch {
        return s;
      }
    })
  );
}
