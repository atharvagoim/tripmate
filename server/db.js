// All Mongoose models in one place
import mongoose from 'mongoose';
import { encrypt, decrypt, isEncrypted, normEmail, emailIndex } from './lib/crypto.js';

const { Schema } = mongoose;

// Private fields are encrypted on save and decrypted when read from a document (see lib/crypto.js).
// .lean() queries skip this, so code reading those fields from lean results calls decrypt() itself.
const secret = { set: encrypt, get: decrypt };
// Emails: normalised, encrypted, plus a searchable blind index (emailHash) set before saving
const secretEmail = { set: (v) => (isEncrypted(v) ? v : encrypt(normEmail(v))), get: decrypt };
const withGetters = (schema) => {
  schema.set('toJSON', { getters: true, virtuals: false });
  schema.set('toObject', { getters: true, virtuals: false });
  return schema;
};

// ---------- User ----------
const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, ...secretEmail }, // encrypted
    emailHash: { type: String, unique: true, sparse: true }, // HMAC of the email, for login lookups
    passwordHash: { type: String, required: true },
    homeCity: { type: String, trim: true, default: '' },
    avatar: { type: String, default: '' }, // small square JPEG/PNG/WebP as a data URL (resized in the browser)
    // Public @handle, made from the name (never from the email, which stays private)
    handle: { type: String, trim: true, lowercase: true, unique: true, sparse: true },
    // Trips pinned to the top of this person's home page (newest pin first)
    pinnedTrips: { type: [Schema.Types.ObjectId], default: [] },
    // When the @username was last changed (sign-up doesn't count): it can change once every 14 days
    handleChangedAt: { type: Date, default: undefined },
    // Date of birth "YYYY-MM-DD" (encrypted). Set once, never changed (see the pre-save guard below).
    dob: { type: String, default: undefined, ...secret },
    ageVerifiedAt: { type: Date, default: undefined },
    // Which version of the Terms / Privacy Policy they accepted, and when
    termsVersion: { type: String, default: undefined },
    termsAcceptedAt: { type: Date, default: undefined },
    // Password reset: only a SHA-256 of the emailed token is kept, valid until resetExpires, used once
    resetHash: { type: String, default: undefined, index: { sparse: true } },
    resetExpires: { type: Date, default: undefined },
    resetSentAt: { type: Date, default: undefined },
  },
  { timestamps: true }
);
// Date of birth can be set once and then never changed (it's encrypted, so compare the decrypted value)
userSchema.post('init', function rememberDob() {
  this.$locals.dobAtLoad = this.dob || null;
});
userSchema.pre('save', function dobIsPermanent() {
  if (!this.isNew && this.$locals.dobAtLoad && this.isModified('dob') && this.dob !== this.$locals.dobAtLoad) {
    throw new Error("Date of birth can't be changed");
  }
});
userSchema.pre('validate', function setEmailHash() {
  if (this.isModified('email') || !this.emailHash) this.emailHash = emailIndex(this.email);
});
withGetters(userSchema);

export const User = mongoose.model('User', userSchema);
export const findUserByEmail = (email, fields) => User.findOne({ emailHash: emailIndex(email) }, fields);

// "Jason Duval" -> "jason.duval" (then "jason.duval2", ... if taken)
const handleBase = (name) =>
  (name || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 20) || 'traveller';

// Username rules: 3–20 of a-z 0-9 . _ ; no dot at either end, no ".."; a few names are reserved.
// Returns { handle } (cleaned) or { error }.
const RESERVED = new Set(['admin', 'administrator', 'tripmate', 'trip.mate', 'support', 'help', 'root', 'system', 'official', 'staff', 'moderator', 'api', 'me', 'you', 'null', 'undefined', 'settings', 'profile', 'messages', 'login', 'signup', 'join', 'trips']);
export function checkHandle(input) {
  const h = String(input ?? '').trim().replace(/^@+/, '').toLowerCase();
  if (!h) return { error: 'Pick a username' };
  if (h.length < 3) return { error: 'Usernames need at least 3 characters' };
  if (h.length > 20) return { error: 'Usernames can be up to 20 characters' };
  if (!/^[a-z0-9._]+$/.test(h)) return { error: 'Use only letters, numbers, dots and underscores' };
  if (/^\.|\.$/.test(h)) return { error: "Usernames can't start or end with a dot" };
  if (h.includes('..')) return { error: "Usernames can't have two dots in a row" };
  if (RESERVED.has(h)) return { error: "That username isn't available" };
  return { handle: h };
}
export const handleTaken = (h, exceptId) => User.exists({ handle: h, ...(exceptId ? { _id: { $ne: exceptId } } : {}) });

export async function uniqueHandle(name, exceptId) {
  const base = handleBase(name);
  for (let i = 0; i < 40; i++) {
    const h = i === 0 ? base : `${base}${i < 10 ? i + 1 : Math.floor(100 + Math.random() * 9900)}`;
    if (!(await User.exists({ handle: h, ...(exceptId ? { _id: { $ne: exceptId } } : {}) }))) return h;
  }
  return `${base}.${Date.now().toString(36)}`;
}

// Give every older account a handle (run once at startup; cheap when nothing is missing)
export async function backfillHandles() {
  const missing = await User.find({ $or: [{ handle: { $exists: false } }, { handle: '' }, { handle: null }] }).select('name');
  for (const u of missing) {
    u.handle = await uniqueHandle(u.name, u._id);
    await u.save();
  }
  return missing.length;
}

// ---------- Trip ----------
const staySchema = new Schema({
  kind: { type: String, enum: ['hotel', 'airbnb', 'hostel', 'resort', 'villa', 'other'], default: 'hotel' },
  name: { type: String, required: true, trim: true },
  address: { type: String, trim: true, default: '', ...secret }, // encrypted
  city: { type: String, required: true, trim: true },
  checkIn: { type: Date, required: true },
  checkOut: { type: Date, required: true },
  confirmation: { type: String, trim: true, default: '', ...secret }, // encrypted
  price: { type: Number, default: null },
  link: { type: String, trim: true, default: '', ...secret }, // encrypted
  notes: { type: String, trim: true, default: '', ...secret }, // encrypted
  // Who paid and who it's for. Ids are trip person ids: the owner's user id or a member's _id.
  // An empty `people` list means everyone on the trip.
  paidBy: { type: Schema.Types.ObjectId, default: null },
  people: { type: [Schema.Types.ObjectId], default: [] },
});

const transportSchema = new Schema({
  mode: { type: String, enum: ['flight', 'train', 'bus', 'car', 'ferry', 'other'], required: true },
  from: { type: String, required: true, trim: true },
  to: { type: String, required: true, trim: true },
  depart: { type: Date, required: true },
  arrive: { type: Date, default: null },
  carrier: { type: String, trim: true, default: '' }, // IndiGo, Rajdhani, Zoomcar...
  number: { type: String, trim: true, default: '' }, // flight / train no.
  pnr: { type: String, trim: true, default: '', ...secret }, // encrypted
  seat: { type: String, trim: true, default: '' },
  price: { type: Number, default: null },
  link: { type: String, trim: true, default: '', ...secret }, // encrypted
  notes: { type: String, trim: true, default: '', ...secret }, // encrypted
  // Who paid and who it's for. Ids are trip person ids: the owner's user id or a member's _id.
  // An empty `people` list means everyone on the trip.
  paidBy: { type: Schema.Types.ObjectId, default: null },
  people: { type: [Schema.Types.ObjectId], default: [] },
});

// Anything else the group spends on: dinners, scooter rental, tickets...
const expenseSchema = new Schema({
  title: { type: String, required: true, trim: true },
  amount: { type: Number, required: true, min: 0 },
  date: { type: Date, default: Date.now },
  notes: { type: String, trim: true, default: '', ...secret }, // encrypted
  // Who paid and who it's for. Ids are trip person ids: the owner's user id or a member's _id.
  // An empty `people` list means everyone on the trip.
  paidBy: { type: Schema.Types.ObjectId, default: null },
  people: { type: [Schema.Types.ObjectId], default: [] },
});

const savedSchema = new Schema({
  stayId: { type: Schema.Types.ObjectId, default: null },
  category: String,
  name: { type: String, required: true },
  description: String,
  area: String,
  bestTime: String,
  priceLevel: String,
  date: String,
  mapsUrl: String,
  rating: Number,
  address: String,
  done: { type: Boolean, default: false },
  // When it's on the itinerary (null = only saved)
  planAt: { type: Date, default: null },
  savedAt: { type: Date, default: Date.now },
});

// A change a trip mate proposed. Only the host's changes apply directly; everyone else's wait here
// until the host approves (applied) or rejects (dropped). `data` is the proposed fields as JSON,
// encrypted because it can hold booking details.
const suggestionSchema = new Schema({
  by: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  action: { type: String, enum: ['add', 'update', 'remove'], required: true },
  path: { type: String, enum: ['trip', 'stays', 'transports', 'saved'], required: true },
  subId: { type: Schema.Types.ObjectId, default: null },
  data: { type: String, default: '{}', ...secret }, // encrypted JSON
  createdAt: { type: Date, default: Date.now },
});

// A trip mate. `user` is null until someone signs up with that email, then it's linked.
const memberSchema = new Schema({
  email: { type: String, required: true, ...secretEmail }, // encrypted
  emailHash: { type: String, default: '' }, // blind index, links the invite when they sign up
  user: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  addedAt: { type: Date, default: Date.now },
});

const tripSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true }, // owner
    members: [memberSchema],
    title: { type: String, required: true, trim: true },
    origin: { type: String, trim: true, default: '' }, // where you're travelling from
    destination: { type: String, trim: true, default: '' },
    startDate: { type: Date, default: null },
    endDate: { type: Date, default: null },
    travellers: { type: Number, default: 1, min: 1 },
    vibe: { type: String, trim: true, default: '' }, // "chill beaches + nightlife"
    budget: { type: String, enum: ['budget', 'mid', 'luxury'], default: 'mid' },
    coverEmoji: { type: String, default: '' },
    // Cover drawing (public/scenes), picked automatically from the trip name / destination in the trip form
    cover: {
      type: String,
      enum: ['beach', 'mountains', 'snow', 'city', 'heritage', 'europe', 'american', 'japan', 'japancity', 'indiantown', 'indiacity', 'rajasthan', 'middleeast', 'seasia', 'desert', 'lake', 'waterfall', 'forest', 'countryside'],
      default: undefined,
    },
    coverFor: { type: String, default: undefined }, // the places the cover was picked for (see media.js)
    stays: [staySchema],
    transports: [transportSchema],
    saved: [savedSchema],
    expenses: [expenseSchema],
    suggestions: [suggestionSchema],
    chatReads: { type: Map, of: Date, default: {} }, // userId -> when they last read the group chat
    inviteCode: { type: String, default: undefined, select: false }, // shareable join link, owner only
  },
  { timestamps: true }
);
tripSchema.index({ 'members.user': 1 });
tripSchema.index({ 'members.emailHash': 1 });
tripSchema.index({ inviteCode: 1 }, { unique: true, sparse: true });

memberSchema.pre('validate', function setEmailHash() {
  if (this.isModified('email') || !this.emailHash) this.emailHash = emailIndex(this.email);
});
[staySchema, transportSchema, expenseSchema, memberSchema, suggestionSchema, tripSchema].forEach(withGetters);

export const Trip = mongoose.model('Trip', tripSchema);

// ---------- Property (static hotel content cache) ----------
// Static hotel content from LiteAPI (name, location, photo, stars, rating). Prices are never stored here.
const propertySchema = new mongoose.Schema(
  {
    _id: String, // LiteAPI hotel id, e.g. "lp1a2b3"
    name: String,
    kind: String, // hotel | resort | hostel | villa | apartment | guesthouse
    stars: Number,
    rating: Number,
    reviewCount: Number,
    address: String,
    city: String,
    country: String,
    lat: Number,
    lng: Number,
    photo: String,
    thumbnail: String,
    description: String,
    areas: [String], // preset area keys this property falls in
  },
  { timestamps: true }
);
propertySchema.index({ areas: 1 });
propertySchema.index({ city: 1 });

export const Property = mongoose.model('Property', propertySchema);

// ---------- Generic TTL cache ----------
// Generic key/value cache with automatic expiry (Mongo TTL index)
const cacheSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  value: mongoose.Schema.Types.Mixed,
  expiresAt: { type: Date, required: true },
});
cacheSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Cache = mongoose.model('Cache', cacheSchema);

export async function cached(key, ttlSeconds, producer) {
  const hit = await Cache.findOne({ key, expiresAt: { $gt: new Date() } }).lean();
  if (hit) return hit.value;
  const value = await producer();
  await Cache.updateOne(
    { key },
    { key, value, expiresAt: new Date(Date.now() + ttlSeconds * 1000) },
    { upsert: true }
  );
  return value;
}

// ---------- Direct messages ----------
// One conversation per pair of people. `key` is the two user ids sorted and joined, so it's unique per pair.
const conversationSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    members: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    last: { text: { type: String, ...secret }, from: Schema.Types.ObjectId, at: Date }, // inbox preview (encrypted)
    reads: { type: Map, of: Date, default: {} }, // userId -> when they last read it ("Seen")
  },
  { timestamps: true }
);
conversationSchema.index({ members: 1, updatedAt: -1 });
withGetters(conversationSchema);
export const Conversation = mongoose.model('Conversation', conversationSchema);

const messageSchema = new Schema(
  {
    conv: { type: Schema.Types.ObjectId, ref: 'Conversation', required: true },
    from: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    text: { type: String, required: true, ...secret }, // encrypted (length is checked in the route)
    replyTo: { type: Schema.Types.ObjectId, default: null }, // an earlier message in the same chat
    likes: [{ type: Schema.Types.ObjectId }], // double-tap hearts
  },
  { timestamps: true }
);
messageSchema.index({ conv: 1, createdAt: -1 });
withGetters(messageSchema);
export const Message = mongoose.model('Message', messageSchema);

// ---------- Follows (Instagram style) ----------
// One document per "follower follows following". Public profile only: nothing private is exposed by this.
const followSchema = new Schema(
  {
    follower: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    following: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);
followSchema.index({ follower: 1, following: 1 }, { unique: true });
followSchema.index({ following: 1, createdAt: -1 });
export const Follow = mongoose.model('Follow', followSchema);

// ---------- Trip group chat ----------
// Everyone on the trip (host + mates) can read and post. Only current members get in (checked in the route).
const tripMessageSchema = new Schema(
  {
    trip: { type: Schema.Types.ObjectId, ref: 'Trip', required: true },
    from: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    text: { type: String, default: '', ...secret }, // encrypted (length is checked in the route)
    // A shared trip item (stay / travel / place / itinerary day) as encrypted JSON, built by the server
    card: { type: String, default: undefined, ...secret },
    replyTo: { type: Schema.Types.ObjectId, default: null }, // an earlier message in the same chat
    likes: [{ type: Schema.Types.ObjectId }],
    // A poll: question + options as encrypted JSON {question, multi, options:[{id, text, card?}]}; votes in the clear
    // (who picked which option id, no text), so counting doesn't need decrypting.
    poll: { type: String, default: undefined, ...secret },
    votes: { type: [{ _id: false, user: Schema.Types.ObjectId, option: String }], default: undefined },
    pollClosed: { type: Boolean, default: undefined },
  },
  { timestamps: true }
);
tripMessageSchema.index({ trip: 1, createdAt: -1 });
withGetters(tripMessageSchema);
export const TripMessage = mongoose.model('TripMessage', tripMessageSchema);
