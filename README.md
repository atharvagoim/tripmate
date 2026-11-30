# 🌴 TripMate

TripMate is a vacation planner. Keep all your stays (hotels, Airbnbs, resorts) and travel (flights, trains, buses, car trips) in one timeline. Then get AI suggestions for things to do near where you're staying: beach shacks, cafes, restaurants, bars, parties, events, activities and more.

**Stack:** React 18 + Vite · Express · MongoDB (Mongoose) · JWT auth · Groq (gpt-oss-120b) · LiteAPI (hotel listings + live prices) · optional Google Places verification

## Features

- **Trips**: origin, destination, travellers, budget and "vibe" (the vibe shapes the suggestions)
- **Stays**: hotel / Airbnb / hostel / resort / villa, with dates, confirmation #, price, link and notes
- **Travel**: flight / train / bus / car / ferry, with times, carrier, flight or train no., PNR, seat, price and ticket link
- **Find stays**: every hotel, resort, hostel, villa, apartment and homestay in an area, from LiteAPI's 2M+ property inventory
  - Goa presets: All of Goa, Anjuna/Vagator, Baga/Calangute, Candolim, Morjim/Ashvem/Arambol, Panjim, Colva/Benaulim, Palolem/Agonda, Cavelossim. You can also search any other city
  - **Live prices** for your dates, guests and rooms: per night plus total, priced across *every* property in the area, so sort-by-price and max-price filters are complete
  - Filters by type, stars, guest rating, max price/night and name, plus "only show places with rooms available"
  - Property detail: photos, amenities, check-in/out times, policies and **every room type and rate** (board type, sleeps, refundable or not, free-cancellation deadline, taxes paid at the property, strike-through prices)
  - **+ Add to trip** turns a chosen rate into a stay on your timeline, with price and cancellation notes
  - Booking.com, Airbnb and Google Hotels deep links with your dates filled in (Airbnb has no public API)
- **Itinerary**: one chronological day-by-day timeline. Trip dates update automatically from your bookings
- **Explore**: pick a stay and choose categories (Beaches, Cafes, Food, Bars, Parties, Events, Activities, Sights, Shopping, Wellness) for 9 nearby picks with area, distance, best time, price level and event dates. "Show me more" adds more picks without duplicates
- **Google Places verification** (optional): each pick is checked against Google Maps for a real address, rating and open-now status. Permanently closed places are removed
- **Getting there**: compares flight, train, bus and car from your origin, with rough time and cost estimates and links to Google Flights, Skyscanner, IRCTC, Trainline, redBus, Google Maps driving routes and Zoomcar. "I booked this" adds the leg to your timeline
- **Saved**: a shortlist grouped by stay, with done checkboxes
- **Day plan**: an AI schedule for any date, built around your saved spots and any travel that day
- Mobile-first UI, with bottom-sheet modals on phones

## Project structure

One folder, one `package.json`, one server. Express serves the API under `/api` and the React app on the same port, so there's no CORS setup and no second deploy.

```
tripmate/
├── server.js          # entry: API + frontend (Vite hot reload in dev, dist/ in prod)
├── api/
│   ├── db.js          # all Mongoose models + TTL cache helper
│   ├── auth.js        # JWT middleware + register/login/me
│   ├── trips.js       # trips, stays, transports, saved spots
│   ├── stays.js       # hotel search, live prices, hotel details
│   ├── ai.js          # suggestions, getting there, day plan
│   └── lib/           # groq client (ai.js), liteapi, places, destinations, links
├── src/               # React app (pages/, components/, styles.css)
├── index.html
├── vite.config.js
├── package.json
└── .env.example
```

## Run locally

Requires Node 20+ and MongoDB (local or Atlas).

```bash
cp .env.example .env    # fill MONGO_URI, JWT_SECRET, GROQ_API_KEY, LITEAPI_KEY
npm install
npm run dev             # http://localhost:3000 (API + app, hot reload)
```

Production: `npm run build && npm start`.

Groq key (free tier available): https://console.groq.com/keys

### Environment (.env)

| Var | Notes |
|---|---|
| `PORT` | default 3000 |
| `MONGO_URI` | Atlas connection string in prod |
| `JWT_SECRET` | long random string |
| `GROQ_API_KEY` | from https://console.groq.com/keys |
| `GROQ_MODEL` | default `openai/gpt-oss-120b` |
| `GROQ_FALLBACK_MODEL` | default `openai/gpt-oss-20b`, used on errors or rate limits |
| `GROQ_REASONING_EFFORT` | `low` (default, fastest) / `medium` / `high` |
| `GOOGLE_PLACES_API_KEY` | optional. Enable **Places API (New)** in Google Cloud |
| `LITEAPI_KEY` | hotel listings + prices. Free account: https://dashboard.liteapi.travel. `sand_…` = test prices, `prod_…` = real prices |
| `HOTEL_CURRENCY` / `GUEST_NATIONALITY` | default `INR` / `IN` |

## Deploy (one service)

**Render** (or Railway/Fly): New Web Service from the repo → build `npm install && npm run build` → start `npm start` → add the `.env` vars. That's it: the app and API share one URL.

## API

All routes except auth need `Authorization: Bearer <token>`.

```
POST   /api/auth/register | /api/auth/login      GET/PATCH /api/auth/me
GET    /api/trips                                POST /api/trips
GET    /api/trips/:id    PATCH /api/trips/:id    DELETE /api/trips/:id
POST   /api/trips/:id/{stays|transports|saved}
PATCH  /api/trips/:id/{stays|transports|saved}/:subId
DELETE /api/trips/:id/{stays|transports|saved}/:subId
GET    /api/stays/areas
POST   /api/stays/search   { area | city+countryCode, checkin?, checkout?, adults, rooms, filters{kinds,minStars,minRating,maxPerNight,q,onlyAvailable}, sort, page }
GET    /api/stays/hotel/:id?checkin&checkout&adults&rooms
POST   /api/ai/trips/:id/suggest        { stayId, categories[], count?, extra? }
POST   /api/ai/trips/:id/getting-there  { from?, to?, date? }
POST   /api/ai/trips/:id/day-plan       { date }
GET    /api/ai/categories
```

## Honest limitations

- **Hotel prices need a LiteAPI key.** Sandbox keys return realistic but *fake* prices. For real prices, add a card in the LiteAPI dashboard to unlock the production key (searching is free; check their pricing page for current terms). Hotel lists are cached for 7 days and prices for 30 minutes.
- "Add to trip" saves the plan; it does not book. Booking happens on the partner site. LiteAPI also supports in-app booking (prebook → book) if you want to add it and earn commission later.
- "All properties" means all properties in LiteAPI's inventory for the area. Airbnb listings aren't included (no public API), so those go through the Airbnb button.

- Suggestions come from an LLM. The prompt only asks for real, well-known places, and Google Places verification removes most made-up ones. **Event dates are not live data**: the AI names recurring or well-established events and labels each with a confidence level. Confirm events before you go.
- Transport prices and durations are estimates. The booking links open search pages, and live fares and schedules come from those sites. Real-time fare APIs (Amadeus, RailYatri and similar) could be added later.

## Ideas for v2

- Forward booking confirmation emails to auto-fill stays and tickets (parse with Groq)
- Live events from Ticketmaster, Insider or Skillbox APIs
- A map view with every stay, search result and saved spot
- In-app hotel booking via LiteAPI prebook/book
- Shared trips with friends, and splitting costs
