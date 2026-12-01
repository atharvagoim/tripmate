// Input rules for everything users can type. Each check returns null when fine, or { error, field } with a message
// that can be shown as-is. Values are checked before saving (encrypted fields can't be length-checked afterwards).

const MAX_MONEY = 100000000; // ₹10 crore
const URL_RE = /^https?:\/\/[^\s/$.?#][^\s]*$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const bad = (field, error) => ({ error, field });
const str = (v) => (v === undefined || v === null ? '' : String(v)).trim();

function text(body, field, label, { max, required = false } = {}) {
  if (!(field in body) && !required) return null;
  const v = str(body[field]);
  if (required && !v) return bad(field, `${label} is required`);
  if (max && v.length > max) return bad(field, `${label} can be up to ${max} characters`);
  return null;
}
function url(body, field, label) {
  if (!(field in body)) return null;
  const v = str(body[field]);
  if (!v) return null;
  if (v.length > 500 || !URL_RE.test(v)) return bad(field, `${label} must be a web address starting with http:// or https://`);
  return null;
}
function money(body, field, label, { required = false, positive = false } = {}) {
  if (!(field in body) && !required) return null;
  const v = body[field];
  if (v === null || v === '' || v === undefined) return required ? bad(field, `${label} is required`) : null;
  const n = Number(v);
  if (!Number.isFinite(n)) return bad(field, `${label} must be a number`);
  if (positive ? n <= 0 : n < 0) return bad(field, positive ? `${label} must be more than zero` : `${label} can't be negative`);
  if (n > MAX_MONEY) return bad(field, `${label} looks too large`);
  return null;
}
const isDate = (v) => v !== null && v !== '' && v !== undefined && !Number.isNaN(new Date(v).getTime());
function date(body, field, label, { required = false } = {}) {
  if (!(field in body) && !required) return null;
  const v = body[field];
  if (v === null || v === '' || v === undefined) return required ? bad(field, `${label} is required`) : null;
  if (!isDate(v)) return bad(field, `${label} isn't a valid date`);
  const y = new Date(v).getUTCFullYear();
  if (y < 1990 || y > 2100) return bad(field, `${label} should be between 1990 and 2100`);
  return null;
}
const first = (...checks) => checks.find(Boolean) || null;

// ---- Accounts ----
export function checkName(v) {
  const s = str(v);
  if (!s) return bad('name', 'Name is required');
  if (s.length > 60) return bad('name', 'Name can be up to 60 characters');
  if (!/\p{L}/u.test(s)) return bad('name', 'Name needs at least one letter');
  if (/[<>{}]/.test(s)) return bad('name', "Name can't contain < > { }");
  return null;
}
export function checkEmail(v) {
  const s = str(v);
  if (!s) return bad('email', 'Email is required');
  if (s.length > 254 || !EMAIL_RE.test(s)) return bad('email', "That doesn't look like an email address");
  return null;
}
// New passwords: 8–128 characters with at least one letter and one number
export function checkPassword(v, field = 'password') {
  const s = String(v ?? '');
  if (s.length < 8) return bad(field, 'Password must be at least 8 characters');
  if (s.length > 128) return bad(field, 'Password can be up to 128 characters');
  if (!/\p{L}/u.test(s)) return bad(field, 'Password needs at least one letter');
  if (!/\d/.test(s)) return bad(field, 'Password needs at least one number');
  return null;
}
export const checkHomeCity = (v) => (str(v).length > 80 ? bad('homeCity', 'Home city can be up to 80 characters') : null);

// ---- Trip details ----
export function checkTrip(body, { creating = false } = {}) {
  return first(
    text(body, 'title', 'Trip name', { max: 80, required: creating }),
    'title' in body && !str(body.title) ? bad('title', 'Trip name is required') : null,
    text(body, 'origin', 'Travelling from', { max: 100 }),
    text(body, 'destination', 'Destination', { max: 100 }),
    date(body, 'startDate', 'Start date'),
    date(body, 'endDate', 'End date'),
    isDate(body.startDate) && isDate(body.endDate) && new Date(body.endDate) < new Date(body.startDate) ? bad('endDate', "The trip can't end before it starts") : null,
    text(body, 'vibe', 'Vibe', { max: 120 })
  );
}

// ---- Things inside a trip. `merged` = the item as it would be after this change (for cross-field rules) ----
export function checkItem(path, body, merged = body, { creating = false } = {}) {
  const req = { required: creating };
  if (path === 'stays') {
    return first(
      text(body, 'name', 'Stay name', { max: 120, ...req }),
      'name' in body && !str(body.name) ? bad('name', 'Stay name is required') : null,
      text(body, 'city', 'City', { max: 100, ...req }),
      'city' in body && !str(body.city) ? bad('city', 'City is required') : null,
      text(body, 'address', 'Address', { max: 300 }),
      text(body, 'confirmation', 'Confirmation number', { max: 100 }),
      text(body, 'notes', 'Notes', { max: 1000 }),
      url(body, 'link', 'Booking link'),
      money(body, 'price', 'Price'),
      date(body, 'checkIn', 'Check-in', req),
      date(body, 'checkOut', 'Check-out', req),
      isDate(merged.checkIn) && isDate(merged.checkOut) && new Date(merged.checkOut) <= new Date(merged.checkIn) ? bad('checkOut', 'Check-out must be after check-in') : null,
      isDate(merged.checkIn) && isDate(merged.checkOut) && new Date(merged.checkOut) - new Date(merged.checkIn) > 366 * 86400000 ? bad('checkOut', 'A stay can be up to a year long') : null
    );
  }
  if (path === 'transports') {
    return first(
      text(body, 'from', 'From', { max: 100, ...req }),
      'from' in body && !str(body.from) ? bad('from', 'From is required') : null,
      text(body, 'to', 'To', { max: 100, ...req }),
      'to' in body && !str(body.to) ? bad('to', 'To is required') : null,
      date(body, 'depart', 'Departure', req),
      date(body, 'arrive', 'Arrival'),
      isDate(merged.depart) && isDate(merged.arrive) && new Date(merged.arrive) < new Date(merged.depart) ? bad('arrive', 'Arrival must be after departure') : null,
      text(body, 'carrier', 'Airline / operator', { max: 60 }),
      text(body, 'number', 'Flight / train number', { max: 30 }),
      text(body, 'pnr', 'PNR / booking ref', { max: 40 }),
      text(body, 'seat', 'Seat', { max: 20 }),
      text(body, 'notes', 'Notes', { max: 1000 }),
      url(body, 'link', 'Ticket link'),
      money(body, 'price', 'Price')
    );
  }
  if (path === 'expenses') {
    return first(
      text(body, 'title', 'Expense name', { max: 120, ...req }),
      'title' in body && !str(body.title) ? bad('title', 'Say what the expense was for') : null,
      money(body, 'amount', 'Amount', { required: creating, positive: true }),
      date(body, 'date', 'Date'),
      text(body, 'notes', 'Notes', { max: 1000 })
    );
  }
  if (path === 'saved') {
    return first(
      text(body, 'name', 'Place name', { max: 200, ...req }),
      'name' in body && !str(body.name) ? bad('name', 'Place name is required') : null,
      text(body, 'description', 'Description', { max: 1000 }),
      text(body, 'area', 'Area', { max: 120 }),
      text(body, 'category', 'Category', { max: 40 }),
      url(body, 'mapsUrl', 'Maps link'),
      date(body, 'planAt', 'Planned time')
    );
  }
  return null;
}

// Mongoose's own ValidationError -> one friendly sentence
export function friendlyValidation(e) {
  const first = Object.values(e?.errors || {})[0];
  if (!first) return 'Some details are missing or invalid';
  if (first.kind === 'required') return `${first.path.split('.').pop()} is required`;
  if (first.kind === 'enum') return `"${first.value}" isn't one of the options`;
  return first.message || 'Some details are missing or invalid';
}
