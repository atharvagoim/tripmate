import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';

const initials = (s = '') =>
  s.split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';

// Profile photo if there is one, otherwise initials
export function Avatar({ name, pending, src, size }) {
  const style = size ? { width: size, height: size, fontSize: size * 0.38 } : undefined;
  if (src) return <img className="avatar avatar-img" src={src} alt="" title={name} style={style} />;
  return (
    <span className={`avatar ${pending ? 'pending' : ''}`} title={name} style={style}>
      {initials(name)}
    </span>
  );
}

// Small stacked avatars for the trip header
export function MateStack({ trip, onClick }) {
  const people = [
    { key: 'owner', name: trip.user?.name || 'Owner', src: trip.user?.avatar },
    ...trip.members.map((m) => ({ key: m._id, name: m.user?.name || m.email || 'Invited mate', pending: !m.user, src: m.user?.avatar })),
  ];
  return (
    <button className="mate-stack" onClick={onClick} title="Trip mates">
      {people.slice(0, 5).map((p) => <Avatar key={p.key} name={p.name} pending={p.pending} src={p.src} />)}
      {people.length > 5 && <span className="avatar more">+{people.length - 5}</span>}
      <span className="mate-stack-label">{trip.members.length ? `${people.length} going` : '+ Add mates'}</span>
    </button>
  );
}

// Members sheet (tap the member photos on a trip): just the list of who's on the trip.
// The owner can remove someone; members can leave. Both ask first with a warning pop-up.
// (Inviting people lives in the Invite button's sheet.)
export default function Mates({ trip, me, onRemove, onLeave }) {
  const owner = String(trip.user?._id) === String(me.id);
  const [confirming, setConfirming] = useState(null); // { member, leaving }
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const doIt = async () => {
    const { member, leaving } = confirming;
    setBusy(true);
    setErr('');
    try {
      await (leaving ? onLeave(member._id) : onRemove(member._id));
      setConfirming(null);
    } catch (e) {
      setErr(e.message);
    }
    setBusy(false);
  };

  const nameOf = (m) => m.user?.name || m.email || 'Invited mate';
  const first = (m) => nameOf(m).split(/[\s@]/)[0];

  return (
    <div className="mates">
      <div className="mates-count">{1 + trip.members.length} on this trip</div>
      <ul className="mate-list">
        <li>
          <Avatar name={trip.user?.name} src={trip.user?.avatar} size={44} />
          <div className="mate-info">
            <Link className="strong person-link" to={owner ? '/profile' : `/people/${trip.user?._id}`}>{trip.user?.name}{owner && ' (you)'}</Link>
            {trip.user?.handle && <div className="muted tiny">@{trip.user.handle}</div>}
          </div>
          <span className="mate-role">Host</span>
        </li>
        {trip.members.map((m) => {
          const isMe = m.user && String(m.user._id) === String(me.id);
          return (
            <li key={m._id}>
              <Avatar name={nameOf(m)} pending={!m.user} src={m.user?.avatar} size={44} />
              <div className="mate-info">
                {m.user ? (
                  <Link className="strong person-link" to={isMe ? '/profile' : `/people/${m.user._id}`}>{m.user.name}{isMe && ' (you)'}</Link>
                ) : (
                  <div className="strong">{nameOf(m)}</div>
                )}
                <div className="muted tiny">{m.user ? (m.user.handle ? `@${m.user.handle}` : '') : 'Invited, no account yet'}</div>
              </div>
              {owner && (
                <button className="mate-remove" onClick={() => setConfirming({ member: m, leaving: false })} aria-label={`Remove ${nameOf(m)}`} title="Remove from trip">
                  Remove
                </button>
              )}
              {isMe && (
                <button className="mate-remove" onClick={() => setConfirming({ member: m, leaving: true })}>Leave</button>
              )}
            </li>
          );
        })}
      </ul>
      {trip.members.length === 0 && <p className="mates-empty">No one else yet. Use Invite to bring your mates along.</p>}

      {confirming && (
        <div className="warn-backdrop" role="alertdialog" aria-modal="true" aria-labelledby="warn-title" onMouseDown={(e) => e.target === e.currentTarget && !busy && setConfirming(null)}>
          <div className="warn">
            <div className="warn-icon" aria-hidden="true">
              <svg width="26" height="26" viewBox="0 0 24 24"><path d="M12 3.5 2.5 20h19L12 3.5z" fill="none" stroke="#e00" strokeWidth="2" strokeLinejoin="round" /><path d="M12 10v4.5" stroke="#e00" strokeWidth="2" strokeLinecap="round" /><circle cx="12" cy="17.2" r="1.2" fill="#e00" /></svg>
            </div>
            <h3 id="warn-title">
              {confirming.leaving ? `Leave ${trip.title}?` : `Remove ${first(confirming.member)} from ${trip.title}?`}
            </h3>
            <p>
              {confirming.leaving
                ? "You'll lose access to this trip's plans, bookings and budget. You'll need a new invite to come back."
                : `${first(confirming.member)} will lose access to this trip's plans, bookings and budget straight away. You can invite them again later.`}
            </p>
            {err && <div className="error">{err}</div>}
            <div className="warn-actions">
              <button className="warn-cancel" onClick={() => setConfirming(null)} disabled={busy}>Cancel</button>
              <button className="warn-go" onClick={doIt} disabled={busy}>
                {busy ? (confirming.leaving ? 'Leaving…' : 'Removing…') : confirming.leaving ? 'Leave trip' : 'Remove'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
