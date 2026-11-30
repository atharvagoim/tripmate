// A hotel's own page: /trips/:id/stay/:hotelId?checkin&checkout&adults&rooms&region
// Swipeable photos, name + rating + Google reviews, check-in times, rooms with prices and "Add",
// about / amenities / policies, booking links, and a sticky bar with the lowest price and "Add to trip".
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { price } from '../components/FindStays';
import { BackButton } from '../components/ui';
import Modal from '../components/Modal';

const kindToStay = { hotel: 'hotel', resort: 'resort', hostel: 'hostel', villa: 'villa', apartment: 'airbnb', guesthouse: 'other' };
const KIND_LABEL = { hotel: 'Hotel', resort: 'Resort', hostel: 'Hostel', villa: 'Villa', apartment: 'Apartment', guesthouse: 'Homestay' };
const shortDate = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const ratingWord = (r) => (r >= 9 ? 'Excellent' : r >= 8 ? 'Very good' : r >= 7 ? 'Good' : r >= 6 ? 'Pleasant' : 'Rated');

// Hearts are shared with the Find stays list (same per-trip key)
function useShortlist(tripId) {
  const key = 'tm_shortlist_' + tripId;
  const read = () => {
    try {
      return new Set(JSON.parse(localStorage.getItem(key) || '[]'));
    } catch {
      return new Set();
    }
  };
  const [ids, setIds] = useState(read);
  const toggle = (id) =>
    setIds(() => {
      const next = read();
      if (next.has(id)) next.delete(id);
      else next.add(id);
      localStorage.setItem(key, JSON.stringify([...next]));
      return next;
    });
  return [ids, toggle];
}

function Gallery({ photos, name }) {
  const [i, setI] = useState(0);
  const rail = useRef(null);
  const onScroll = () => {
    const el = rail.current;
    if (el) setI(Math.round(el.scrollLeft / el.clientWidth));
  };
  if (!photos.length) return <div className="hp-photo empty" aria-hidden="true" />;
  return (
    <div className="hp-gallery">
      <div className="hp-rail" ref={rail} onScroll={onScroll}>
        {photos.map((src, k) => (
          <img key={k} src={src} alt={k === 0 ? name : ''} loading={k < 2 ? 'eager' : 'lazy'} />
        ))}
      </div>
      {photos.length > 1 && <span className="hp-count">{i + 1} / {photos.length}</span>}
    </div>
  );
}

export default function HotelPage() {
  const { id: tripId, hotelId } = useParams();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const q = {
    checkin: params.get('checkin') || '',
    checkout: params.get('checkout') || '',
    adults: Number(params.get('adults')) || 2,
    rooms: Number(params.get('rooms')) || 1,
    region: params.get('region') || '',
  };
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [added, setAdded] = useState(''); // rateId or 'x'
  const [busy, setBusy] = useState(false);
  const [allRooms, setAllRooms] = useState(false);
  const [moreAbout, setMoreAbout] = useState(false);
  const [allAmenities, setAllAmenities] = useState(false);
  const [liked, toggleLike] = useShortlist(tripId);
  const roomsRef = useRef(null);
  const [confirm, setConfirm] = useState(null); // { room } while the add sheet is open
  const [priceInput, setPriceInput] = useState('');
  const openAdd = (room) => {
    if (!q.checkin || !q.checkout) return setErr('Add your dates in Find stays first, so the stay lands on the right days.');
    setErr('');
    setConfirm({ room });
    setPriceInput(room ? String(Math.round(room.total)) : '');
  };

  useEffect(() => {
    window.scrollTo(0, 0); // open at the photos, not wherever the list was
  }, [hotelId]);

  useEffect(() => {
    const p = new URLSearchParams({ adults: String(q.adults), rooms: String(q.rooms), region: q.region });
    if (q.checkin && q.checkout) {
      p.set('checkin', q.checkin);
      p.set('checkout', q.checkout);
    }
    api(`/stays/hotel/${encodeURIComponent(hotelId)}?${p}`).then(setD).catch((e) => setErr(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hotelId, q.checkin, q.checkout, q.adults, q.rooms, q.region]);

  // Rates grouped by room name, cheapest first
  const groups = useMemo(() => {
    const g = {};
    (d?.rooms || []).forEach((r) => (g[r.name] ||= []).push(r));
    return Object.entries(g)
      .map(([name, rates]) => [name, rates.sort((a, b) => a.total - b.total)])
      .sort((a, b) => a[1][0].total - b[1][0].total);
  }, [d]);
  const cheapest = groups[0]?.[1][0] || null;

  const add = async (room, priceValue) => {
    if (!q.checkin || !q.checkout) return setErr('Add your dates in Find stays first, so the stay lands on the right days.');
    setBusy(true);
    setErr('');
    const h = d.hotel;
    try {
      await api(`/trips/${tripId}/stays`, {
        method: 'POST',
        body: {
          kind: kindToStay[h.kind] || 'hotel',
          name: h.name,
          address: h.address || '',
          city: h.city || q.region || '',
          checkIn: q.checkin,
          checkOut: q.checkout,
          price: priceValue === '' || priceValue == null ? null : Math.round(Number(priceValue)),
          link: d.links.booking,
          notes: room
            ? `${room.name} · ${room.board} · ${room.refundable ? `free cancellation${room.freeCancelUntil ? ` until ${new Date(room.freeCancelUntil).toLocaleString()}` : ''}` : 'non-refundable'}`
            : '',
        },
      });
      setAdded(room?.rateId || 'x');
      setConfirm(null);
    } catch (e) {
      setErr(e.message);
    }
    setBusy(false);
  };

  if (err && !d)
    return (
      <div className="hp">
        <div className="hp-plain-top"><BackButton to={`/trips/${tripId}?tab=stays`} /></div>
        <div className="error">{err}</div>
      </div>
    );
  if (!d) return <div className="spinner" />;

  const h = d.hotel;
  const reviewsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([h.name, h.address || h.city].filter(Boolean).join(', '))}`;
  const nights = d.nights;
  const visibleGroups = allRooms ? groups : groups.slice(0, 3);
  const amenities = allAmenities ? h.facilities : h.facilities.slice(0, 8);
  const longAbout = (h.description || '').length > 260;

  return (
    <div className="hp">
      {/* Photos with back + heart on top */}
      <div className="hp-hero">
        <Gallery photos={h.photos} name={h.name} />
        <div className="hp-hero-top">
          <span className="hp-round"><BackButton to={`/trips/${tripId}?tab=stays`} /></span>
          <button className={`hp-round hp-heart ${liked.has(hotelId) ? 'on' : ''}`} onClick={() => toggleLike(hotelId)} aria-label={liked.has(hotelId) ? 'Remove from shortlist' : 'Add to shortlist'} aria-pressed={liked.has(hotelId)}>
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.3s-7.4-4.5-9-9.1C1.8 7.7 4 4.6 7.3 4.6c2 0 3.6 1.1 4.7 2.7 1.1-1.6 2.7-2.7 4.7-2.7 3.3 0 5.5 3.1 4.3 6.6-1.6 4.6-9 9.1-9 9.1z" /></svg>
          </button>
        </div>
      </div>

      <div className="hp-body">
        {/* Name, type, address, rating */}
        <div className="hp-kind">{KIND_LABEL[h.kind] || 'Stay'}{h.stars ? ` · ${'★'.repeat(Math.round(h.stars))}` : ''}</div>
        <h1 className="hp-name">{h.name}</h1>
        <div className="hp-addr">{[h.address, h.city].filter(Boolean).join(', ')}</div>

        <div className="hp-rating">
          {h.rating ? (
            <>
              <span className="hp-score">{Number(h.rating).toFixed(1)}</span>
              <span className="hp-rating-text">
                <b>{ratingWord(h.rating)}</b>
                {h.reviewCount ? <span>{h.reviewCount.toLocaleString()} reviews</span> : null}
              </span>
            </>
          ) : (
            <span className="hp-rating-text"><b>No guest rating yet</b></span>
          )}
          <a className="hp-reviews" href={reviewsUrl} target="_blank" rel="noreferrer">
            Read reviews
            <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 16 16 8M9 8h7v7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </a>
        </div>

        {/* Your stay */}
        <div className="hp-stay">
          <div><span>Check-in</span><b>{q.checkin ? shortDate(q.checkin) : 'Add dates'}</b>{h.checkin && <small>from {h.checkin}</small>}</div>
          <div><span>Check-out</span><b>{q.checkout ? shortDate(q.checkout) : 'Add dates'}</b>{h.checkout && <small>until {h.checkout}</small>}</div>
          <div><span>Guests</span><b>{q.adults} · {q.rooms} room{q.rooms > 1 ? 's' : ''}</b>{nights ? <small>{nights} night{nights > 1 ? 's' : ''}</small> : null}</div>
        </div>

        {/* Rooms */}
        <section className="hp-section" ref={roomsRef}>
          <h2>Rooms</h2>
          {!d.rooms && <p className="hp-note">Add check-in and check-out dates in Find stays to see live room prices.</p>}
          {d.rooms && d.rooms.length === 0 && <p className="hp-note">No rooms left for these dates. Try other dates or the booking sites below.</p>}
          {visibleGroups.map(([name, rates]) => (
            <div className="hp-room" key={name}>
              <div className="hp-room-name">
                {name}
                {rates[0].maxOccupancy ? <span> · sleeps {rates[0].maxOccupancy}</span> : null}
              </div>
              {rates.slice(0, 3).map((r) => (
                <div className="hp-rate" key={r.rateId}>
                  <div className="hp-rate-info">
                    <b>{r.board}</b>
                    <span className={r.refundable ? 'ok' : ''}>
                      {r.refundable ? `Free cancellation${r.freeCancelUntil ? ` until ${shortDate(r.freeCancelUntil)}` : ''}` : 'Non-refundable'}
                    </span>
                    {r.taxesNotIncluded.length > 0 && (
                      <span className="warn">+ {r.taxesNotIncluded.map((t) => `${price(t.amount, t.currency || r.currency)} ${t.description}`).join(', ')} at property</span>
                    )}
                  </div>
                  <div className="hp-rate-price">
                    {r.msp && r.msp > r.total * 1.02 && <s>{price(r.msp, r.currency)}</s>}
                    <b>{price(r.total, r.currency)}</b>
                    <span>{price(r.perNight, r.currency)} / night</span>
                    <button className="hp-add" onClick={() => openAdd(r)} disabled={busy || !!added}>{added === r.rateId ? 'Added ✓' : 'Add'}</button>
                  </div>
                </div>
              ))}
            </div>
          ))}
          {groups.length > 3 && !allRooms && (
            <button className="hp-more" onClick={() => setAllRooms(true)}>Show all {groups.length} room types</button>
          )}
        </section>

        {/* About */}
        {h.description && (
          <section className="hp-section">
            <h2>About</h2>
            <p className="hp-text">{moreAbout || !longAbout ? h.description : `${h.description.slice(0, 260)}…`}</p>
            {longAbout && <button className="hp-link" onClick={() => setMoreAbout((m) => !m)}>{moreAbout ? 'Show less' : 'Read more'}</button>}
          </section>
        )}

        {/* Amenities */}
        {h.facilities.length > 0 && (
          <section className="hp-section">
            <h2>Amenities</h2>
            <ul className="hp-amenities">{amenities.map((f) => <li key={f}>{f}</li>)}</ul>
            {h.facilities.length > 8 && <button className="hp-link" onClick={() => setAllAmenities((a) => !a)}>{allAmenities ? 'Show less' : `Show all ${h.facilities.length}`}</button>}
          </section>
        )}

        {/* Policies */}
        {h.policies.length > 0 && (
          <section className="hp-section">
            <h2>Good to know</h2>
            {h.policies.slice(0, 6).map((p) => <p className="hp-text" key={p.name}><b>{p.name}</b> {p.text}</p>)}
          </section>
        )}

        {/* Booking links */}
        <section className="hp-section">
          <h2>Compare & book</h2>
          <div className="hp-links">
            <a href={d.links.booking} target="_blank" rel="noreferrer">Booking.com ↗</a>
            <a href={d.links.google} target="_blank" rel="noreferrer">Google Hotels ↗</a>
            <a href={d.links.maps} target="_blank" rel="noreferrer">Map ↗</a>
          </div>
        </section>
      </div>

      {/* Sticky bottom bar */}
      <div className="hp-bar">
        <div className="hp-bar-price">
          {cheapest ? (
            <>
              <span>from</span>
              <b>{price(cheapest.perNight, cheapest.currency)}</b>
              <span>/ night</span>
            </>
          ) : (
            <span className="hp-bar-none">{d.rooms ? 'No rooms for these dates' : 'Add dates for prices'}</span>
          )}
        </div>
        {added ? (
          <Link className="hp-bar-btn done" to={`/trips/${tripId}?tab=plan`}>Added ✓ View trip</Link>
        ) : cheapest ? (
          <button className="hp-bar-btn" onClick={() => roomsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>Choose a room</button>
        ) : (
          <button className="hp-bar-btn" onClick={() => openAdd(null)} disabled={busy || !q.checkin}>Add to trip</button>
        )}
      </div>
      {err && <div className="hp-err" role="alert">{err}</div>}

      {confirm && (
        <Modal title="Add to trip" onClose={() => !busy && setConfirm(null)}>
          <form
            className="hp-confirm"
            onSubmit={(e) => {
              e.preventDefault();
              add(confirm.room, priceInput);
            }}
          >
            <div className="hp-confirm-what">
              <b>{d.hotel.name}</b>
              <span>{confirm.room ? `${confirm.room.name} · ${confirm.room.board}` : 'Stay'}</span>
              <span>{shortDate(q.checkin)} – {shortDate(q.checkout)}{d.nights ? ` · ${d.nights} night${d.nights > 1 ? 's' : ''}` : ''}</span>
            </div>
            <label className="hp-confirm-price">
              <span>Total price (₹)</span>
              <input
                type="number"
                min="0"
                inputMode="decimal"
                value={priceInput}
                onChange={(e) => setPriceInput(e.target.value)}
                placeholder="Leave empty if you don't know yet"
                autoFocus
              />
              <small>{confirm.room ? 'Change it if you booked a different price.' : 'Add the price if you know it.'}</small>
            </label>
            <button className="hp-confirm-go" disabled={busy}>{busy ? 'Adding…' : 'Add to trip'}</button>
          </form>
        </Modal>
      )}
    </div>
  );
}
