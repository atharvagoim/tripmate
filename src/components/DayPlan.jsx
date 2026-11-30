import { useState } from 'react';
import { api } from '../api';
import { daysBetween, fmtDay, catIcon } from '../utils';

export default function DayPlan({ trip }) {
  const days = daysBetween(trip.startDate, trip.endDate);
  const [date, setDate] = useState(days[0] || '');
  const [plans, setPlans] = useState({});
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  if (!trip.stays.length) {
    return (
      <div className="empty card">
        
        <h3>Add a stay first</h3>
        <p className="muted">Day plans are built around where you're staying and the spots you've saved.</p>
      </div>
    );
  }

  const run = async () => {
    setLoading(true);
    setErr('');
    try {
      const d = await api(`/ai/trips/${trip._id}/day-plan`, { method: 'POST', body: { date } });
      setPlans((p) => ({ ...p, [date]: d }));
    } catch (e) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  };

  const plan = plans[date];

  return (
    <div className="dayplan">
      <div className="day-strip">
        {days.map((d) => (
          <button key={d} className={`day-pill ${d === date ? 'on' : ''}`} onClick={() => setDate(d)}>
            {fmtDay(d)}
            {plans[d] && <i />}
          </button>
        ))}
      </div>
      <button className="btn primary block" onClick={run} disabled={loading || !date}>
        {loading ? 'Planning…' : plan ? '↻ Re-plan this day' : `Plan ${fmtDay(date)}`}
      </button>
      {err && <div className="error">{err}</div>}

      {plan && (
        <div className="card plan">
          <h3>{plan.title}</h3>
          <div className="muted small">Based at {plan.stay.name}</div>
          <ol className="slots">
            {plan.slots.map((s, i) => (
              <li key={i}>
                <span className="slot-time">{s.time}</span>
                <div>
                  <div className="item-title">
                    {catIcon(s.category)} {s.name}{' '}
                    <a href={s.mapsUrl} target="_blank" rel="noreferrer" className="tiny">map ↗</a>
                  </div>
                  <div className="small muted">{[s.area, s.what].filter(Boolean).join(' · ')}</div>
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
