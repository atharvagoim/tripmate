import { Avatar } from './Mates';
import { SectionIcon } from './ui';
import { costItems, splitBudget, splitAmong, money, fmtDay } from '../utils';

const rupees = (n) => money(Math.round(n));
const KIND_ICON = { stay: 'stays', transport: 'travel', expense: 'budget' };

export default function Budget({ trip, myId, onAddExpense, onEdit, onMates }) {
  const { people, per, total } = splitBudget(trip);
  const items = costItems(trip);
  const person = (id) => people.find((p) => p.id === id);
  const name = (id) => person(id)?.name || 'Someone';
  const solo = people.length < 2;

  return (
    <div className="bud">
      <section className="bud-hero">
        <div className={`bud-main-tiles ${solo ? 'solo' : ''}`}>
          <div className="bud-tile">
            <div className="bud-label">Total</div>
            <div className="bud-total">{rupees(total)}</div>
          </div>
          {!solo && (
            <div className="bud-tile">
              <div className="bud-label">Your share</div>
              <div className="bud-total">{rupees(per[myId]?.share || 0)}</div>
            </div>
          )}
        </div>
      </section>

      <div className="bud-actions">
        <button className="bud-add" onClick={onAddExpense}>
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg>
          Add expense
        </button>
        {solo && <button className="bud-mates" onClick={onMates}>Add mates to split costs</button>}
      </div>

      {!solo && total > 0 && (
        <>
          <h2 className="bud-h">Split</h2>
          <ul className="bud-list">
            {people.map((p) => (
              <li key={p.id} className="bud-row">
                <Avatar name={p.name} pending={p.pending} src={p.avatar} size={40} />
                <span className="bud-main">
                  <span className="bud-title">{p.id === myId ? 'You' : p.name}</span>
                </span>
                <span className="bud-amt">{rupees(per[p.id].share)}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      <h2 className="bud-h">
        Expenses{items.length > 0 && <span className="bud-count">{items.length}</span>}
      </h2>
      {!items.length ? (
        <p className="bud-note">Prices on stays and tickets show up here. Add dinners, rentals and anything else as expenses.</p>
      ) : (
        <ul className="bud-list">
          {items.map((c) => {
            const who = splitAmong(c, people);
            return (
              <li key={`${c.kind}${c.item._id}`}>
                <button className="bud-row bud-cost" onClick={() => onEdit(c.kind, c.item)}>
                  <SectionIcon id={KIND_ICON[c.kind]} />
                  <span className="bud-main">
                    <span className="bud-title">{c.title}</span>
                    <span className="bud-meta">
                      {fmtDay(c.at)}
                      {!solo && ` · ${c.paidBy ? `paid by ${c.paidBy === myId ? 'you' : name(c.paidBy)}` : 'not paid yet'}`}
                      {!solo && who.length !== people.length && ` · ${who.map((id) => (id === myId ? 'you' : name(id))).join(', ')}`}
                    </span>
                  </span>
                  <span className="bud-amt">
                    {money(c.amount)}
                    {!solo && <span className="bud-each">{rupees(c.amount / who.length)} each</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
