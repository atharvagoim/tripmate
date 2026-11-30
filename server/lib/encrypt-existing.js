// One-time (and safe to repeat) migration: encrypt private data saved before encryption existed.
// Runs at startup; when everything is already encrypted the queries find nothing and it's a no-op.
import mongoose from 'mongoose';
import { encrypt, isEncrypted, normEmail, emailIndex } from './crypto.js';

const NOT_ENC = { $exists: true, $type: 'string', $not: /^enc1:/, $ne: '' };
const encField = (v) => (typeof v === 'string' && v && !isEncrypted(v) ? encrypt(v) : v);
const encEmail = (v) => (typeof v === 'string' && v && !isEncrypted(v) ? encrypt(normEmail(v)) : v);

export async function encryptExisting() {
  const db = mongoose.connection.db;
  const done = { users: 0, trips: 0, messages: 0, conversations: 0 };

  // Users: email -> encrypted + blind index
  for (const u of await db.collection('users').find({ $or: [{ email: NOT_ENC }, { emailHash: { $exists: false } }] }).project({ email: 1 }).toArray()) {
    const plain = isEncrypted(u.email) ? null : normEmail(u.email);
    const set = { emailHash: plain ? emailIndex(plain) : u.emailHash };
    if (plain) set.email = encrypt(plain);
    if (!set.emailHash) continue; // already encrypted but missing its index: can't rebuild without decrypting here
    await db.collection('users').updateOne({ _id: u._id }, { $set: set });
    done.users++;
  }

  // Trips: invite emails, stay/transport booking details, expense notes
  const tripQuery = {
    $or: [
      { 'members.email': NOT_ENC },
      { 'stays.address': NOT_ENC }, { 'stays.confirmation': NOT_ENC }, { 'stays.link': NOT_ENC }, { 'stays.notes': NOT_ENC },
      { 'transports.pnr': NOT_ENC }, { 'transports.link': NOT_ENC }, { 'transports.notes': NOT_ENC },
      { 'expenses.notes': NOT_ENC },
    ],
  };
  for (const t of await db.collection('trips').find(tripQuery).project({ members: 1, stays: 1, transports: 1, expenses: 1 }).toArray()) {
    const members = (t.members || []).map((m) => {
      if (isEncrypted(m.email)) return m;
      const plain = normEmail(m.email);
      return { ...m, email: encEmail(plain), emailHash: emailIndex(plain) };
    });
    const stays = (t.stays || []).map((s) => ({ ...s, address: encField(s.address), confirmation: encField(s.confirmation), link: encField(s.link), notes: encField(s.notes) }));
    const transports = (t.transports || []).map((x) => ({ ...x, pnr: encField(x.pnr), link: encField(x.link), notes: encField(x.notes) }));
    const expenses = (t.expenses || []).map((x) => ({ ...x, notes: encField(x.notes) }));
    await db.collection('trips').updateOne({ _id: t._id }, { $set: { members, stays, transports, expenses } });
    done.trips++;
  }

  // DMs: message text and the inbox preview
  for (const m of await db.collection('messages').find({ text: NOT_ENC }).project({ text: 1 }).toArray()) {
    await db.collection('messages').updateOne({ _id: m._id }, { $set: { text: encrypt(m.text) } });
    done.messages++;
  }
  for (const c of await db.collection('conversations').find({ 'last.text': NOT_ENC }).project({ 'last.text': 1 }).toArray()) {
    await db.collection('conversations').updateOne({ _id: c._id }, { $set: { 'last.text': encrypt(c.last.text) } });
    done.conversations++;
  }
  return done;
}
