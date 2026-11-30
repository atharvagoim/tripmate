// One server for everything: the API under /api and the React app on the same port.
//   npm run dev    → API + Vite (hot reload) on http://localhost:3000
//   npm run build  → builds the React app into dist/
//   npm start      → API + built app (production)
import 'dotenv/config';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import mongoose from 'mongoose';
import rateLimit from 'express-rate-limit';

import authRoutes, { handleRoutes } from './api/auth.js';
import tripRoutes from './api/trips.js';
import aiRoutes from './api/ai.js';
import stayRoutes from './api/stays.js';
import mediaRoutes from './api/media.js';
import peopleRoutes from './api/people.js';
import dmRoutes from './api/dms.js';
import { backfillHandles } from './api/db.js';
import { checkDataKey } from './api/lib/crypto.js';
import { encryptExisting } from './api/lib/encrypt-existing.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEV = process.argv.includes('--dev');
const { PORT = 3000, MONGO_URI, JWT_SECRET } = process.env;

if (!MONGO_URI || !JWT_SECRET) {
  console.error('Missing MONGO_URI or JWT_SECRET. Copy .env.example to .env and fill it in.');
  process.exit(1);
}
// Private data (DMs, emails, booking details) is encrypted with DATA_KEY; refuse to run without it
try {
  checkDataKey();
} catch (e) {
  console.error(e.message);
  process.exit(1);
}

const app = express();
const server = http.createServer(app);
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

// ---------- API ----------
const perMin = (max) => rateLimit({ windowMs: 60 * 1000, max });
app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, max: 50 }), authRoutes);
app.use('/api/handles', perMin(60), handleRoutes); // username availability while typing
app.use('/api/trips', tripRoutes);
app.use('/api/stays', perMin(60), stayRoutes);
app.use('/api/ai', perMin(20), aiRoutes);
app.use('/api/media', perMin(120), mediaRoutes);
app.use('/api/people', perMin(60), peopleRoutes);
app.use('/api/dms', perMin(150), dmRoutes); // the chat screen polls every few seconds
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));
app.use('/api', (err, _req, res, _next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.message || 'Server error' });
});

// ---------- Frontend ----------
if (DEV) {
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { middlewareMode: true, hmr: { server } }, appType: 'spa' });
  app.use(vite.middlewares);
} else {
  const dist = path.join(__dirname, 'dist');
  app.use(express.static(dist, { maxAge: '1y', index: false }));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

mongoose
  .connect(MONGO_URI)
  .then(async () => {
    // Encrypt anything saved before encryption existed (no-op once done). Finish before serving,
    // so logins can always find accounts by their encrypted-email index.
    try {
      const n = await encryptExisting();
      if (n.users + n.trips + n.messages + n.conversations) console.log('Encrypted existing data:', n);
    } catch (e) {
      console.warn('Encrypting existing data failed:', e.message);
    }
    // Older accounts get a public @handle (made from their name, never their email)
    backfillHandles()
      .then((n) => n && console.log(`Gave ${n} account(s) a handle`))
      .catch((e) => console.warn('Handle backfill failed:', e.message));
    server.listen(PORT, () => console.log(`TripMate running on http://localhost:${PORT}${DEV ? ' (dev)' : ''}`));
  })
  .catch((e) => {
    console.error('Mongo connection failed:', e.message);
    process.exit(1);
  });
