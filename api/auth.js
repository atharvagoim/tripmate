import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { User, Trip, findUserByEmail, TripMessage, checkHandle, handleTaken } from './db.js';
import { emailIndex } from './lib/crypto.js';

export function signToken(user) {
  return jwt.sign({ sub: user._id.toString() }, process.env.JWT_SECRET, { expiresIn: '30d' });
}

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Not signed in' });
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    req.userId = payload.sub;
    next();
  } catch {
    res.status(401).json({ error: 'Session expired, please sign in again' });
  }
}


const r = Router();

// Your own account (only ever sent to you, so it includes your email)
const publicUser = (u) => ({ id: u._id, name: u.name, email: u.email, handle: u.handle || '', homeCity: u.homeCity, avatar: u.avatar || '', createdAt: u.createdAt });

r.post('/register', async (req, res, next) => {
  try {
    const { name, email, password, homeCity = '' } = req.body || {};
    if (!name || !email || !password) return res.status(400).json({ error: 'Name, email and password are required' });
    if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
    const hc = checkHandle(req.body?.handle);
    if (hc.error) return res.status(400).json({ error: hc.error, field: 'handle' });
    if (await handleTaken(hc.handle)) return res.status(409).json({ error: 'That username is taken', field: 'handle' });
    // Emails are stored encrypted; they're looked up by their blind index (lib/crypto.js)
    if (await User.exists({ emailHash: emailIndex(email) })) return res.status(409).json({ error: 'Email already registered' });
    const user = await User.create({ name, email, homeCity, handle: hc.handle, passwordHash: await bcrypt.hash(password, 10) });
    // Link any trips this email was invited to before the account existed
    await Trip.updateMany(
      { 'members.emailHash': user.emailHash },
      { $set: { 'members.$[m].user': user._id } },
      { arrayFilters: [{ 'm.emailHash': user.emailHash, 'm.user': null }] }
    );
    res.status(201).json({ token: signToken(user), user: publicUser(user) });
  } catch (e) {
    if (e?.code === 11000 && e?.keyPattern?.handle) return res.status(409).json({ error: 'That username is taken', field: 'handle' });
    next(e);
  }
});

r.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    const user = await findUserByEmail(email || '');
    if (!user || !(await bcrypt.compare(password || '', user.passwordHash))) {
      return res.status(401).json({ error: 'Wrong email or password' });
    }
    res.json({ token: signToken(user), user: publicUser(user) });
  } catch (e) {
    next(e);
  }
});

r.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json({ user: publicUser(user) });
  } catch (e) {
    next(e);
  }
});

// Small images only, already resized in the browser (about 256 px), stored as a data URL
const AVATAR_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const AVATAR_MAX = 300 * 1024;

r.patch('/me', requireAuth, async (req, res, next) => {
  try {
    const { name, homeCity, avatar, handle } = req.body || {};
    const update = {};
    if (handle !== undefined) {
      const hc = checkHandle(handle);
      if (hc.error) return res.status(400).json({ error: hc.error, field: 'handle' });
      if (await handleTaken(hc.handle, req.userId)) return res.status(409).json({ error: 'That username is taken', field: 'handle' });
      update.handle = hc.handle;
    }
    if (name !== undefined) {
      const n = String(name).trim();
      if (!n) return res.status(400).json({ error: "Name can't be empty" });
      if (n.length > 60) return res.status(400).json({ error: 'Name is too long (60 characters max)' });
      update.name = n;
    }
    if (homeCity !== undefined) update.homeCity = String(homeCity).trim().slice(0, 80);
    if (avatar !== undefined) {
      if (avatar === '' || avatar === null) update.avatar = '';
      else if (typeof avatar !== 'string' || !AVATAR_RE.test(avatar)) return res.status(400).json({ error: 'Profile photo must be a JPEG, PNG or WebP image' });
      else if (avatar.length > AVATAR_MAX) return res.status(400).json({ error: 'Profile photo is too large' });
      else update.avatar = avatar;
    }
    const user = await User.findByIdAndUpdate(req.userId, update, { new: true });
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json({ user: publicUser(user) });
  } catch (e) {
    if (e?.code === 11000 && e?.keyPattern?.handle) return res.status(409).json({ error: 'That username is taken', field: 'handle' });
    next(e);
  }
});

// Change password (needs the current one)
r.post('/password', requireAuth, async (req, res, next) => {
  try {
    const { current, next: nextPw } = req.body || {};
    if (!nextPw || String(nextPw).length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters' });
    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (!(await bcrypt.compare(String(current || ''), user.passwordHash))) return res.status(400).json({ error: 'Current password is wrong' });
    user.passwordHash = await bcrypt.hash(String(nextPw), 10);
    await user.save();
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

// Delete account: removes trips you own and takes you off trips you were added to
r.delete('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (!(await bcrypt.compare(String(req.body?.password || ''), user.passwordHash))) {
      return res.status(400).json({ error: 'Password is wrong' });
    }
    // their trips (and those trips' group chats), plus anything they wrote in other trips' chats
    const owned = await Trip.find({ user: user._id }).distinct('_id');
    await TripMessage.deleteMany({ $or: [{ trip: { $in: owned } }, { from: user._id }] });
    await Trip.deleteMany({ user: user._id });
    await Trip.updateMany({ 'members.user': user._id }, { $pull: { members: { user: user._id } } });
    await user.deleteOne();
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

export default r;

// GET /api/handles/check?h=name[&me=1 with a token] -> { ok, handle, error? }
// Separate router (own, looser rate limit) so checking while typing never uses up the login limit.
export const handleRoutes = Router();
handleRoutes.get('/check', async (req, res, next) => {
  try {
    const hc = checkHandle(req.query.h);
    if (hc.error) return res.json({ ok: false, error: hc.error });
    let me = null;
    const auth = req.headers.authorization || '';
    if (auth.startsWith('Bearer ')) {
      try {
        me = jwt.verify(auth.slice(7), process.env.JWT_SECRET).sub;
      } catch {}
    }
    const taken = await handleTaken(hc.handle, me);
    res.json(taken ? { ok: false, handle: hc.handle, error: 'That username is taken' } : { ok: true, handle: hc.handle });
  } catch (e) {
    next(e);
  }
});
