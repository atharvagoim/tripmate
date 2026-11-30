// The Express app (all of /api), shared by the local server (server.js) and Vercel (api/index.js).
// ready() connects to MongoDB once and runs the one-time data jobs; later calls reuse the connection,
// which matters on Vercel where the same instance serves many requests.
import 'dotenv/config';
import express from 'express';
import mongoose from 'mongoose';
import rateLimit from 'express-rate-limit';

import authRoutes, { handleRoutes } from './auth.js';
import tripRoutes from './trips.js';
import aiRoutes from './ai.js';
import stayRoutes from './stays.js';
import mediaRoutes from './media.js';
import peopleRoutes from './people.js';
import dmRoutes from './dms.js';
import { backfillHandles } from './db.js';
import { checkDataKey } from './lib/crypto.js';
import { encryptExisting } from './lib/encrypt-existing.js';

// Settings the app can't run without. Throws (the caller decides whether to exit).
export function checkConfig() {
  if (!process.env.MONGO_URI || !process.env.JWT_SECRET) {
    throw new Error('Missing MONGO_URI or JWT_SECRET. Set them in .env (locally) or in your host\'s environment variables.');
  }
  // Private data (DMs, emails, booking details) is encrypted with DATA_KEY; refuse to run without it
  checkDataKey();
}

export const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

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

let readying = null;
export function ready() {
  if (!readying) {
    readying = (async () => {
      checkConfig();
      await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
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
    })().catch((e) => {
      readying = null; // let the next request try again
      throw e;
    });
  }
  return readying;
}
