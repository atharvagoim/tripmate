// Destination photos for trip cards and the trip header.
// Free, no API key: searches Wikipedia for the place and uses a real photo from the top article
// (skipping maps, flags and logos). Images are hosted on Wikimedia Commons, so we return a credit link.
//
// Wikimedia rate-limits anonymous API clients, so: 1–2 requests per place, one request per second,
// back off when told to (Retry-After), and cache results in Mongo (found: 30 days, none: 3 days).
import { Router } from 'express';
import { requireAuth } from './auth.js';
import mongoose from 'mongoose';
import { Cache, Trip } from './db.js';
import { askJson } from './lib/ai.js';
import { decrypt } from './lib/crypto.js';

const r = Router();
r.use(requireAuth);

const WIKI = 'https://en.wikipedia.org/w/api.php';
// Wikimedia asks automated clients to identify themselves; keep it generic (no user details)
const HEADERS = { 'User-Agent': 'TripMate/1.0 (self-hosted trip planner)', Accept: 'application/json' };
const NOT_A_PHOTO = /\b(maps?|locator|location|flag|logo|seal|emblem|coat of arms|icon|symbol|signature|diagram|chart|graph|population|climate)\b|\.(svg|gif|tiff?|png)$/i;
const WIDTH = 1200;
const GAP_MS = 1000;
const DAY = 24 * 3600 * 1000;

// Wikipedia answers with spaces where file names have underscores
const norm = (t) => t.replace(/_/g, ' ');
const temporary = (msg) => Object.assign(new Error(msg), { temporary: true });

// One request at a time, a second apart; pause everything after a 429
let queue = Promise.resolve();
let pausedUntil = 0;
function wiki(params) {
  const run = queue.then(async () => {
    if (Date.now() < pausedUntil) throw temporary('Wikipedia asked us to slow down');
    const url = `${WIKI}?${new URLSearchParams({ format: 'json', formatversion: '2', ...params })}`;
    const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
    if (res.status === 429) {
      pausedUntil = Date.now() + (Number(res.headers.get('retry-after')) || 60) * 1000;
      throw temporary('Wikipedia rate limit');
    }
    if (res.status >= 500) throw temporary(`Wikipedia ${res.status}`);
    if (!res.ok) throw new Error(`Wikipedia ${res.status}`);
    return res.json();
  });
  queue = run.catch(() => {}).then(() => new Promise((ok) => setTimeout(ok, GAP_MS)));
  return run;
}

const words = (t) => new Set(t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3));
const relevant = (q, title) => {
  const want = words(q);
  return [...words(title)].some((w) => want.has(w));
};

const fileLink = (name) => `https://en.wikipedia.org/wiki/File:${encodeURIComponent(name.replace(/ /g, '_'))}`;

export async function findPhoto(q) {
  // 1. Search, and get each top article's lead image and photo list in the same request
  const d = await wiki({
    action: 'query',
    generator: 'search',
    gsrsearch: q,
    gsrlimit: '3',
    prop: 'pageimages|images',
    piprop: 'thumbnail|name',
    pithumbsize: String(WIDTH),
    imlimit: 'max',
  });
  const pages = (d.query?.pages || []).sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).filter((p) => relevant(q, p.title));
  if (!pages.length) return null;

  // The lead image, when it's a photo (for towns and cities it usually is)
  for (const p of pages) {
    const t = p.thumbnail;
    if (t && p.pageimage && t.width >= 400 && !NOT_A_PHOTO.test(norm(p.pageimage))) {
      return { url: t.source, credit: fileLink(p.pageimage), landscape: t.width >= t.height, title: p.title };
    }
  }

  // 2. Otherwise (regions often lead with a map) take the first photo in the top article
  const top = pages[0];
  const files = (top.images || []).map((im) => norm(im.title)).filter((t) => /\.jpe?g$/i.test(t) && !NOT_A_PHOTO.test(t)).slice(0, 8);
  if (!files.length) return null;
  const info = await wiki({ action: 'query', prop: 'imageinfo', iiprop: 'url|size', iiurlwidth: String(WIDTH), titles: files.join('|') });
  const byTitle = new Map((info.query?.pages || []).map((p) => [p.title, p.imageinfo?.[0]]));
  const photos = files
    .map((f) => ({ f, i: byTitle.get(f) }))
    .filter(({ i }) => i?.thumburl && i.thumbwidth >= 400)
    .map(({ f, i }) => ({ url: i.thumburl, credit: i.descriptionurl || fileLink(f.replace(/^File:/, '')), landscape: i.thumbwidth >= i.thumbheight, title: top.title }));
  return photos.find((p) => p.landscape) || photos[0] || null;
}

// One place, cached in Mongo. Throws { temporary } when Wikipedia is busy (nothing cached then).
async function cachedPhoto(q) {
  const key = `photo4:${q.toLowerCase()}`;
  const hit = await Cache.findOne({ key, expiresAt: { $gt: new Date() } }).lean();
  if (hit) return hit.value;
  const photo = await findPhoto(q);
  const ttl = photo ? 30 * DAY : 3 * DAY;
  await Cache.updateOne({ key }, { key, value: photo, expiresAt: new Date(Date.now() + ttl) }, { upsert: true });
  return photo;
}

// "House Nr. 275, Dhavalkhajan, Agonda, Goa, India" + city "Agonda" -> "Agonda, Goa"
const COUNTRY = /^(india|usa|united states|uk|united kingdom)$/i;
function stayPlace(s) {
  const city = (s.city || '').trim();
  const parts = (decrypt(s.address) || '').split(',').map((p) => p.trim()).filter((p) => p && !/\d/.test(p) && !COUNTRY.test(p));
  const i = parts.findIndex((p) => p.toLowerCase() === city.toLowerCase());
  if (city && i >= 0 && parts[i + 1]) return `${city}, ${parts[i + 1]}`;
  if (city) return city;
  return parts.slice(-2).join(', ');
}

// Places to try for a trip's photo, most specific first: where you're staying ("Agonda, Goa"),
// the destination with the trip name ("South" + "Goa" -> "South Goa"), then each name alone.
export function tripPlaces(t) {
  const dest = (t.destination || '').trim();
  const title = (t.title || '').trim();
  const out = (t.stays || []).map(stayPlace);
  if (dest && title && !dest.toLowerCase().includes(title.toLowerCase()) && !title.toLowerCase().includes(dest.toLowerCase())) {
    out.push(`${dest} ${title}`, `${title} ${dest}`);
  }
  out.push(dest, title);
  const seen = new Set();
  return out.filter((q) => q && !seen.has(q.toLowerCase()) && seen.add(q.toLowerCase())).slice(0, 5);
}

r.get('/photo', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim().slice(0, 120);
    if (!q) return res.status(400).json({ error: 'q is required' });
    let photo;
    try {
      photo = await cachedPhoto(q);
    } catch (e) {
      // Rate limit / outage: answer "none for now" without caching, so a later visit tries again
      if (e.temporary) return res.set('Cache-Control', 'no-store').json({ photo: null, retry: true });
      throw e;
    }
    res.set('Cache-Control', 'private, max-age=86400');
    res.json({ photo });
  } catch (e) {
    next(e);
  }
});

// ---- Illustrated scenes (public/scenes/*.webp) -------------------------------------------
// Each trip gets one of our drawings, picked by what kind of place it is: the AI names the scene
// (it knows Manali is mountains and Goa is beaches); if that fails, words in the place names decide.
const SCENES = [
  ['beach', /\b(beach(es)?|coast(al|line)?|seaside|surf(ing)?|island|shore)\b/g],
  ['snow', /\b(ski(ing)?|snow(y|fall)?|glaciers?|winter sports)\b/g],
  ['mountains', /\b(mountains?|mountainous|himalaya\w*|hill stations?|peaks?|valleys?|trek\w*|alps|alpine|ranges?)\b/g],
  ['desert', /\b(deserts?|dunes?|thar|sahara|arid|oasis)\b/g],
  ['waterfall', /\b(waterfalls?|cascades?)\b/g],
  ['lake', /\b(lakes?|backwaters?|houseboats?|lagoons?|rivers?)\b/g],
  ['forest', /\b(forests?|jungles?|national parks?|wildlife|tiger reserve|rainforests?|sanctuary)\b/g],
  ['japan', /\b(japan|japanese|ryokan|onsen)\b/g],
  ['japancity', /\b(shibuya|shinjuku|akihabara)\b/g],
  ['rajasthan', /\b(rajasthan\w*|rajput|havelis?|maharajas?|mughal)\b/g],
  ['middleeast', /\b(middle east\w*|arabian?|souks?|medinas?|kasbahs?|bedouin)\b/g],
  ['seasia', /\b(south ?east asia\w*|island hopping|longtail)\b/g],
  ['indiacity', /\b(indian metro|metro city|bazaars?)\b/g],
  ['indiantown', /\b(tier[- ]?(2|3|two|three)|small towns?|mofussil)\b/g],
  ['american', /\b(usa|u\.s\.a?|united states|(?<!(?:south|latin|central) )america|american)\b/g],
  ['europe', /\b(old towns?|cobbled|cobblestones?|piazzas?|medieval|european|renaissance|canals? of)\b/g],
  ['heritage', /\b(temples?|shrines?|forts?|palaces?|heritage|ancient|pilgrim\w*|monuments?|ruins|unesco|mosques?|cathedral)\b/g],
  ['city', /\b(metropoli\w*|capital|largest city|megacity|financial|skyscrapers?|urban|cosmopolitan)\b/g],
  ['countryside', /\b(villages?|rural|farms?|farmland|vineyards?|tea (gardens?|estates?)|plantations?|meadows?|pastoral)\b/g],
];
// Drawings we have; a scene without its own drawing borrows one (no waterfall drawing yet)
const SCENE_IMAGE = { waterfall: 'forest', japancity: 'american', indiacity: 'indiantown' };
const DEFAULT_SCENE = 'countryside';
// Where each drawing's subject sits (vertical %), so wide crops like the trip header show it
const SCENE_FOCUS = { rajasthan: 55, middleeast: 55, seasia: 50, indiacity: 55, japan: 50, indiantown: 55, american: 55, europe: 50, beach: 66, mountains: 48, snow: 50, city: 52, heritage: 45, desert: 48, lake: 50, forest: 50, countryside: 38 };
const DARK_SCENES = new Set(['city']); // the city drawing is a night skyline: light text on top

export function sceneFromText(text) {
  let best = null;
  for (const [scene, re] of SCENES) {
    const n = (text.toLowerCase().match(re) || []).length;
    if (n && (!best || n > best.n)) best = { scene, n };
  }
  return best?.scene || null;
}

const SCENE_IDS = SCENES.map(([id]) => id);

// Popular destinations we know the answer for: instant, always the same, and still right when the AI
// is busy. Matched as whole words in the destination / stay city / trip name. Display name first.
const KNOWN = {
  beach: ['Goa', 'Agonda', 'Palolem', 'Calangute', 'Baga', 'Anjuna', 'Vagator', 'Arambol', 'Morjim', 'Varkala', 'Kovalam', 'Gokarna', 'Pondicherry', 'Puducherry', 'Andaman', 'Andamans', 'Havelock', 'Neil Island', 'Port Blair', 'Lakshadweep', 'Diu', 'Alibaug', 'Tarkarli', 'Digha', 'Puri', 'Bali', 'Maldives', 'Mauritius', 'Seychelles', 'Zanzibar', 'Cancun', 'Hawaii', 'Maui', 'Mykonos', 'Ibiza', 'Bora Bora', 'Fiji'],
  snow: ['Gulmarg', 'Auli', 'Solang', 'Sonamarg', 'Zermatt', 'Switzerland', 'Swiss Alps', 'Interlaken', 'Lapland', 'Aspen', 'Niseko', 'Chamonix', 'St Moritz', 'Iceland', 'Antarctica'],
  mountains: ['Manali', 'Ladakh', 'Leh', 'Spiti', 'Kasol', 'Shimla', 'Kufri', 'Mussoorie', 'Nainital', 'Darjeeling', 'Gangtok', 'Sikkim', 'Mcleodganj', 'McLeod Ganj', 'Dharamshala', 'Dalhousie', 'Kasauli', 'Ooty', 'Kodaikanal', 'Mahabaleshwar', 'Matheran', 'Lonavala', 'Rishikesh', 'Uttarakhand', 'Himachal', 'Tawang', 'Pahalgam', 'Kashmir', 'Kedarnath', 'Shillong', 'Meghalaya', 'Nepal', 'Kathmandu', 'Pokhara', 'Bhutan', 'Thimphu', 'Paro', 'Everest', 'Patagonia', 'Dolomites', 'Banff', 'Kasar Devi', 'Chopta', 'Tirthan'],
  heritage: ['Varanasi', 'Banaras', 'Hampi', 'Khajuraho', 'Amritsar', 'Mysore', 'Mysuru', 'Madurai', 'Bodh Gaya', 'Ayodhya', 'Mathura', 'Vrindavan', 'Haridwar', 'Ujjain', 'Tirupati', 'Konark', 'Mahabalipuram', 'Angkor', 'Siem Reap', 'Machu Picchu', 'South America', 'Latin America', 'Central America', 'Peru', 'Mexico'],
  japan: ['Japan', 'Kyoto', 'Nara', 'Hokkaido', 'Sapporo', 'Hakone', 'Takayama', 'Shirakawa-go', 'Shirakawago', 'Kanazawa', 'Nikko', 'Fuji', 'Mount Fuji', 'Kawaguchiko', 'Hiroshima', 'Miyajima', 'Nagano', 'Kyushu', 'Kumano'],
  japancity: ['Tokyo', 'Osaka', 'Shibuya', 'Shinjuku', 'Akihabara', 'Yokohama', 'Nagoya', 'Kobe'],
  indiantown: ['Lucknow', 'Indore', 'Bhopal', 'Nagpur', 'Surat', 'Vadodara', 'Baroda', 'Rajkot', 'Kochi', 'Cochin', 'Fort Kochi', 'Mangalore', 'Mangaluru', 'Udupi', 'Coimbatore', 'Trichy', 'Tiruchirappalli', 'Thanjavur', 'Tanjore', 'Kumbakonam', 'Vellore', 'Salem', 'Erode', 'Tirunelveli', 'Hubli', 'Dharwad', 'Belgaum', 'Belagavi', 'Kolhapur', 'Nanded', 'Solapur', 'Raipur', 'Ranchi', 'Jamshedpur', 'Patna', 'Guwahati', 'Bhubaneswar', 'Cuttack', 'Visakhapatnam', 'Vizag', 'Vijayawada', 'Guntur', 'Warangal', 'Jabalpur', 'Kanpur', 'Meerut', 'Ludhiana', 'Jalandhar', 'Jammu', 'Siliguri', 'Kozhikode', 'Calicut', 'Thrissur', 'Palakkad', 'Kannur', 'Davangere', 'Shimoga', 'Shivamogga', 'Mysore city', 'Dehradun', 'Bareilly', 'Aligarh', 'Gorakhpur', 'Dhanbad', 'Bilaspur', 'Nellore', 'Kurnool', 'Tirupur', 'Karaikudi', 'Chettinad'],
  american: ['USA', 'United States', 'America', 'New York', 'NYC', 'Manhattan', 'Brooklyn', 'Las Vegas', 'Vegas', 'Los Angeles', 'Hollywood', 'San Francisco', 'Chicago', 'Miami', 'Boston', 'Seattle', 'Washington DC', 'Orlando', 'San Diego', 'Austin', 'Houston', 'Dallas', 'Atlanta', 'New Orleans', 'Philadelphia', 'Nashville', 'California', 'Texas', 'Florida'],
  europe: ['Europe', 'Italy', 'Rome', 'Florence', 'Venice', 'Milan', 'Naples', 'Amalfi', 'Greece', 'Athens', 'Prague', 'Paris', 'France', 'Nice', 'Barcelona', 'Seville', 'Spain', 'Portugal', 'Lisbon', 'Porto', 'Vienna', 'Austria', 'Salzburg', 'Budapest', 'Bruges', 'Belgium', 'Brussels', 'Edinburgh', 'Scotland', 'Dubrovnik', 'Croatia', 'Krakow', 'Poland', 'Copenhagen', 'Stockholm', 'Munich', 'Germany', 'Netherlands', 'Amsterdam', 'Rothenburg', 'Colmar', 'Tallinn', 'Riga', 'Malta', 'Valletta'],
  rajasthan: ['Rajasthan', 'Jaipur', 'Pink City', 'Jodhpur', 'Udaipur', 'Agra', 'Taj Mahal', 'Fatehpur Sikri', 'Bikaner', 'Chittorgarh', 'Chittor', 'Pushkar', 'Ajmer', 'Bundi', 'Kumbhalgarh', 'Shekhawati', 'Mandawa', 'Neemrana', 'Alwar', 'Gwalior', 'Orchha', 'Mount Abu', 'Kota'],
  middleeast: ['Middle East', 'Oman', 'Muscat', 'Jordan', 'Petra', 'Wadi Rum', 'Egypt', 'Cairo', 'Luxor', 'Aswan', 'Giza', 'Morocco', 'Marrakech', 'Marrakesh', 'Fes', 'Fez', 'Chefchaouen', 'Merzouga', 'Istanbul', 'Turkey', 'Cappadocia', 'Saudi Arabia', 'AlUla', 'Jerusalem', 'Israel', 'Iran', 'Isfahan', 'Uzbekistan', 'Samarkand', 'Bukhara', 'Tunisia'],
  seasia: ['Thailand', 'Phuket', 'Krabi', 'Ao Nang', 'Railay', 'Phi Phi', 'Koh Samui', 'Koh Phangan', 'Koh Tao', 'Koh Lanta', 'Pattaya', 'Vietnam', 'Halong Bay', 'Ha Long', 'Ninh Binh', 'Hoi An', 'Da Nang', 'Phong Nha', 'Philippines', 'Palawan', 'El Nido', 'Coron', 'Boracay', 'Cebu', 'Langkawi', 'Malaysia', 'Laos', 'Luang Prabang', 'Myanmar'],
  indiacity: ['Delhi', 'New Delhi', 'Old Delhi', 'Mumbai', 'Bombay', 'Bangalore', 'Bengaluru', 'Hyderabad', 'Secunderabad', 'Chennai', 'Madras', 'Kolkata', 'Calcutta', 'Pune', 'Gurgaon', 'Gurugram', 'Noida', 'Ghaziabad', 'Faridabad', 'Navi Mumbai', 'Thane', 'Ahmedabad', 'Chandigarh'],
  city: ['Dubai', 'Singapore', 'Hong Kong', 'Seoul', 'London', 'Bangkok', 'Kuala Lumpur', 'Shanghai', 'Beijing', 'Sydney', 'Melbourne', 'Toronto', 'Berlin', 'Madrid', 'Doha', 'Abu Dhabi', 'Taipei', 'Manila', 'Jakarta'],
  desert: ['Jaisalmer', 'Rann of Kutch', 'Kutch', 'Sam Sand Dunes', 'Sahara', 'Atacama'],
  lake: ['Kerala', 'Alleppey', 'Alappuzha', 'Kumarakom', 'Srinagar', 'Dal Lake', 'Bhimtal', 'Loktak', 'Lake Como', 'Como', 'Lake Tahoe', 'Hallstatt', 'Bled', 'Lucerne'],
  forest: ['Jim Corbett', 'Corbett', 'Ranthambore', 'Kabini', 'Bandhavgarh', 'Kanha', 'Kaziranga', 'Sundarbans', 'Wayanad', 'Thekkady', 'Periyar', 'Gir', 'Pench', 'Tadoba', 'Silent Valley', 'Amazon', 'Borneo', 'Costa Rica', 'Masai Mara', 'Serengeti'],
  countryside: ['Coorg', 'Kodagu', 'Munnar', 'Chikmagalur', 'Chikkamagaluru', 'Sakleshpur', 'Nashik', 'Tuscany', 'Provence', 'Napa', 'Cotswolds', 'Bordeaux', 'Assam tea', 'Majuli', 'Ziro'],
  waterfall: ['Dudhsagar', 'Athirappilly', 'Jog Falls', 'Niagara', 'Cherrapunji', 'Sohra', 'Iguazu', 'Victoria Falls', 'Plitvice'],
};
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const KNOWN_LIST = Object.entries(KNOWN)
  .flatMap(([scene, names]) => names.map((name) => ({ scene, name, re: new RegExp(`(^|[^a-z])${escapeRe(name.toLowerCase())}($|[^a-z])`) })))
  .sort((a, b) => b.name.length - a.name.length); // "New Delhi" before "Delhi"
// { scene, name } if the text names known places that all agree; null if none or they disagree
export function knownScene(text) {
  const t = ` ${String(text || '').toLowerCase()} `;
  const hits = [];
  let rest = t;
  for (const k of KNOWN_LIST) {
    if (k.re.test(rest)) {
      hits.push(k);
      rest = rest.replace(k.re, ' '); // so "Delhi" doesn't also match inside "New Delhi"
    }
  }
  if (!hits.length) return null;
  const scenes = new Set(hits.map((h) => h.scene));
  return scenes.size === 1 ? { scene: hits[0].scene, name: hits[0].name } : null;
}

// Shared guide for the AI, with worked examples so it judges places the same way every time
const SCENE_GUIDE = `Scenes: ${SCENE_IDS.join(', ')}.
beach = beaches, coast, islands. mountains = hills, hill stations, green peaks, Himalayan towns. snow = snowy peaks, skiing.
city = big modern cities, metros and capitals outside India (pick city for a metro even if it has old monuments).
rajasthan = Rajasthan and Mughal India: forts, palaces, havelis (Jaipur, Jodhpur, Udaipur, Agra).
middleeast = the Middle East and North Africa outside modern skyline cities: old towns, souks, desert forts (Oman, Jordan, Egypt, Morocco, Istanbul).
seasia = Southeast Asia: Thailand, Vietnam, the Philippines, Malaysia, Laos (islands, limestone bays, old towns). Big skyline cities like Bangkok or Singapore are city; Bali is beach.
indiacity = India's big metros: Delhi, Mumbai, Bangalore, Hyderabad, Chennai, Kolkata, Pune, Ahmedabad.
heritage = places travellers visit mainly for temples, forts, palaces, ruins or pilgrimage (Asia, Middle East, Africa, Latin America).
japan = Japan outside its big cities: villages, old towns, temples, Mount Fuji, Kyoto, Hokkaido.
japancity = Tokyo, Osaka and other big Japanese cities.
indiantown = smaller Indian cities and towns (tier 2 and 3) that aren't mainly a beach, hill, temple or wildlife destination.
american = cities in the USA (New York, Las Vegas, LA, Chicago, Miami...).
europe = European old towns and cities: cobbled streets, cafes, old buildings (Italy, Paris, Prague, Barcelona, Vienna...).
desert = sand, dunes. lake = lakes, rivers, backwaters. waterfall = famous falls. forest = jungles, national parks, wildlife safaris.
countryside = villages, farms, tea or coffee estates, wine country.
Examples: Goa -> beach; Manali -> mountains; Gulmarg -> snow; Delhi -> indiacity; Mumbai -> indiacity; Dubai -> city; Jaipur -> rajasthan; Agra -> rajasthan; Oman -> middleeast; Egypt -> middleeast; Thailand -> seasia; Vietnam -> seasia;
Varanasi -> heritage; Italy -> europe; Paris -> europe; Prague -> europe; London -> city; Kyoto -> japan; Tokyo -> japancity; Lucknow -> indiantown; Bangalore -> indiacity; Indore -> indiantown; New York -> american; Las Vegas -> american; Kerala -> lake; Udaipur -> rajasthan; Jaisalmer -> desert; Jim Corbett -> forest;
Munnar -> countryside; Coorg -> countryside; Dudhsagar -> waterfall; Switzerland -> snow; Bali -> beach; Ladakh -> mountains.
For a country or region, pick what most trips there are about. If there are several places, judge by the first (where they stay).`;

export async function aiScene(places) {
  const out = await askJson(
    'You classify travel destinations. JSON only.',
    `A group is travelling to: ${places.map((p) => `"${p}"`).join(', ')} (most specific first; the first is where they stay).
Pick the ONE scene that best shows what this place is famous for / what travellers go there for.
${SCENE_GUIDE}
Return {"scene": one of the scenes}`,
    { maxTokens: 200 }
  );
  return SCENE_IDS.includes(out?.scene) ? out.scene : null;
}

// The trip's scene, cached in Mongo by its places
async function cachedScene(places) {
  for (const p of places) {
    const k = knownScene(p);
    if (k) return k.scene;
  }
  const key = `scene8:${places.join('|').toLowerCase()}`;
  const hit = await Cache.findOne({ key, expiresAt: { $gt: new Date() } }).lean();
  if (hit) return hit.value;
  let scene = await aiScene(places).catch((e) => {
    console.warn('scene AI failed, using place-name words:', e.message);
    return undefined;
  });
  const fromAi = scene !== undefined;
  scene = scene || sceneFromText(places.join(' ')) || DEFAULT_SCENE;
  // Keep AI answers for 90 days; a fallback guess only for a day, so the AI gets another go
  await Cache.updateOne({ key }, { key, value: scene, expiresAt: new Date(Date.now() + (fromAi ? 90 : 1) * DAY) }, { upsert: true });
  return scene;
}

const sceneImage = (scene) => ({
  url: `/scenes/${SCENE_IMAGE[scene] || scene}.webp`,
  scene,
  dark: DARK_SCENES.has(SCENE_IMAGE[scene] || scene),
  focus: SCENE_FOCUS[SCENE_IMAGE[scene] || scene] ?? 50,
});

// Trip form: from what's typed so far, the place it's about and its cover scene.
// "Goa New Year" -> { destination: "Goa", scene: "beach" }. Cached per text, so retyping is free.
async function detect(title, destination) {
  const out = await askJson(
    'You read travel plans. JSON only.',
    `Trip name: "${title}"
Destination typed: "${destination}"
1. destination: the real place this trip goes to, as a short name a traveller would write ("Goa", "Manali", "Kyoto, Japan").
   Use the typed destination if there is one (just tidy it); otherwise find a place named in the trip name. null if no place is named.
2. scene: the ONE scene that best shows what that place is famous for. If no place is named, pick from the trip name's mood, or null.
${SCENE_GUIDE}
Return {"destination": string | null, "scene": string | null}`,
    { maxTokens: 300 }
  );
  const place = typeof out?.destination === 'string' && out.destination.trim() ? out.destination.trim().slice(0, 80) : null;
  return { destination: place, scene: SCENE_IDS.includes(out?.scene) ? out.scene : null };
}

r.post('/detect', async (req, res, next) => {
  try {
    const title = String(req.body?.title || '').trim().slice(0, 120);
    const destination = String(req.body?.destination || '').trim().slice(0, 120);
    if (!title && !destination) return res.json({ destination: null, scene: null });
    const known = destination ? knownScene(destination) : knownScene(title);
    if (known) return res.json({ destination: destination || known.name, scene: known.scene });
    const key = `detect7:${title.toLowerCase()}|${destination.toLowerCase()}`;
    const hit = await Cache.findOne({ key, expiresAt: { $gt: new Date() } }).lean();
    if (hit) return res.json(hit.value);
    let out;
    try {
      out = await detect(title, destination);
    } catch (e) {
      // AI busy: guess the scene from words in what was typed; don't cache the guess
      return res.json({ destination: null, scene: sceneFromText(`${destination} ${title}`), guess: true });
    }
    await Cache.updateOne({ key }, { key, value: out, expiresAt: new Date(Date.now() + 90 * DAY) }, { upsert: true });
    res.json(out);
  } catch (e) {
    next(e);
  }
});

// A trip's cover drawing: its saved cover, else one picked from its places (cached)
export const placesKey = (trip) => tripPlaces(trip).join('|').toLowerCase();
// The cover saved from the trip form is used while the trip's places are still what it was picked for
// Change the destination or add a stay elsewhere -> re-picked (older covers without coverFor are re-picked too).
const savedCover = (trip) => (SCENE_IDS.includes(trip.cover) && trip.coverFor === placesKey(trip) ? trip.cover : null);

export async function tripCover(trip) {
  const places = tripPlaces(trip);
  const scene = savedCover(trip) || (places.length ? await cachedScene(places).catch(() => DEFAULT_SCENE) : DEFAULT_SCENE);
  return sceneImage(scene);
}

// The picture for a trip: the scene of the first of its places we can classify
r.get('/trip/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Trip not found' });
    const trip = await Trip.findOne({ _id: req.params.id, $or: [{ user: req.userId }, { 'members.user': req.userId }] })
      .select('title destination cover coverFor stays.city stays.address')
      .lean();
    if (!trip) return res.status(404).json({ error: 'Trip not found' });
    const places = tripPlaces(trip);
    // The cover chosen in the trip form wins; older trips get one picked from their places
    const scene = savedCover(trip) || (places.length ? await cachedScene(places) : DEFAULT_SCENE);
    res.set('Cache-Control', 'private, no-cache').json({ photo: sceneImage(scene), place: places[0] || null });
  } catch (e) {
    next(e);
  }
});

export default r;
