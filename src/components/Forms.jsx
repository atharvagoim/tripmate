import { useEffect, useRef, useState } from 'react';
import { STAY_KINDS, MODES, toDateInput, toLocalInput, fromLocalInput } from '../utils';
import { api } from '../api';
import { SCENES } from './ui';

const splitInit = (initial, defaultPayer = null) => ({
  paidBy: initial.paidBy ? String(initial.paidBy) : defaultPayer,
  people: (initial.people || []).map(String),
});

function useForm(initial) {
  const [f, setF] = useState(initial);
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  return [f, set, setF];
}

function Actions({ busy, onDelete, label, deleteLabel = 'Delete' }) {
  return (
    <div className="form-actions">
      {onDelete && (
        <button type="button" className="btn danger ghost" onClick={onDelete} disabled={busy}>
          {deleteLabel}
        </button>
      )}
      <button className="btn primary" disabled={busy}>
        {busy ? 'Saving…' : label}
      </button>
    </div>
  );
}

// "Paid by" + "who's it for" picker. Hidden on solo trips.
// people: [] means everyone, so new mates are included automatically.
export function SplitFields({ people = [], value, onChange, amount }) {
  const [choosing, setChoosing] = useState(value.people.length > 0);
  if (people.length < 2) return null;
  const sel = value.people.length ? value.people : people.map((p) => p.id);
  const toggle = (id) => {
    const next = sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id];
    if (!next.length) return;
    onChange({ ...value, people: next.length === people.length ? [] : next });
  };
  const pick = (choose) => {
    setChoosing(choose);
    if (!choose) onChange({ ...value, people: [] });
  };
  const n = choosing ? sel.length : people.length;
  const each = Number(amount) > 0 ? Math.round(Number(amount) / n) : 0;
  return (
    <div className="split-fields">
      <label>Paid by
        <select value={value.paidBy || people[0].id} onChange={(e) => onChange({ ...value, paidBy: e.target.value })}>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <div className="split-for">
        <span className="split-label">Split between</span>
        <div className="split-seg" role="radiogroup" aria-label="Split between">
          <button type="button" role="radio" aria-checked={!choosing} className={!choosing ? 'on' : ''} onClick={() => pick(false)}>Everyone</button>
          <button type="button" role="radio" aria-checked={choosing} className={choosing ? 'on' : ''} onClick={() => pick(true)}>Choose people</button>
        </div>
        {choosing && (
          <div className="split-people">
            {people.map((p) => (
              <label key={p.id} className="tickbox split-person">
                <input type="checkbox" checked={sel.includes(p.id)} onChange={() => toggle(p.id)} />
                {p.name}
              </label>
            ))}
          </div>
        )}
        <span className="split-each">
          {n === people.length ? `Everyone (${n})` : `${n} of ${people.length} people`}
          {each > 0 && ` · ₹${each.toLocaleString('en-IN')} each`}
        </span>
      </div>
    </div>
  );
}

export function TripForm({ initial = {}, defaultOrigin = '', onSubmit, onDelete }) {
  const [f, set, setF] = useForm({
    title: initial.title || '',
    origin: initial.origin ?? defaultOrigin,
    destination: initial.destination || '',
    coverEmoji: initial.coverEmoji || '',
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  // Quietly worked out from what you type ("Goa New Year" -> destination Goa, beach cover).
  // Nothing is shown for it: the cover just appears on the trip.
  const [cover, setCover] = useState(initial.cover || '');
  const coverFor = useRef(''); // the name|destination the cover was worked out from
  const formKey = (title, dest) => `${title.trim().toLowerCase()}|${dest.trim().toLowerCase()}`;
  const autoDest = useRef(''); // the destination we filled in (your own typing is never overwritten)
  const typedDest = f.destination !== autoDest.current ? f.destination.trim() : '';

  useEffect(() => {
    const title = f.title.trim();
    if (title.length < 3 && !typedDest) return;
    let live = true;
    const t = setTimeout(async () => {
      try {
        const d = await api('/media/detect', { method: 'POST', body: { title, destination: typedDest } });
        if (!live) return;
        if (d.destination) {
          // Fill the Destination field only if it's empty (or still holds our last guess)
          setF((p) => {
            if (p.destination.trim() && p.destination !== autoDest.current) return p;
            autoDest.current = d.destination;
            return { ...p, destination: d.destination };
          });
        }
        if (d.scene) {
          setCover(d.scene);
          coverFor.current = formKey(title, typedDest);
        }
      } catch {
        // no suggestion this time; the trip still saves and gets a cover picked later
      }
    }, 600);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [f.title, typedDest]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      // Only save a cover worked out from exactly what's in the form now (not a half-typed name);
      // otherwise the server picks it from the trip's places.
      const fresh = coverFor.current === formKey(f.title, typedDest);
      const scene = fresh && SCENES.find((s) => s.id === cover);
      await onSubmit({ ...f, ...(scene ? { cover: scene.id, coverEmoji: scene.emoji } : {}) });
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="form">
      <label>Trip name<input value={f.title} onChange={set('title')} placeholder="Goa New Year" required /></label>
      <div className="grid2">
        <label>Travelling from<input value={f.origin} onChange={set('origin')} placeholder="Mumbai" /></label>
        <label>Destination<input value={f.destination} onChange={set('destination')} placeholder="North Goa" /></label>
      </div>
      {err && <div className="error">{err}</div>}
      <Actions busy={busy} onDelete={onDelete} deleteLabel="Delete trip" label={initial.title ? 'Save trip' : 'Create trip'} />
    </form>
  );
}

export function StayForm({ initial = {}, people, me, onSubmit, onDelete }) {
  const [f, set, setF] = useForm({
    ...splitInit(initial, me || null),
    kind: initial.kind || 'hotel',
    name: initial.name || '',
    address: initial.address || '',
    city: initial.city || '',
    checkIn: toDateInput(initial.checkIn),
    checkOut: toDateInput(initial.checkOut),
    confirmation: initial.confirmation || '',
    price: initial.price ?? '',
    link: initial.link || '',
    notes: initial.notes || '',
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (f.checkOut < f.checkIn) return setErr('Check-out must be after check-in');
    setBusy(true);
    setErr('');
    try {
      await onSubmit({ ...f, price: f.price === '' ? null : Number(f.price) });
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="form">
      <div className="chip-row">
        {Object.entries(STAY_KINDS).map(([k, icon]) => (
          <label key={k} className={`chip ${f.kind === k ? 'on' : ''}`}>
            <input type="radio" name="kind" value={k} checked={f.kind === k} onChange={set('kind')} />
            {icon} {k}
          </label>
        ))}
      </div>
      <label>Name<input value={f.name} onChange={set('name')} placeholder="W Goa / Cosy studio near Vagator" required /></label>
      <div className="grid2">
        <label>City / area<input value={f.city} onChange={set('city')} placeholder="Vagator, Goa" required /></label>
        <label>Address <span className="muted">(better suggestions)</span><input value={f.address} onChange={set('address')} /></label>
      </div>
      <div className="grid2">
        <label>Check-in<input type="date" value={f.checkIn} onChange={set('checkIn')} required /></label>
        <label>Check-out<input type="date" value={f.checkOut} onChange={set('checkOut')} min={f.checkIn || undefined} required /></label>
      </div>
      <div className="grid2">
        <label>Confirmation #<input value={f.confirmation} onChange={set('confirmation')} /></label>
        <label>Total price (₹)<input type="number" min="0" max="100000000" step="any" value={f.price} onChange={set('price')} /></label>
      </div>
      <SplitFields people={people} value={f} onChange={setF} amount={f.price} />
      <label>Booking link<input type="url" value={f.link} onChange={set('link')} placeholder="https://airbnb.com/..." /></label>
      <label>Notes<textarea rows="2" value={f.notes} onChange={set('notes')} placeholder="Check-in after 2pm, host: Rahul" /></label>
      {err && <div className="error">{err}</div>}
      <Actions busy={busy} onDelete={onDelete} label={initial._id ? 'Save stay' : 'Add stay'} />
    </form>
  );
}

// Add / edit travel: the essentials up front (how, from, to, date, time, price), everything else
// tucked under "More details" (opened automatically when editing something that already has them).
const MODE_LABELS = { flight: 'Flight', train: 'Train', bus: 'Bus', car: 'Car', ferry: 'Ferry', other: 'Other' };
const splitDT = (local) => (local ? local.split('T') : ['', '']);
const joinDT = (date, time) => (date ? `${date}T${time || '12:00'}` : '');

export function TransportForm({ initial = {}, defaults = {}, people, me, onSubmit, onDelete }) {
  const [dDate, dTime] = splitDT(toLocalInput(initial.depart));
  const [aDate, aTime] = splitDT(toLocalInput(initial.arrive));
  const [f, set, setF] = useForm({
    ...splitInit(initial, me || null),
    mode: initial.mode || defaults.mode || 'flight',
    from: initial.from || defaults.from || '',
    to: initial.to || defaults.to || '',
    departDate: dDate,
    departTime: dTime,
    arriveDate: aDate,
    arriveTime: aTime,
    carrier: initial.carrier || '',
    number: initial.number || '',
    pnr: initial.pnr || '',
    seat: initial.seat || '',
    price: initial.price ?? '',
    link: initial.link || '',
    notes: initial.notes || '',
  });
  const hasExtras = Boolean(aDate || initial.carrier || initial.number || initial.pnr || initial.seat || initial.link || initial.notes);
  const [more, setMore] = useState(hasExtras);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const ph = {
    flight: { carrier: 'IndiGo', number: '6E 5321', pnr: 'Booking reference', seat: '14A', numberLabel: 'Flight no.', carrierLabel: 'Airline' },
    train: { carrier: 'Konkan Kanya Express', number: '20111', pnr: 'PNR', seat: 'B2 · 34', numberLabel: 'Train no.', carrierLabel: 'Train name' },
    bus: { carrier: 'Paulo Travels', number: '', pnr: 'Ticket no.', seat: 'L4', numberLabel: 'Bus no.', carrierLabel: 'Operator' },
    car: { carrier: 'Own car, Zoomcar, Uber', number: 'MH 01 AB 1234', pnr: 'Booking no.', seat: '', numberLabel: 'Vehicle no.', carrierLabel: 'Car / company' },
    ferry: { carrier: '', number: '', pnr: 'Ticket no.', seat: '', numberLabel: 'Ferry no.', carrierLabel: 'Operator' },
    other: { carrier: '', number: '', pnr: 'Reference', seat: '', numberLabel: 'Number', carrierLabel: 'Operator' },
  }[f.mode];

  const submit = async (e) => {
    e.preventDefault();
    const depart = joinDT(f.departDate, f.departTime);
    const arrive = joinDT(f.arriveDate, f.arriveTime);
    if (arrive && arrive < depart) return setErr('Arrival must be after departure');
    setBusy(true);
    setErr('');
    try {
      const { departDate, departTime, arriveDate, arriveTime, ...rest } = f;
      await onSubmit({
        ...rest,
        depart: fromLocalInput(depart),
        arrive: fromLocalInput(arrive),
        price: f.price === '' ? null : Number(f.price),
      });
    } catch (e2) {
      setErr(e2.message);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="form tf">
      <div className="tf-modes" role="radiogroup" aria-label="How are you travelling?">
        {Object.keys(MODES).map((k) => (
          <label key={k} className={`tf-mode ${f.mode === k ? 'on' : ''}`}>
            <input type="radio" name="mode" value={k} checked={f.mode === k} onChange={set('mode')} />
            {MODE_LABELS[k] || k}
          </label>
        ))}
      </div>

      <div className="grid2">
        <label>From<input value={f.from} onChange={set('from')} placeholder="Mumbai" required /></label>
        <label>To<input value={f.to} onChange={set('to')} placeholder="Goa" required /></label>
      </div>
      <div className="grid2">
        <label>Date<input type="date" value={f.departDate} onChange={set('departDate')} required /></label>
        <label><span className="tf-lbl">Time <span className="muted">(optional)</span></span><input type="time" value={f.departTime} onChange={set('departTime')} /></label>
      </div>
      <label><span className="tf-lbl">Price (₹) <span className="muted">(optional)</span></span><input type="number" min="0" max="100000000" step="any" inputMode="decimal" value={f.price} onChange={set('price')} placeholder="0" /></label>

      <SplitFields people={people} value={f} onChange={setF} amount={f.price} />

      <button type="button" className="tf-more" aria-expanded={more} onClick={() => setMore((m) => !m)}>
        More details
        <svg className={more ? 'up' : ''} width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {more && (
        <div className="tf-extra">
          <div className="grid2">
            <label>Arrival date<input type="date" value={f.arriveDate} onChange={set('arriveDate')} min={f.departDate || undefined} /></label>
            <label>Arrival time<input type="time" value={f.arriveTime} onChange={set('arriveTime')} /></label>
          </div>
          <div className="grid2">
            <label>{ph.carrierLabel}<input value={f.carrier} onChange={set('carrier')} placeholder={ph.carrier} /></label>
            <label>{ph.numberLabel}<input value={f.number} onChange={set('number')} placeholder={ph.number} /></label>
          </div>
          <div className="grid2">
            <label>{f.mode === 'train' ? 'PNR' : 'Booking ref'}<input value={f.pnr} onChange={set('pnr')} placeholder={ph.pnr} /></label>
            {f.mode !== 'car' && <label>Seat<input value={f.seat} onChange={set('seat')} placeholder={ph.seat} /></label>}
          </div>
          <label>Ticket link<input type="url" value={f.link} onChange={set('link')} placeholder="https://" /></label>
          <label>Notes<textarea rows="2" value={f.notes} onChange={set('notes')} placeholder="Terminal 1, web check-in opens 48h before" /></label>
        </div>
      )}

      {err && <div className="error">{err}</div>}
      <Actions busy={busy} onDelete={onDelete} label={initial._id ? 'Save' : 'Add'} />
    </form>
  );
}

export function ExpenseForm({ initial = {}, people, me, onSubmit, onDelete }) {
  const [f, set, setF] = useForm({
    ...splitInit(initial, me || null),
    title: initial.title || '',
    amount: initial.amount ?? '',
    date: toDateInput(initial.date || new Date()),
    notes: initial.notes || '',
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      await onSubmit({ ...f, amount: Number(f.amount) || 0, date: f.date || null });
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="form">
      <label>What for<input value={f.title} onChange={set('title')} placeholder="Dinner at Thalassa / scooter rental" required autoFocus /></label>
      <div className="grid2">
        <label>Amount (₹)<input type="number" min="0.01" max="100000000" step="any" value={f.amount} onChange={set('amount')} required /></label>
        <label>Date<input type="date" value={f.date} onChange={set('date')} /></label>
      </div>
      <SplitFields people={people} value={f} onChange={setF} amount={f.amount} />
      <label>Notes<input value={f.notes} onChange={set('notes')} /></label>
      {err && <div className="error">{err}</div>}
      <Actions busy={busy} onDelete={onDelete} label={initial._id ? 'Save' : 'Add expense'} />
    </form>
  );
}

// Put a saved place on the itinerary: pick one of the trip's days (or any date) and a time.
const isoDay = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
function tripDays(trip) {
  if (!trip.startDate) return [];
  const a = new Date(`${toDateInput(trip.startDate)}T12:00:00`);
  const b = trip.endDate ? new Date(`${toDateInput(trip.endDate)}T12:00:00`) : a;
  const out = [];
  for (let d = new Date(a); d <= b && out.length < 21; d.setDate(d.getDate() + 1)) out.push(isoDay(d));
  return out;
}

export function PlanForm({ place, trip, onSubmit, onRemove }) {
  const days = tripDays(trip);
  const [d0, t0] = place.planAt ? toLocalInput(place.planAt).split('T') : [days[0] || isoDay(new Date()), '10:00'];
  const [day, setDay] = useState(d0);
  const [time, setTime] = useState(t0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const run = async (fn) => {
    setBusy(true);
    setErr('');
    try {
      await fn();
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  };
  const submit = (e) => {
    e.preventDefault();
    run(() => onSubmit({ planAt: fromLocalInput(`${day}T${time || '10:00'}`) }));
  };
  const label = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' });

  return (
    <form onSubmit={submit} className="form plan-form">
      <div className="plan-place">{place.name}</div>
      {days.length > 0 && !(days.length && !days.includes(day)) ? (
        <div>
          <span className="plan-lbl">Day</span>
          <div className="plan-days" role="radiogroup" aria-label="Day">
            {days.map((iso, i) => (
              <button type="button" role="radio" aria-checked={day === iso} key={iso} className={day === iso ? 'on' : ''} onClick={() => setDay(iso)}>
                <b>Day {i + 1}</b>
                <span>{label(iso)}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <label>Date<input type="date" value={day} onChange={(e) => setDay(e.target.value)} required /></label>
      )}
      <label>Time<input type="time" value={time} onChange={(e) => setTime(e.target.value)} required /></label>
      {err && <div className="error">{err}</div>}
      <div className="form-actions">
        {onRemove && (
          <button type="button" className="btn danger ghost" onClick={() => run(onRemove)} disabled={busy}>Remove from itinerary</button>
        )}
        <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : place.planAt ? 'Save' : 'Add to itinerary'}</button>
      </div>
    </form>
  );
}
