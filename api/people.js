// Profiles + follows (Instagram style).
// Any signed-in person can see a public profile: name, photo, @handle and follower counts.
// Never an email. Trips only show when you're on them too (or on your own profile).
import { Router } from 'express';
import mongoose from 'mongoose';
import { Follow, Trip, User } from './db.js';
import { requireAuth } from './auth.js';

const r = Router();
r.use(requireAuth);

const canAccess = (userId) => ({ $or: [{ user: userId }, { 'members.user': userId }] });
const involves = (userId) => ({ $or: [{ user: userId }, { 'members.user': userId }] });
const PUBLIC = 'name avatar handle';
const card = (u) => ({ id: String(u._id), name: u.name, avatar: u.avatar || '', handle: u.handle || '' });
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const tripCard = (t) => ({
  _id: t._id,
  title: t.title,
  destination: t.destination,
  cover: t.cover,
  coverEmoji: t.coverEmoji,
  startDate: t.startDate,
  endDate: t.endDate,
  people: 1 + (t.members || []).length,
});

const idOf = (req) => (req.params.id === 'me' ? req.userId : req.params.id);

// Which of these people do I follow? -> Set of ids
async function iFollow(me, ids) {
  if (!ids.length) return new Set();
  const rows = await Follow.find({ follower: me, following: { $in: ids } }).select('following').lean();
  return new Set(rows.map((f) => String(f.following)));
}

// People cards with "following" (do I follow them) and "isMe" flags
async function withFlags(me, users) {
  const mine = await iFollow(me, users.map((u) => u._id));
  return users.map((u) => ({ ...card(u), following: mine.has(String(u._id)), isMe: String(u._id) === String(me) }));
}

// Search people by name or @handle (for "Find people")
r.get('/search', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim().replace(/^@/, '').slice(0, 40);
    if (q.length < 2) return res.json({ people: [] });
    const re = new RegExp(escapeRe(q), 'i');
    const users = await User.find({ $or: [{ handle: new RegExp(`^${escapeRe(q.toLowerCase())}`) }, { name: re }] })
      .select(PUBLIC)
      .limit(20)
      .lean();
    res.json({ people: await withFlags(req.userId, users) });
  } catch (e) {
    next(e);
  }
});

r.get('/:id', async (req, res, next) => {
  try {
    const id = idOf(req);
    if (!mongoose.isValidObjectId(id)) return res.status(404).json({ error: 'Person not found' });
    const me = req.userId;
    const isMe = String(id) === String(me);
    const user = await User.findById(id).select(PUBLIC).lean();
    if (!user) return res.status(404).json({ error: 'Person not found' });

    const [trips, followers, following, iFollowThem, theyFollowMe] = await Promise.all([
      Trip.find(isMe ? canAccess(me) : { $and: [canAccess(me), involves(id)] })
        .select('title destination cover coverEmoji startDate endDate members')
        .sort({ startDate: -1, createdAt: -1 })
        .lean(),
      Follow.countDocuments({ following: id }),
      Follow.countDocuments({ follower: id }),
      isMe ? false : Follow.exists({ follower: me, following: id }),
      isMe ? false : Follow.exists({ follower: id, following: me }),
    ]);

    res.json({
      person: card(user),
      isMe,
      counts: { trips: trips.length, followers, following },
      following: Boolean(iFollowThem), // I follow them
      followsYou: Boolean(theyFollowMe),
      // DMs: trip mates, or people who follow each other
      canMessage: !isMe && (trips.length > 0 || (Boolean(iFollowThem) && Boolean(theyFollowMe))),
      trips: trips.map(tripCard), // shared trips only (or all of yours on your own profile)
    });
  } catch (e) {
    next(e);
  }
});

r.post('/:id/follow', async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!mongoose.isValidObjectId(id) || String(id) === String(req.userId)) return res.status(400).json({ error: "You can't follow that" });
    if (!(await User.exists({ _id: id }))) return res.status(404).json({ error: 'Person not found' });
    await Follow.updateOne({ follower: req.userId, following: id }, { $setOnInsert: { follower: req.userId, following: id } }, { upsert: true });
    res.json({ following: true, followers: await Follow.countDocuments({ following: id }) });
  } catch (e) {
    next(e);
  }
});

r.delete('/:id/follow', async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!mongoose.isValidObjectId(id)) return res.status(404).json({ error: 'Person not found' });
    await Follow.deleteOne({ follower: req.userId, following: id });
    res.json({ following: false, followers: await Follow.countDocuments({ following: id }) });
  } catch (e) {
    next(e);
  }
});

// Followers / following lists (newest first)
async function list(req, res, next, field, other) {
  try {
    const id = idOf(req);
    if (!mongoose.isValidObjectId(id)) return res.status(404).json({ error: 'Person not found' });
    const rows = await Follow.find({ [field]: id }).sort({ createdAt: -1 }).limit(500).populate(other, PUBLIC).lean();
    const users = rows.map((f) => f[other]).filter(Boolean);
    res.json({ people: await withFlags(req.userId, users) });
  } catch (e) {
    next(e);
  }
}
r.get('/:id/followers', (req, res, next) => list(req, res, next, 'following', 'follower'));
r.get('/:id/following', (req, res, next) => list(req, res, next, 'follower', 'following'));

export default r;
