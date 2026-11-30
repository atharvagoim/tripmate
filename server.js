// Local server: the API under /api and the React app on the same port.
//   npm run dev    → API + Vite (hot reload) on http://localhost:3000
//   npm run build  → builds the React app into dist/
//   npm start      → API + built app (production, e.g. a VPS or Render)
// On Vercel the API runs from api/index.js instead (same app, see server/app.js).
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { app, ready, checkConfig } from './server/app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEV = process.argv.includes('--dev');
const { PORT = 3000 } = process.env;

try {
  checkConfig();
} catch (e) {
  console.error(e.message);
  process.exit(1);
}

const server = http.createServer(app);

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

ready()
  .then(() => server.listen(PORT, () => console.log(`TripMate running on http://localhost:${PORT}${DEV ? ' (dev)' : ''}`)))
  .catch((e) => {
    console.error('Mongo connection failed:', e.message);
    process.exit(1);
  });
