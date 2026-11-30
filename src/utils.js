export const STAY_KINDS = { hotel: '', airbnb: '', hostel: '', resort: '', villa: '', other: '' };
export const MODES = { flight: '', train: '', bus: '', car: '', ferry: '', other: '' };

export const CATEGORIES = [
  { id: 'beach', label: 'Beaches', icon: '', hidden: true },
  { id: 'cafe', label: 'Cafes', icon: '' },
  { id: 'restaurant', label: 'Food', icon: '' },
  { id: 'bar', label: 'Bars', icon: '' },
  { id: 'party', label: 'Parties', icon: '' },
  { id: 'event', label: 'Events', icon: '', hidden: true },
  { id: 'activity', label: 'Activities', icon: '' },
  { id: 'sight', label: 'Sights', icon: '', hidden: true },
  { id: 'shopping', label: 'Shopping', icon: '' },
  { id: 'wellness', label: 'Wellness', icon: '' },
];
export const catIcon = (id) => CATEGORIES.find((c) => c.id === id)?.icon || '';

export const fmtDay = (d) =>
  d ? new Date(d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) : '';
export const fmtTime = (d) => (d ? new Date(d).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : '');
export const fmtRange = (a, b) => {
  if (!a) return 'Dates TBD';
  const opts = { day: 'numeric', month: 'short' };
  const s = new Date(a).toLocaleDateString(undefined, opts);
  const e = b ? new Date(b).toLocaleDateString(undefined, { ...opts, year: 'numeric' }) : '';
  return e ? `${s} – ${e}` : s;
};
export const nights = (a, b) => Math.max(0, Math.round((new Date(b) - new Date(a)) / 86400000));

// <input type="date"> value from a Date (uses UTC day, matches how dates are saved)
export const toDateInput = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
// <input type="datetime-local"> value in the user's local time
export const toLocalInput = (d) => {
  if (!d) return '';
  const x = new Date(d);
  return new Date(x.getTime() - x.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
export const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);

export const dayKey = (d) => new Date(d).toISOString().slice(0, 10);

export function daysBetween(a, b) {
  if (!a || !b) return [];
  const out = [];
  const d = new Date(dayKey(a));
  const end = new Date(dayKey(b));
  while (d <= end && out.length < 60) {
    out.push(dayKey(d));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

export const money = (n) => (n == null || n === '' ? '' : `₹${Number(n).toLocaleString('en-IN')}`);

// ---------- People & cost splitting ----------
// Everyone on a trip. `id` is what paidBy / people point at: the owner's user id or a member's _id.
export function tripPeople(trip) {
  return [
    { id: String(trip.user?._id), userId: String(trip.user?._id), name: trip.user?.name || 'Owner', avatar: trip.user?.avatar || '', owner: true },
    ...(trip.members || []).map((m) => ({
      id: String(m._id),
      userId: m.user ? String(m.user._id) : null,
      // Emails are private: the server only sends a pending invite's email to the trip owner
      name: m.user?.name || (m.email ? m.email.split('@')[0] : 'Invited mate'),
      avatar: m.user?.avatar || '',
      handle: m.user?.handle || '',
      pending: !m.user,
    })),
  ];
}
export const myPersonId = (trip, me) => tripPeople(trip).find((p) => p.userId === String(me?.id))?.id;

// Every priced thing on the trip, oldest first
export function costItems(trip) {
  return [
    ...trip.stays.filter((s) => s.price > 0).map((s) => ({ kind: 'stay', item: s, title: s.name, icon: STAY_KINDS[s.kind], amount: s.price, at: s.checkIn })),
    ...trip.transports.filter((t) => t.price > 0).map((t) => ({ kind: 'transport', item: t, title: `${t.from} → ${t.to}`, icon: MODES[t.mode], amount: t.price, at: t.depart })),
    ...(trip.expenses || []).map((e) => ({ kind: 'expense', item: e, title: e.title, icon: '', amount: e.amount, at: e.date })),
  ]
    .map((c) => ({ ...c, paidBy: c.item.paidBy ? String(c.item.paidBy) : null, people: (c.item.people || []).map(String) }))
    .sort((a, b) => new Date(a.at) - new Date(b.at));
}

// Who's in on an item (empty list = everyone)
export const splitAmong = (c, people) => {
  const ids = people.map((p) => p.id);
  const who = c.people.filter((id) => ids.includes(id));
  return who.length ? who : ids;
};

// Shares, payments and the fewest transfers to settle up.
// Items with no "paid by" count towards everyone's share but are left out of settle-up.
export function splitBudget(trip) {
  const people = tripPeople(trip);
  const per = Object.fromEntries(people.map((p) => [p.id, { share: 0, paid: 0, owesForPaid: 0 }]));
  let total = 0;
  let untracked = 0;
  for (const c of costItems(trip)) {
    const who = splitAmong(c, people);
    const each = c.amount / who.length;
    total += c.amount;
    who.forEach((id) => (per[id].share += each));
    if (c.paidBy && per[c.paidBy]) {
      per[c.paidBy].paid += c.amount;
      who.forEach((id) => (per[id].owesForPaid += each));
    } else untracked += c.amount;
  }
  for (const id in per) per[id].balance = per[id].paid - per[id].owesForPaid; // + is owed money, − owes

  const owed = people.map((p) => ({ id: p.id, v: per[p.id].balance })).filter((x) => x.v > 0.5).sort((a, b) => b.v - a.v);
  const owing = people.map((p) => ({ id: p.id, v: -per[p.id].balance })).filter((x) => x.v > 0.5).sort((a, b) => b.v - a.v);
  const transfers = [];
  let i = 0;
  let j = 0;
  while (i < owing.length && j < owed.length) {
    const amt = Math.min(owing[i].v, owed[j].v);
    if (Math.round(amt) > 0) transfers.push({ from: owing[i].id, to: owed[j].id, amount: Math.round(amt) });
    owing[i].v -= amt;
    owed[j].v -= amt;
    if (owing[i].v < 0.5) i++;
    if (owed[j].v < 0.5) j++;
  }
  return { people, per, total, untracked, transfers };
}
