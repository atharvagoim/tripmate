import { useEffect, useRef, useState } from 'react';
import { api } from '../api';

const ICONS = [
  [['airport'], ''],
  [['lodging', 'hotel', 'resort_hotel', 'hostel', 'motel', 'guest_house', 'bed_and_breakfast'], ''],
  [['beach', 'natural_feature', 'park'], ''],
  [['tourist_attraction', 'point_of_interest', 'establishment'], ''],
  [['sublocality', 'neighborhood', 'sublocality_level_1'], ''],
  [['locality', 'administrative_area_level_2', 'administrative_area_level_1', 'country'], ''],
];
const iconFor = (types = []) => ICONS.find(([ts]) => ts.some((t) => types.includes(t)))?.[1] || '';

// Text box with live place suggestions (LiteAPI places).
// value: { placeId?, name, address? }. Typing without picking keeps { name } only;
// the server then uses the best match for that text.
export default function LocationSearch({ value, onChange, onSubmit, placeholder = 'Area, landmark, city or hotel' }) {
  const [text, setText] = useState(value?.name || '');
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [loading, setLoading] = useState(false);
  const reqId = useRef(0);
  const boxRef = useRef(null);
  const typed = useRef(false); // only look things up when the user actually typed (each lookup is a paid API call)

  // Keep the box in sync when the value is changed from outside (e.g. a preset chip)
  useEffect(() => {
    setText((cur) => {
      if (cur !== (value?.name || '')) typed.current = false;
      return value?.name || '';
    });
  }, [value?.placeId, value?.name]);

  // Debounced suggestions. Skipped when the text is exactly what was picked.
  useEffect(() => {
    const t = text.trim();
    if (!typed.current || t.length < 3 || (value?.placeId && t === value.name)) {
      setItems([]);
      return;
    }
    const id = ++reqId.current;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const d = await api(`/stays/places?q=${encodeURIComponent(t)}`);
        if (id === reqId.current) {
          setItems(d.places);
          setActive(-1);
        }
      } catch {
        if (id === reqId.current) setItems([]);
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [text, value?.placeId, value?.name]);

  // Close on outside click
  useEffect(() => {
    const onDown = (e) => boxRef.current && !boxRef.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const pick = (p) => {
    onChange({ placeId: p.placeId, name: p.name, address: p.address, types: p.types });
    typed.current = false;
    setText(p.name);
    setOpen(false);
    setItems([]);
  };

  const onKey = (e) => {
    if (!open || !items.length) {
      if (e.key === 'Enter') {
        e.preventDefault();
        onSubmit?.();
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => (a + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (a <= 0 ? items.length - 1 : a - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      pick(items[active >= 0 ? active : 0]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div className="loc-search" ref={boxRef}>
      <input
        value={text}
        placeholder={placeholder}
        onChange={(e) => {
          typed.current = true;
          setText(e.target.value);
          setOpen(true);
          onChange(e.target.value.trim() ? { name: e.target.value } : null);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKey}
        role="combobox"
        aria-expanded={open && items.length > 0}
        aria-autocomplete="list"
        aria-controls="loc-suggestions"
        autoComplete="off"
      />
      {loading && <span className="loc-spinner" aria-hidden="true" />}
      {open && items.length > 0 && (
        <ul className="loc-list" id="loc-suggestions" role="listbox">
          {items.map((p, i) => (
            <li
              key={p.placeId}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'on' : ''}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(p);
              }}
              onMouseEnter={() => setActive(i)}
            >
              <span className="loc-icon">{iconFor(p.types)}</span>
              <span className="loc-text">
                <span className="strong">{p.name}</span>
                <span className="muted tiny">{p.address}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
