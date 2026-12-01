import { Router } from 'express';
import crypto from 'crypto';
import mongoose from 'mongoose';
import { Trip, TripMessage, User, findUserByEmail } from './db.js';
import { decrypt } from './lib/crypto.js';
import { checkTrip, checkItem, friendlyValidation } from './lib/validate.js';
// the item as it would be after a change (decrypted current values + the change), for cross-field rules
const mergedItem = (doc, body) => ({ ...(doc ? doc.toObject({ getters: true }) : {}), ...body });
import { requireAuth } from './auth.js';
import { tripCover, placesKey } from './media.js';

const r = Router();
r.use(requireAuth);

// ---- Privacy: nobody sees anyone else's email ----
// Linked mates show as name / photo / @handle. A pending invite (no account yet) keeps its email only
// for the trip owner, who typed it; everyone else just sees "Invited".
const sameId = (a, b) => a != null && b != null && String(a) === String(b);
const publicPerson = (u) => (u && typeof u === 'object' && u._id ? { _id: u._id, name: u.name, avatar: u.avatar || '', handle: u.handle || '' } : u);
function scrubTrip(trip, viewer) {
  const t = typeof trip?.toObject === 'function' ? trip.toObject() : { ...trip };
  const ownerViewing = sameId(t.user?._id ?? t.user, viewer);
  t.user = publicPerson(t.user);
  if (Array.isArray(t.members)) {
    t.members = t.members.map((m) => {
      const uid = m.user?._id ?? m.user;
      const email = !uid && ownerViewing ? m.email : undefined;
      return { ...m, user: publicPerson(m.user), email, emailHash: undefined };
    });
  }
  delete t.chatReads;
  if (Array.isArray(t.suggestions)) {
    t.suggestions = t.suggestions.map((x) => {
      let data = {};
      try {
        data = JSON.parse(x.data || '{}');
      } catch {}
      return { ...x, by: publicPerson(x.by), data };
    });
  }
  return t;
}
// Every response from this router goes through the scrub
r.use((req, res, next) => {
  const json = res.json.bind(res);
  res.json = (body) => json(body && body.trip ? { ...body, trip: scrubTrip(body.trip, req.userId) } : body);
  next();
});

const TRIP_FIELDS = ['title', 'origin', 'destination', 'startDate', 'endDate', 'travellers', 'vibe', 'budget', 'coverEmoji', 'cover'];
const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]));

// Keep trip start/end in sync with what's actually booked
function recomputeDates(trip) {
  const dates = [
    ...trip.stays.flatMap((s) => [s.checkIn, s.checkOut]),
    ...trip.transports.flatMap((t) => [t.depart, t.arrive]),
  ].filter(Boolean).map((d) => new Date(d).getTime());
  if (dates.length) {
    trip.startDate = new Date(Math.min(...dates));
    trip.endDate = new Date(Math.max(...dates));
  }
}

// Trips you own or were added to as a mate
const canAccess = (userId) => ({ $or: [{ user: userId }, { 'members.user': userId }] });
const PEOPLE = 'name email avatar handle'; // email is used server-side only, see scrubTrip
const ownerId = (trip) => String(trip.user?._id ?? trip.user);
const isOwner = (trip, userId) => ownerId(trip) === String(userId);

async function loadTrip(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) {
    res.status(404).json({ error: 'Trip not found' });
    return null;
  }
  const trip = await Trip.findOne({ _id: req.params.id, ...canAccess(req.userId) })
    .populate('user', PEOPLE)
    .populate('members.user', PEOPLE)
    .populate('suggestions.by', PEOPLE);
  if (!trip) res.status(404).json({ error: 'Trip not found' });
  return trip;
}

// ---- Host approval: only the host changes the plan directly; mates' changes wait as suggestions ----
const PLANNED = ['stays', 'transports']; // every add / edit / delete of these needs the host
async function suggest(req, res, trip, { action, path, subId = null, data = {} }) {
  trip.suggestions.push({ by: req.userId, action, path, subId, data: JSON.stringify(data) });
  await trip.save();
  await trip.populate('suggestions.by', PEOPLE);
  res.status(202).json({ trip, suggested: true });
}

// Add someone as a mate (or link their pending email invite). Returns false if they're already on it.
function addMate(trip, { email, userId }) {
  if (userId && isOwner(trip, userId)) return false;
  if (userId && trip.members.some((m) => String(m.user?._id ?? m.user ?? '') === String(userId))) return false;
  const pending = trip.members.find((m) => m.email === email);
  if (pending) {
    if (pending.user || !userId) return false;
    pending.user = userId;
  } else {
    trip.members.push({ email, user: userId ?? null });
  }
  trip.travellers = Math.max(trip.travellers || 1, trip.members.length + 1);
  return true;
}

// ---- Join by invite link (defined before /:id routes) ----
async function findByCode(code) {
  if (!code || typeof code !== 'string') return null;
  return Trip.findOne({ inviteCode: code }).populate('user', 'name');
}

r.get('/join/:code', async (req, res, next) => {
  try {
    const trip = await findByCode(req.params.code);
    if (!trip) return res.status(404).json({ error: 'This invite link is invalid or was turned off' });
    const already = isOwner(trip, req.userId) || trip.members.some((m) => String(m.user) === String(req.userId));
    if (already) return res.json({ trip: { _id: trip._id }, already });
    // The invite card: cover drawing, route, host and the faces of who's going (names + photos only)
    const full = await Trip.findById(trip._id)
      .select('title destination origin cover coverEmoji startDate endDate stays.city stays.address user members.user')
      .populate('user', 'name avatar')
      .populate('members.user', 'name avatar')
      .lean();
    const face = (u) => ({ name: u.name, avatar: u.avatar || '' });
    res.json({
      trip: {
        _id: trip._id,
        title: full.title,
        coverEmoji: full.coverEmoji,
        destination: full.destination,
        origin: full.origin,
        startDate: full.startDate,
        endDate: full.endDate,
        ownerName: full.user?.name || '',
        host: full.user ? face(full.user) : null,
        mates: (full.members || []).length,
        faces: [full.user, ...(full.members || []).map((x) => x.user)].filter((u) => u && u.name).slice(0, 5).map(face),
        cover: await tripCover(full),
      },
      already,
    });
  } catch (e) {
    next(e);
  }
});

r.post('/join/:code', async (req, res, next) => {
  try {
    const trip = await findByCode(req.params.code);
    if (!trip) return res.status(404).json({ error: 'This invite link is invalid or was turned off' });
    const me = await User.findById(req.userId, 'email');
    if (!me) return res.status(401).json({ error: 'Not signed in' });
    if (addMate(trip, { email: me.email, userId: me._id })) await trip.save();
    res.json({ tripId: trip._id });
  } catch (e) {
    next(e);
  }
});

// ---- Trips ----
r.get('/', async (req, res, next) => {
  try {
    const me = await User.findById(req.userId).select('pinnedTrips').lean();
    const pins = (me?.pinnedTrips || []).map(String);
    const trips = await Trip.find(canAccess(req.userId))
      .populate('user', 'name avatar')
      .populate('members.user', 'name avatar')
      .sort({ startDate: 1, createdAt: -1 })
      .lean();
    // Faces for the card's avatar stack: name + photo only (never emails)
    const faces = (t) =>
      [t.user, ...(t.members || []).map((m) => m.user)]
        .filter((u) => u && u._id)
        .slice(0, 3)
        .map((u) => ({ id: String(u._id), name: u.name, avatar: u.avatar || '' }));
    res.json({
      trips: trips.map((t) => ({
        ...t,
        stays: undefined,
        transports: undefined,
        saved: undefined,
        members: undefined,
        expenses: undefined,
        suggestions: undefined,
        chatReads: undefined,
        isOwner: isOwner(t, req.userId),
        pinned: pins.includes(String(t._id)),
        pinOrder: pins.indexOf(String(t._id)),
        myMemberId: isOwner(t, req.userId) ? null : String((t.members || []).find((m) => String(m.user?._id ?? m.user) === String(req.userId))?._id || ''),
        user: t.user ? { _id: t.user._id, name: t.user.name } : t.user,
        ownerName: t.user?.name || '',
        mates: (t.members || []).length,
        faces: faces(t),
        counts: { stays: t.stays.length, transports: t.transports.length, saved: t.saved.length },
        cities: [...new Set(t.stays.map((s) => s.city))],
      })),
    });
  } catch (e) {
    next(e);
  }
});

r.post('/', async (req, res, next) => {
  try {
    if (!req.body?.title) return res.status(400).json({ error: 'Trip title is required' });
    const fields = pick(req.body, TRIP_FIELDS);
    const v = checkTrip(fields, { creating: true });
    if (v) return res.status(400).json(v);
    const trip = new Trip({ ...fields, user: req.userId });
    if (fields.cover) trip.coverFor = placesKey(trip);
    await trip.save();
    res.status(201).json({ trip });
  } catch (e) {
    next(e);
  }
});

r.get('/:id', async (req, res, next) => {
  try {
    const trip = await loadTrip(req, res);
    if (!trip) return;
    res.json({ trip, chatUnread: await chatUnread(trip, req.userId) });
  } catch (e) {
    next(e);
  }
});

r.patch('/:id', async (req, res, next) => {
  try {
    const trip = await loadTrip(req, res);
    if (!trip) return;
    const fields = pick(req.body, TRIP_FIELDS);
    const tv = checkTrip({ ...fields, ...(fields.startDate || fields.endDate ? { startDate: fields.startDate ?? trip.startDate, endDate: fields.endDate ?? trip.endDate } : {}) });
    if (tv) return res.status(400).json(tv);
    if (!isOwner(trip, req.userId)) return suggest(req, res, trip, { action: 'update', path: 'trip', data: fields });
    Object.assign(trip, fields);
    if (fields.cover) trip.coverFor = placesKey(trip);
    await trip.save();
    res.json({ trip });
  } catch (e) {
    next(e);
  }
});

r.delete('/:id', async (req, res, next) => {
  try {
    const trip = await loadTrip(req, res);
    if (!trip) return;
    if (!isOwner(trip, req.userId)) return res.status(403).json({ error: 'Only the trip owner can delete it' });
    await TripMessage.deleteMany({ trip: trip._id });
    await User.updateMany({ pinnedTrips: trip._id }, { $pull: { pinnedTrips: trip._id } });
    await trip.deleteOne();
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

// ---- Trip mates ----
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Owner adds a mate by email. If they already have an account they get access right away,
// otherwise the invite waits and is linked when they sign up with that email.
r.post('/:id/members', async (req, res, next) => {
  try {
    const trip = await loadTrip(req, res);
    if (!trip) return;
    if (!isOwner(trip, req.userId)) return res.status(403).json({ error: 'Only the trip owner can add mates' });
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Enter a valid email address' });
    if (email === trip.user.email) return res.status(400).json({ error: "That's you, you're already on this trip" });
    const mate = await findUserByEmail(email, '_id');
    if (!addMate(trip, { email, userId: mate?._id })) return res.status(409).json({ error: 'Already on this trip' });
    await trip.save();
    await trip.populate('members.user', PEOPLE);
    res.status(201).json({ trip });
  } catch (e) {
    next(e);
  }
});

// Owner removes a mate, or a mate leaves the trip
r.delete('/:id/members/:memberId', async (req, res, next) => {
  try {
    const trip = await loadTrip(req, res);
    if (!trip) return;
    const member = trip.members.id(req.params.memberId);
    if (!member) return res.status(404).json({ error: 'Mate not found' });
    const leaving = String(member.user?._id ?? '') === String(req.userId);
    if (!leaving && !isOwner(trip, req.userId)) return res.status(403).json({ error: 'Only the trip owner can remove mates' });
    // Drop them from anything they were tagged on or marked as having paid
    const gone = String(member._id);
    for (const item of [...trip.stays, ...trip.transports, ...trip.expenses]) {
      if (String(item.paidBy) === gone) item.paidBy = null;
      item.people = item.people.filter((p) => String(p) !== gone);
    }
    if (member.user) trip.suggestions = trip.suggestions.filter((x) => String(x.by?._id ?? x.by) !== String(member.user?._id ?? member.user));
    member.deleteOne();
    await trip.save();
    if (member.user) await User.updateOne({ _id: member.user?._id ?? member.user }, { $pull: { pinnedTrips: trip._id } });
    res.json(leaving ? { left: true } : { trip });
  } catch (e) {
    next(e);
  }
});

// ---- Invite link: everyone on the trip can read it; only the owner creates, replaces or turns it off ----
async function ownerOnly(req, res) {
  const trip = await loadTrip(req, res);
  if (!trip) return null;
  if (!isOwner(trip, req.userId)) {
    res.status(403).json({ error: 'Only the trip owner can manage the invite link' });
    return null;
  }
  return trip;
}

// Anyone on the trip can see (and share) the link once the owner has turned it on
r.get('/:id/invite', async (req, res, next) => {
  try {
    const trip = await loadTrip(req, res);
    if (!trip) return;
    const t = await Trip.findById(req.params.id, '+inviteCode').lean();
    res.json({ code: t.inviteCode || null, owner: isOwner(trip, req.userId) });
  } catch (e) {
    next(e);
  }
});

// Creates a link, or replaces it (old link stops working)
r.post('/:id/invite', async (req, res, next) => {
  try {
    if (!(await ownerOnly(req, res))) return;
    const code = crypto.randomBytes(12).toString('base64url');
    await Trip.updateOne({ _id: req.params.id }, { $set: { inviteCode: code } });
    res.json({ code });
  } catch (e) {
    next(e);
  }
});

r.delete('/:id/invite', async (req, res, next) => {
  try {
    if (!(await ownerOnly(req, res))) return;
    await Trip.updateOne({ _id: req.params.id }, { $unset: { inviteCode: 1 } });
    res.json({ code: null });
  } catch (e) {
    next(e);
  }
});

// ---- Sub-documents: stays, transports, saved, expenses ----
const DATED = ['stays', 'transports']; // these drive the trip's start/end dates

// Keep paidBy / people pointing at people who are actually on this trip
function cleanSplit(trip, body) {
  const ids = new Set([ownerId(trip), ...trip.members.map((m) => String(m._id))]);
  if ('paidBy' in body) body.paidBy = ids.has(String(body.paidBy)) ? body.paidBy : null;
  if ('people' in body) body.people = (Array.isArray(body.people) ? body.people : []).filter((p) => ids.has(String(p)));
  return body;
}
function subRoutes(path) {
  r.post(`/:id/${path}`, async (req, res, next) => {
    try {
      const trip = await loadTrip(req, res);
      if (!trip) return;
      const { _id, ...rest } = req.body || {};
      const body = cleanSplit(trip, rest);
      const iv = checkItem(path, body, body, { creating: true });
      if (iv) return res.status(400).json(iv);
      if (PLANNED.includes(path) && !isOwner(trip, req.userId)) {
        const err = trip[path].create(body).validateSync();
        if (err) return res.status(400).json({ error: err.message });
        return suggest(req, res, trip, { action: 'add', path, data: body });
      }
      trip[path].push(body);
      if (DATED.includes(path)) recomputeDates(trip);
      await trip.save();
      res.status(201).json({ trip });
    } catch (e) {
      if (e.name === 'ValidationError') return res.status(400).json({ error: friendlyValidation(e) });
      next(e);
    }
  });

  r.patch(`/:id/${path}/:subId`, async (req, res, next) => {
    try {
      const trip = await loadTrip(req, res);
      if (!trip) return;
      const doc = trip[path].id(req.params.subId);
      if (!doc) return res.status(404).json({ error: 'Item not found' });
      const { _id, ...rest } = req.body || {};
      const body = cleanSplit(trip, rest);
      const iv = checkItem(path, body, mergedItem(doc, body));
      if (iv) return res.status(400).json(iv);
      if (!isOwner(trip, req.userId)) {
        if (PLANNED.includes(path)) return suggest(req, res, trip, { action: 'update', path, subId: doc._id, data: body });
        if (path === 'saved' && 'planAt' in body) {
          const { planAt, ...direct } = body; // ticking "done" etc. still applies straight away
          if (Object.keys(direct).length) doc.set(direct);
          return suggest(req, res, trip, { action: 'update', path, subId: doc._id, data: { planAt } });
        }
      }
      doc.set(body);
      if (DATED.includes(path)) recomputeDates(trip);
      await trip.save();
      res.json({ trip });
    } catch (e) {
      if (e.name === 'ValidationError') return res.status(400).json({ error: friendlyValidation(e) });
      next(e);
    }
  });

  r.delete(`/:id/${path}/:subId`, async (req, res, next) => {
    try {
      const trip = await loadTrip(req, res);
      if (!trip) return;
      const doc = trip[path].id(req.params.subId);
      if (!doc) return res.status(404).json({ error: 'Item not found' });
      if (PLANNED.includes(path) && !isOwner(trip, req.userId)) return suggest(req, res, trip, { action: 'remove', path, subId: doc._id });
      doc.deleteOne();
      if (DATED.includes(path)) recomputeDates(trip);
      await trip.save();
      res.json({ trip });
    } catch (e) {
      next(e);
    }
  });
}

['stays', 'transports', 'saved', 'expenses'].forEach(subRoutes);

// Host approves: the change is applied as if the host made it
r.post('/:id/suggestions/:sid/approve', async (req, res, next) => {
  try {
    const trip = await loadTrip(req, res);
    if (!trip) return;
    if (!isOwner(trip, req.userId)) return res.status(403).json({ error: 'Only the host can approve suggestions' });
    const sg = trip.suggestions.id(req.params.sid);
    if (!sg) return res.status(404).json({ error: 'Suggestion not found' });
    let data = {};
    try {
      data = JSON.parse(sg.data || '{}');
    } catch {}
    const { path, action } = sg;
    if (path === 'trip') {
      const fields = pick(data, TRIP_FIELDS);
      Object.assign(trip, fields);
      if (fields.cover) trip.coverFor = placesKey(trip);
    } else if (action === 'add') {
      const { _id, ...rest } = data;
      trip[path].push(cleanSplit(trip, rest));
    } else {
      const doc = trip[path].id(sg.subId);
      if (!doc) {
        sg.deleteOne();
        await trip.save();
        return res.status(409).json({ error: 'That item was already changed or removed, so the suggestion was dropped', trip });
      }
      if (action === 'remove') doc.deleteOne();
      else {
        const { _id, ...rest } = data;
        doc.set(cleanSplit(trip, rest));
      }
    }
    if (DATED.includes(path)) recomputeDates(trip);
    sg.deleteOne();
    await trip.save();
    res.json({ trip });
  } catch (e) {
    if (e.name === 'ValidationError') return res.status(400).json({ error: friendlyValidation(e) });
    next(e);
  }
});

// Host rejects, or the mate who suggested it withdraws it
r.delete('/:id/suggestions/:sid', async (req, res, next) => {
  try {
    const trip = await loadTrip(req, res);
    if (!trip) return;
    const sg = trip.suggestions.id(req.params.sid);
    if (!sg) return res.status(404).json({ error: 'Suggestion not found' });
    const mine = String(sg.by?._id ?? sg.by) === String(req.userId);
    if (!mine && !isOwner(trip, req.userId)) return res.status(403).json({ error: 'Only the host can reject suggestions' });
    sg.deleteOne();
    await trip.save();
    res.json({ trip });
  } catch (e) {
    next(e);
  }
});

// Pin / unpin a trip on your own home page
r.post('/:id/pin', async (req, res, next) => {
  try {
    const trip = await loadTrip(req, res);
    if (!trip) return;
    const pin = req.body?.pinned !== false;
    const update = pin ? { $pull: { pinnedTrips: trip._id } } : { $pull: { pinnedTrips: trip._id } };
    await User.updateOne({ _id: req.userId }, update);
    if (pin) await User.updateOne({ _id: req.userId }, { $push: { pinnedTrips: { $each: [trip._id], $position: 0, $slice: 50 } } });
    res.json({ pinned: pin });
  } catch (e) {
    next(e);
  }
});

// ---- Group chat: everyone on the trip ----
// The app polls while the chat is open (like DMs), so this works behind any proxy.
const CHAT_PAGE = 50;
const CHAT_MAX = 2000;
const chatReadsOf = (trip) => (trip.chatReads instanceof Map ? Object.fromEntries(trip.chatReads) : trip.chatReads || {});
async function chatUnread(trip, me) {
  const since = chatReadsOf(trip)[String(me)];
  return TripMessage.countDocuments({ trip: trip._id, from: { $ne: me }, ...(since ? { createdAt: { $gt: since } } : {}) });
}
const parseCard = (c) => {
  if (!c) return null;
  try {
    return JSON.parse(decrypt(c));
  } catch {
    return null;
  }
};
// The quoted message a reply points at: who, and a short preview (or that it was unsent)
async function chatReplies(msgs) {
  const ids = [...new Set(msgs.map((m) => m.replyTo && String(m.replyTo)).filter(Boolean))];
  if (!ids.length) return new Map();
  const found = await TripMessage.find({ _id: { $in: ids } }).select('from text card poll').lean();
  return new Map(found.map((q) => {
    const card = parseCard(q.card);
    return [String(q._id), { id: String(q._id), from: String(q.from), text: (decrypt(q.text || '') || (parseCard(q.poll)?.question ? `Poll: ${parseCard(q.poll).question}` : '')).slice(0, 140), card: card ? { kind: card.kind, title: card.title } : null }];
  }));
}
const replyOut = (m, replies) => (m.replyTo ? replies.get(String(m.replyTo)) || { id: String(m.replyTo), deleted: true } : null);
const pollOut = (m, me) => {
  const p = parseCard(m.poll); // same decrypt-and-parse as cards
  if (!p) return null;
  const votes = m.votes || [];
  const voters = new Set(votes.map((v) => String(v.user)));
  return {
    question: p.question,
    multi: Boolean(p.multi),
    closed: Boolean(m.pollClosed),
    total: voters.size,
    options: p.options.map((o) => {
      const who = votes.filter((v) => v.option === o.id).map((v) => String(v.user));
      return { id: o.id, text: o.text, card: o.card || null, count: who.length, voters: who, mine: who.includes(String(me)) };
    }),
  };
};
const chatOut = (m, me, replies = new Map()) => ({
  id: String(m._id),
  poll: pollOut(m, me),
  reply: replyOut(m, replies),
  text: decrypt(m.text || ''), // .lean() results aren't decrypted automatically
  card: parseCard(m.card),
  from: String(m.from),
  mine: String(m.from) === String(me),
  at: m.createdAt,
  likes: (m.likes || []).length,
  likedByMe: (m.likes || []).some((id) => String(id) === String(me)),
});
// Who's in the chat: host + linked mates (name / photo / handle only)
const chatPeople = (trip) =>
  [trip.user, ...trip.members.map((m) => m.user)]
    .filter((u) => u && u._id)
    .map((u) => ({ id: String(u._id), name: u.name, avatar: u.avatar || '', handle: u.handle || '', host: sameId(u._id, trip.user._id) }));

r.get('/:id/chat', async (req, res, next) => {
  try {
    const trip = await loadTrip(req, res);
    if (!trip) return;
    const before = req.query.before ? new Date(String(req.query.before)) : null;
    const msgs = await TripMessage.find({ trip: trip._id, ...(before && !isNaN(before) ? { createdAt: { $lt: before } } : {}) })
      .sort({ createdAt: -1 })
      .limit(CHAT_PAGE)
      .lean();
    const replies = await chatReplies(msgs);
    res.json({
      title: trip.title,
      people: chatPeople(trip),
      messages: msgs.reverse().map((m) => chatOut(m, req.userId, replies)),
      more: msgs.length === CHAT_PAGE,
    });
  } catch (e) {
    next(e);
  }
});

// Shared cards are built here from the trip's own data (never trusted from the client), as a snapshot
// of how the item looked when it was shared. `tz` is the sender's getTimezoneOffset() so days/times
// read the way they see them.
const CARD_MODES = { flight: 'Flight', train: 'Train', bus: 'Bus', car: 'Car', ferry: 'Ferry', other: 'Travel' };
function buildCard(trip, card, tz) {
  const off = Math.max(-840, Math.min(840, Number(tz) || 0));
  const local = (d) => new Date(new Date(d).getTime() - off * 60000);
  const dayOf = (d) => local(d).toISOString().slice(0, 10);
  const fDay = (d) => local(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  const fTime = (d) => local(d).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
  const find = (list) => (mongoose.isValidObjectId(card?.id) ? list.id(card.id) : null);
  const kind = card?.kind;
  if (kind === 'stay') {
    const s = find(trip.stays);
    if (!s) return null;
    const n = s.checkIn && s.checkOut ? Math.max(1, Math.round((new Date(s.checkOut) - new Date(s.checkIn)) / 86400000)) : null;
    return { kind, id: String(s._id), title: s.name, sub: [s.city, s.checkIn && `${fDay(s.checkIn)} – ${fDay(s.checkOut)}`, n && `${n} night${n === 1 ? '' : 's'}`].filter(Boolean).join(' · '), link: s.link || '' };
  }
  if (kind === 'travel') {
    const t = find(trip.transports);
    if (!t) return null;
    return { kind, id: String(t._id), mode: t.mode, title: `${t.from} → ${t.to}`, sub: [CARD_MODES[t.mode] || 'Travel', t.depart && `${fDay(t.depart)}, ${fTime(t.depart)}`].filter(Boolean).join(' · ') };
  }
  if (kind === 'place') {
    const p = find(trip.saved);
    if (!p) return null;
    return { kind, id: String(p._id), category: p.category || '', title: p.name, sub: [p.area, p.planAt && `${fDay(p.planAt)}, ${fTime(p.planAt)}`].filter(Boolean).join(' · '), mapsUrl: p.mapsUrl || '' };
  }
  if (kind === 'day') {
    const date = String(card.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const items = [
      ...trip.transports.filter((t) => t.depart).map((t) => ({ at: t.depart, title: `${t.from} → ${t.to}`, icon: t.mode })),
      ...trip.stays.filter((s) => s.checkIn).map((s) => ({ at: s.checkIn, title: `Check-in at ${s.name}`, icon: 'stay' })),
      ...trip.saved.filter((p) => p.planAt).map((p) => ({ at: p.planAt, title: p.name, icon: 'place' })),
    ]
      .filter((e) => dayOf(e.at) === date)
      .sort((a, b) => new Date(a.at) - new Date(b.at));
    if (!items.length) return null;
    const start = trip.startDate ? dayOf(trip.startDate) : null;
    const n = start ? Math.round((new Date(date) - new Date(start)) / 86400000) + 1 : null;
    return {
      kind,
      date,
      title: `${n >= 1 ? `Day ${n} · ` : ''}${fDay(items[0].at)}`,
      items: items.slice(0, 10).map((e) => ({ time: fTime(e.at), title: e.title, icon: e.icon })),
      more: Math.max(0, items.length - 10),
    };
  }
  return null;
}

r.post('/:id/chat', async (req, res, next) => {
  try {
    const trip = await loadTrip(req, res);
    if (!trip) return;
    const text = String(req.body?.text ?? '').trim();
    let card = null;
    if (req.body?.card) {
      card = buildCard(trip, req.body.card, req.body.tz);
      if (!card) return res.status(400).json({ error: "That item isn't on this trip any more" });
    }
    let poll = null;
    if (req.body?.poll) {
      const q = String(req.body.poll.question || '').trim();
      if (!q) return res.status(400).json({ error: 'Ask a question for the poll' });
      if (q.length > 140) return res.status(400).json({ error: 'Keep the question under 140 characters' });
      const raw = Array.isArray(req.body.poll.options) ? req.body.poll.options.slice(0, 6) : [];
      const options = [];
      for (const [i, o] of raw.entries()) {
        if (o?.card) {
          const c = buildCard(trip, o.card, req.body.tz);
          if (!c) return res.status(400).json({ error: "One of the options isn't on this trip any more" });
          options.push({ id: `o${i}`, text: c.title.slice(0, 80), card: c });
        } else {
          const t = String(o?.text || '').trim();
          if (t) options.push({ id: `o${i}`, text: t.slice(0, 80) });
        }
      }
      if (options.length < 2) return res.status(400).json({ error: 'A poll needs at least 2 options' });
      if (new Set(options.map((o) => o.text.toLowerCase())).size !== options.length) return res.status(400).json({ error: 'Two options are the same' });
      poll = { question: q, multi: Boolean(req.body.poll.multi), options };
    }
    if (!text && !card && !poll) return res.status(400).json({ error: 'Write a message first' });
    if (text.length > CHAT_MAX) return res.status(400).json({ error: `Messages can be up to ${CHAT_MAX} characters` });
    // a reply must point at a message in this same chat
    const rid = req.body?.replyTo;
    const replyTo = rid && mongoose.isValidObjectId(rid) && (await TripMessage.exists({ _id: rid, trip: trip._id })) ? rid : null;
    const msg = await TripMessage.create({
      trip: trip._id,
      from: req.userId,
      text: poll ? '' : text,
      replyTo,
      ...(card && !poll ? { card: JSON.stringify(card) } : {}),
      ...(poll ? { poll: JSON.stringify(poll), votes: [] } : {}),
    });
    await Trip.updateOne({ _id: trip._id }, { $set: { [`chatReads.${req.userId}`]: msg.createdAt } });
    res.status(201).json({ message: chatOut(msg, req.userId, await chatReplies([msg])) });
  } catch (e) {
    next(e);
  }
});

r.post('/:id/chat/read', async (req, res, next) => {
  try {
    const trip = await loadTrip(req, res);
    if (!trip) return;
    await Trip.updateOne({ _id: trip._id }, { $set: { [`chatReads.${req.userId}`]: new Date() } });
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

async function chatMessage(req, res) {
  const trip = await loadTrip(req, res);
  if (!trip) return null;
  const msg = mongoose.isValidObjectId(req.params.mid) && (await TripMessage.findOne({ _id: req.params.mid, trip: trip._id }));
  if (!msg) {
    res.status(404).json({ error: 'Message not found' });
    return null;
  }
  return { trip, msg };
}

// Vote: tap an option. Single choice moves your vote; multi choice toggles it. Tapping your vote again removes it.
r.post('/:id/chat/:mid/vote', async (req, res, next) => {
  try {
    const found = await chatMessage(req, res);
    if (!found) return;
    const { msg } = found;
    const p = parseCard(msg.poll);
    if (!p) return res.status(400).json({ error: "That message isn't a poll" });
    if (msg.pollClosed) return res.status(400).json({ error: 'This poll is closed' });
    const option = String(req.body?.option || '');
    if (!p.options.some((o) => o.id === option)) return res.status(400).json({ error: 'Pick one of the options' });
    const me = String(req.userId);
    const mine = (msg.votes || []).filter((v) => String(v.user) === me);
    const had = mine.some((v) => v.option === option);
    let votes = (msg.votes || []).filter((v) => !(String(v.user) === me && (p.multi ? v.option === option : true)));
    if (!had) votes = [...votes, { user: req.userId, option }];
    msg.votes = votes;
    await msg.save();
    res.json({ message: chatOut(msg, req.userId, await chatReplies([msg])) });
  } catch (e) {
    next(e);
  }
});

// Close a poll (whoever made it, or the host): votes are frozen
r.post('/:id/chat/:mid/close', async (req, res, next) => {
  try {
    const found = await chatMessage(req, res);
    if (!found) return;
    const { trip, msg } = found;
    if (!msg.poll) return res.status(400).json({ error: "That message isn't a poll" });
    if (!sameId(msg.from, req.userId) && !isOwner(trip, req.userId)) return res.status(403).json({ error: 'Only whoever made the poll or the host can close it' });
    msg.pollClosed = true;
    await msg.save();
    res.json({ message: chatOut(msg, req.userId, await chatReplies([msg])) });
  } catch (e) {
    next(e);
  }
});

// Double-tap heart: toggles my like
r.post('/:id/chat/:mid/like', async (req, res, next) => {
  try {
    const found = await chatMessage(req, res);
    if (!found) return;
    const { msg } = found;
    const me = String(req.userId);
    msg.likes = msg.likes.some((id) => String(id) === me) ? msg.likes.filter((id) => String(id) !== me) : [...msg.likes, req.userId];
    await msg.save();
    res.json({ message: chatOut(msg, req.userId, await chatReplies([msg])) });
  } catch (e) {
    next(e);
  }
});

// Unsend: your own messages; the host can also remove any message from the group
r.delete('/:id/chat/:mid', async (req, res, next) => {
  try {
    const found = await chatMessage(req, res);
    if (!found) return;
    const { trip, msg } = found;
    if (!sameId(msg.from, req.userId) && !isOwner(trip, req.userId)) return res.status(403).json({ error: 'You can only unsend your own messages' });
    await msg.deleteOne();
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

export { loadTrip };
export default r;
