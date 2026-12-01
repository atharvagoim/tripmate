import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { User, Trip, findUserByEmail, TripMessage, checkHandle, handleTaken } from './db.js';
import crypto from 'crypto';
import { emailIndex } from './lib/crypto.js';
import { sendMail, appUrl } from './lib/mail.js';
import { LEGAL_VERSION, checkDob } from './lib/legal.js';
import { checkName, checkEmail, checkPassword, checkHomeCity } from './lib/validate.js';

const HANDLE_COOLDOWN_DAYS = 14;
const nextHandleChange = (u) => (u.handleChangedAt ? new Date(u.handleChangedAt.getTime() + HANDLE_COOLDOWN_DAYS * 86400000) : null);
const fail = (res, v, status = 400) => res.status(status).json(v);
// "riya@x.com" or "@riya" / "riya" -> the account
async function findByLogin(login) {
  const s = String(login || '').trim();
  if (!s) return null;
  if (s.includes('@') && !s.startsWith('@')) return findUserByEmail(s);
  return User.findOne({ handle: s.replace(/^@+/, '').toLowerCase() });
}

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
const publicUser = (u) => ({
  id: u._id,
  name: u.name,
  email: u.email,
  handle: u.handle || '',
  homeCity: u.homeCity,
  avatar: u.avatar || '',
  createdAt: u.createdAt,
  dob: u.dob || null, // only ever sent to the account owner
  termsVersion: u.termsVersion || null,
  // when the @username can be changed again (null = now)
  nextHandleChange: nextHandleChange(u) && nextHandleChange(u) > new Date() ? nextHandleChange(u) : null,
  // date of birth missing or an older version of the terms accepted -> ask before using the app
  needsConsent: !u.dob || u.termsVersion !== LEGAL_VERSION,
});

r.post('/register', async (req, res, next) => {
  try {
    const { email, password, homeCity = '' } = req.body || {};
    const name = String(req.body?.name || '').trim();
    const v = checkName(name) || checkEmail(email) || checkPassword(password) || checkHomeCity(homeCity);
    if (v) return fail(res, v);
    const dc = checkDob(req.body?.dob);
    if (dc.error) return res.status(dc.underage ? 403 : 400).json({ error: dc.error, field: 'dob', underage: Boolean(dc.underage) });
    if (req.body?.acceptTerms !== true) return res.status(400).json({ error: 'Please agree to the Terms of Service and Privacy Policy', field: 'terms' });
    const hc = checkHandle(req.body?.handle);
    if (hc.error) return res.status(400).json({ error: hc.error, field: 'handle' });
    if (await handleTaken(hc.handle)) return res.status(409).json({ error: 'That username is taken', field: 'handle' });
    // Emails are stored encrypted; they're looked up by their blind index (lib/crypto.js)
    if (await User.exists({ emailHash: emailIndex(email) })) return res.status(409).json({ error: 'An account with this email already exists. Log in instead.', field: 'email' });
    const now = new Date();
    const user = await User.create({
      name, email: String(email).trim(), homeCity: String(homeCity || '').trim(), handle: hc.handle, passwordHash: await bcrypt.hash(password, 10),
      dob: dc.dob, ageVerifiedAt: now, termsVersion: LEGAL_VERSION, termsAcceptedAt: now,
    });
    // Link any trips this email was invited to before the account existed
    await Trip.updateMany(
      { 'members.emailHash': user.emailHash },
      { $set: { 'members.$[m].user': user._id } },
      { arrayFilters: [{ 'm.emailHash': user.emailHash, 'm.user': null }] }
    );
    res.status(201).json({ token: signToken(user), user: publicUser(user) });
  } catch (e) {
    if (e?.code === 11000 && e?.keyPattern?.handle) return res.status(409).json({ error: 'That username is taken', field: 'handle' });
    if (e?.code === 11000 && e?.keyPattern?.emailHash) return res.status(409).json({ error: 'An account with this email already exists. Log in instead.', field: 'email' });
    next(e);
  }
});

// Sign-up: is this email free? (format + one account per email). Rate-limited with the rest of /auth.
r.post('/check-email', async (req, res, next) => {
  try {
    const v = checkEmail(req.body?.email);
    if (v) return res.json({ ok: false, error: v.error });
    const taken = await User.exists({ emailHash: emailIndex(req.body.email) });
    res.json(taken ? { ok: false, error: 'An account with this email already exists. Log in instead.' } : { ok: true });
  } catch (e) {
    next(e);
  }
});

r.post('/login', async (req, res, next) => {
  try {
    const login = req.body?.login ?? req.body?.email; // email or @username
    const password = String(req.body?.password || '');
    if (!String(login || '').trim() || !password) return res.status(400).json({ error: 'Enter your email or username and your password' });
    const user = await findByLogin(login);
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ error: 'Wrong email/username or password' });
    }
    res.json({ token: signToken(user), user: publicUser(user) });
  } catch (e) {
    next(e);
  }
});

// ---- Forgot password ----
// Always answers the same way, so nobody can use it to find out who has an account.
const RESET_MINUTES = 30;
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
r.post('/forgot', async (req, res, next) => {
  try {
    const login = String(req.body?.login ?? req.body?.email ?? '').trim(); // email or @username
    const reply = () => res.json({ ok: true, message: "If there's an account for that, we've sent a link to its email to reset the password." });
    if (!login) return res.status(400).json({ error: 'Enter your email or username' });
    const user = await findByLogin(login);
    if (!user) return reply();
    // at most one email a minute per account
    if (user.resetSentAt && Date.now() - user.resetSentAt.getTime() < 60 * 1000) return reply();
    const token = crypto.randomBytes(32).toString('base64url');
    user.resetHash = sha256(token);
    user.resetExpires = new Date(Date.now() + RESET_MINUTES * 60 * 1000);
    user.resetSentAt = new Date();
    await user.save();
    const link = `${appUrl()}/reset?token=${token}`;
    const first = (user.name || '').split(' ')[0] || 'there';
    await sendMail({
      to: user.email,
      subject: 'Reset your TripMate password',
      text: `Hi ${first},\n\nSomeone (hopefully you) asked to reset your TripMate password. Open this link to choose a new one:\n\n${link}\n\nIt works once and expires in ${RESET_MINUTES} minutes. If you didn't ask for this, you can ignore this email; your password won't change.\n\nTripMate`,
      html: `<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:480px;margin:auto;padding:24px;color:#111">
  <h2 style="margin:0 0 12px">Reset your password</h2>
  <p>Hi ${first.replace(/[<>&"]/g, '')},</p>
  <p>Someone (hopefully you) asked to reset your TripMate password. Tap the button to choose a new one.</p>
  <p style="margin:24px 0"><a href="${link}" style="background:#111;color:#fff;text-decoration:none;padding:12px 22px;border-radius:50px;font-weight:600;display:inline-block">Choose a new password</a></p>
  <p style="color:#666;font-size:13px">It works once and expires in ${RESET_MINUTES} minutes. If you didn't ask for this, ignore this email and your password stays the same.</p>
</div>`,
    }).catch((e) => console.warn('[mail] failed:', e.message));
    reply();
  } catch (e) {
    next(e);
  }
});

// Set a new password with the emailed token, then log straight in
r.post('/reset', async (req, res, next) => {
  try {
    const token = String(req.body?.token || '');
    const password = String(req.body?.password || '');
    const pv = checkPassword(password);
    if (pv) return fail(res, pv);
    const user = token ? await User.findOne({ resetHash: sha256(token), resetExpires: { $gt: new Date() } }) : null;
    if (!user) return res.status(400).json({ error: 'This reset link has expired or was already used. Ask for a new one.', field: 'token' });
    user.passwordHash = await bcrypt.hash(password, 10);
    user.resetHash = undefined;
    user.resetExpires = undefined;
    await user.save();
    res.json({ token: signToken(user), user: publicUser(user) });
  } catch (e) {
    next(e);
  }
});

// Existing accounts: add date of birth (only if it isn't set yet) and accept the current Terms
r.post('/consent', requireAuth, async (req, res, next) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (!user.dob) {
      const dc = checkDob(req.body?.dob);
      if (dc.error) return res.status(dc.underage ? 403 : 400).json({ error: dc.error, field: 'dob', underage: Boolean(dc.underage) });
      user.dob = dc.dob;
      user.ageVerifiedAt = new Date();
    }
    if (req.body?.acceptTerms !== true) return res.status(400).json({ error: 'Please agree to the Terms of Service and Privacy Policy', field: 'terms' });
    user.termsVersion = LEGAL_VERSION;
    user.termsAcceptedAt = new Date();
    await user.save();
    res.json({ user: publicUser(user) });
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
      const me = await User.findById(req.userId).select('handle handleChangedAt');
      if (!me) return res.status(404).json({ error: 'User not found' });
      if (hc.handle !== me.handle) {
        const next = nextHandleChange(me);
        if (next && next > new Date()) {
          return res.status(429).json({ error: `You can change your username once every ${HANDLE_COOLDOWN_DAYS} days. Next change: ${next.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}.`, field: 'handle', nextHandleChange: next });
        }
        if (await handleTaken(hc.handle, req.userId)) return res.status(409).json({ error: 'That username is taken', field: 'handle' });
        update.handle = hc.handle;
        update.handleChangedAt = new Date();
      }
    }
    if (name !== undefined) {
      const v = checkName(name);
      if (v) return fail(res, v);
      update.name = String(name).trim();
    }
    if (homeCity !== undefined) {
      const v = checkHomeCity(homeCity);
      if (v) return fail(res, v);
      update.homeCity = String(homeCity).trim();
    }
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
    const pv = checkPassword(nextPw, 'next');
    if (pv) return fail(res, pv);
    if (String(nextPw) === String(current || '')) return res.status(400).json({ error: 'Choose a password different from your current one', field: 'next' });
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
