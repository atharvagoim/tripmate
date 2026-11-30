// Vercel entry point: every /api/* request lands here (see vercel.json) and is handled by the
// same Express app the local server uses. The MongoDB connection is opened once per instance.
import { app, ready } from '../server/app.js';

export default async function handler(req, res) {
  try {
    await ready();
  } catch (e) {
    console.error('Startup failed:', e.message);
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'The server is starting up or misconfigured. Try again in a moment.' }));
    return;
  }
  return app(req, res);
}
