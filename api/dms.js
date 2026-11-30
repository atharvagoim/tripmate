// Direct messages, Instagram style: an inbox of one-to-one chats with your trip mates.
// You can only message people who share at least one trip with you, like profiles. If that stops
// (a trip is deleted, someone leaves), an existing chat stays readable but you can't reply.
// No emails ever leave this file: people are { id, name, avatar, handle }.
// The app polls (thread every few seconds, inbox less often), so this works behind any proxy.
import { Router } from 'express';
import mongoose from 'mongoose';
import { Conversation, Follow, Message, Trip, User } from './db.js';
import { requireAuth } from './auth.js';
import { decrypt } from './lib/crypto.js';

const r = Router();
r.use(requireAuth);

const PAGE = 40;
const MAX_LEN = 2000;
const canAccess = (userId) => ({ $or: [{ user: userId }, { 'members.user': userId }] });
const convKey = (a, b) => [String(a), String(b)].sort().join(':');
const person = (u) => ({ id: String(u._id), name: u.name, avatar: u.avatar || '', handle: u.handle || '' });
const readsOf = (conv) => (conv?.reads instanceof Map ? Object.fromEntries(conv.reads) : conv?.reads || {});

// Everyone who shares a trip with me, and which trips
async function myMates(me) {
  const trips = await Trip.find(canAccess(me)).select('title user members.user').lean();
  const shared = new Map(); // userId -> [trip titles]
  for (const t of trips) {
    for (const id of [t.user, ...(t.members || []).map((m) => m.user)]) {
      if (!id || String(id) === String(me)) continue;
      const k = String(id);
      shared.set(k, [...(shared.get(k) || []), t.title]);
    }
  }
  return shared;
}

// You can message someone you share a trip with, or someone you both follow (mutual follow)
async function sharesTrip(me, other) {
  if (await Trip.exists({ $and: [canAccess(me), { $or: [{ user: other }, { 'members.user': other }] }] })) return true;
  const [a, b] = await Promise.all([Follow.exists({ follower: me, following: other }), Follow.exists({ follower: other, following: me })]);
  return Boolean(a && b);
}

// People who follow you back (mutual follows) -> Set of ids
async function mutuals(me) {
  const out = await Follow.find({ follower: me }).select('following').lean();
  if (!out.length) return new Set();
  const back = await Follow.find({ follower: { $in: out.map((f) => f.following) }, following: me }).select('follower').lean();
  return new Set(back.map((f) => String(f.follower)));
}

async function dmReplies(msgs) {
  const ids = [...new Set(msgs.map((m) => m.replyTo && String(m.replyTo)).filter(Boolean))];
  if (!ids.length) return new Map();
  const found = await Message.find({ _id: { $in: ids } }).select('from text').lean();
  return new Map(found.map((q) => [String(q._id), { id: String(q._id), mine: null, from: String(q.from), text: decrypt(q.text || '').slice(0, 140) }]));
}
const msgOut = (m, me, replies = new Map()) => ({
  id: String(m._id),
  reply: m.replyTo ? (() => {
    const q = replies.get(String(m.replyTo));
    return q ? { ...q, mine: q.from === String(me) } : { id: String(m.replyTo), deleted: true };
  })() : null,
  text: decrypt(m.text), // stored encrypted; .lean() results aren't decrypted automatically
  mine: String(m.from) === String(me),
  at: m.createdAt,
  likedByMe: (m.likes || []).some((id) => String(id) === String(me)),
  likedByThem: (m.likes || []).some((id) => String(id) !== String(me)),
});

const unreadFor = (conv, me) => {
  const last = conv.last;
  if (!last?.at || String(last.from) === String(me)) return false;
  const read = readsOf(conv)[String(me)];
  return !read || new Date(last.at) > new Date(read);
};

// Look up the other person and check you may talk. Sends the error itself and returns null if not.
// With { read: true } an existing chat is allowed even without a shared trip (u.canReply = false).
async function other(req, res, { read = false } = {}) {
  const id = req.params.userId;
  if (!mongoose.isValidObjectId(id) || String(id) === String(req.userId)) {
    res.status(404).json({ error: 'Person not found' });
    return null;
  }
  const [u, ok] = await Promise.all([User.findById(id).select('name avatar handle').lean(), sharesTrip(req.userId, id)]);
  const pastChat = !ok && read && u && (await Conversation.exists({ key: convKey(req.userId, id), 'last.at': { $exists: true } }));
  if (!u || (!ok && !pastChat)) {
    res.status(404).json({ error: 'You can message people you share a trip with' });
    return null;
  }
  return { ...u, canReply: ok };
}

// Inbox: conversations (newest first) + trip mates to start a chat with
r.get('/', async (req, res, next) => {
  try {
    const me = req.userId;
    const [convs, mates, mutual] = await Promise.all([
      Conversation.find({ members: me, 'last.at': { $exists: true } }).sort({ updatedAt: -1 }).limit(100).populate('members', 'name avatar handle').lean(),
      myMates(me),
      mutuals(me),
    ]);
    for (const id of mutual) if (!mates.has(id)) mates.set(id, []); // mutual follows can chat too
    const people = await User.find({ _id: { $in: [...mates.keys()] } }).select('name avatar handle').lean();
    const conversations = convs
      .map((c) => {
        const o = c.members.find((m) => m && String(m._id) !== String(me));
        if (!o) return null;
        return {
          id: String(c._id),
          person: person(o),
          last: { text: decrypt(c.last.text), mine: String(c.last.from) === String(me), at: c.last.at },
          unread: unreadFor(c, me),
          canReply: mates.has(String(o._id)),
        };
      })
      .filter(Boolean);
    res.json({
      conversations,
      mates: people.map((u) => ({ ...person(u), trips: mates.get(String(u._id)) || [] })).sort((a, b) => a.name.localeCompare(b.name)),
      unread: conversations.filter((c) => c.unread).length,
    });
  } catch (e) {
    next(e);
  }
});

// Just the badge number (how many chats have something new)
r.get('/unread', async (req, res, next) => {
  try {
    const me = req.userId;
    const convs = await Conversation.find({ members: me, 'last.from': { $ne: me } }).select('last reads').lean();
    res.json({ unread: convs.filter((c) => unreadFor(c, me)).length });
  } catch (e) {
    next(e);
  }
});

// A chat: the latest messages (or older ones with ?before=<ISO date>)
r.get('/with/:userId', async (req, res, next) => {
  try {
    const me = req.userId;
    const u = await other(req, res, { read: true });
    if (!u) return;
    const conv = await Conversation.findOne({ key: convKey(me, u._id) }).lean();
    const before = req.query.before ? new Date(String(req.query.before)) : null;
    const msgs = conv
      ? await Message.find({ conv: conv._id, ...(before && !isNaN(before) ? { createdAt: { $lt: before } } : {}) })
          .sort({ createdAt: -1 })
          .limit(PAGE)
          .lean()
      : [];
    const mates = await myMates(me);
    const replies = await dmReplies(msgs);
    res.json({
      person: person(u),
      trips: mates.get(String(u._id)) || [],
      messages: msgs.reverse().map((m) => msgOut(m, me, replies)),
      more: msgs.length === PAGE,
      seenAt: readsOf(conv)[String(u._id)] || null, // when they last read the chat
      canReply: u.canReply,
    });
  } catch (e) {
    next(e);
  }
});

r.post('/with/:userId', async (req, res, next) => {
  try {
    const me = req.userId;
    const text = String(req.body?.text ?? '').trim();
    if (!text) return res.status(400).json({ error: 'Write a message first' });
    if (text.length > MAX_LEN) return res.status(400).json({ error: `Messages can be up to ${MAX_LEN} characters` });
    const u = await other(req, res);
    if (!u) return;
    const key = convKey(me, u._id);
    const conv = await Conversation.findOneAndUpdate(
      { key },
      { $setOnInsert: { key, members: [me, u._id] } },
      { upsert: true, new: true }
    );
    const rid = req.body?.replyTo;
    const replyTo = rid && mongoose.isValidObjectId(rid) && (await Message.exists({ _id: rid, conv: conv._id })) ? rid : null;
    const msg = await Message.create({ conv: conv._id, from: me, text, replyTo });
    conv.last = { text, from: me, at: msg.createdAt };
    conv.reads.set(String(me), msg.createdAt);
    await conv.save();
    res.status(201).json({ message: msgOut(msg, me, await dmReplies([msg])) });
  } catch (e) {
    next(e);
  }
});

// I've read everything up to now
r.post('/with/:userId/read', async (req, res, next) => {
  try {
    const me = req.userId;
    if (!mongoose.isValidObjectId(req.params.userId)) return res.status(404).json({ error: 'Person not found' });
    await Conversation.updateOne({ key: convKey(me, req.params.userId), members: me }, { $set: { [`reads.${me}`]: new Date() } });
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

// A message in one of my chats (or null after sending a 404)
async function myMessage(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Message not found' }), null;
  const msg = await Message.findById(req.params.id);
  const conv = msg && (await Conversation.findOne({ _id: msg.conv, members: req.userId }));
  if (!conv) return res.status(404).json({ error: 'Message not found' }), null;
  return { msg, conv };
}

// Double-tap heart: toggles my like
r.post('/messages/:id/like', async (req, res, next) => {
  try {
    const found = await myMessage(req, res);
    if (!found) return;
    const { msg } = found;
    const me = String(req.userId);
    const liked = msg.likes.some((id) => String(id) === me);
    msg.likes = liked ? msg.likes.filter((id) => String(id) !== me) : [...msg.likes, req.userId];
    await msg.save();
    res.json({ message: msgOut(msg, req.userId, await dmReplies([msg])) });
  } catch (e) {
    next(e);
  }
});

// Unsend: only your own messages
r.delete('/messages/:id', async (req, res, next) => {
  try {
    const found = await myMessage(req, res);
    if (!found) return;
    const { msg, conv } = found;
    if (String(msg.from) !== String(req.userId)) return res.status(403).json({ error: 'You can only unsend your own messages' });
    await msg.deleteOne();
    // Keep the inbox preview right if that was the latest message
    const latest = await Message.findOne({ conv: conv._id }).sort({ createdAt: -1 }).lean();
    conv.last = latest ? { text: latest.text, from: latest.from, at: latest.createdAt } : undefined;
    await conv.save();
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

export default r;
