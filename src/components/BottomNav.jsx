// Floating tab bar (Trips · Messages · Profile) with an optional black "+" button on the right.
import { NavLink } from 'react-router-dom';

const Icon = {
  trips: (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3.5" width="16" height="7" rx="2.5" fill="currentColor" /><rect x="4" y="13.5" width="16" height="7" rx="2.5" fill="currentColor" /></svg>
  ),
  messages: (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11.5C4 7.4 7.6 4.5 12 4.5s8 2.9 8 7-3.6 7-8 7c-1 0-2-.1-2.9-.4L5 19.5l1.2-3.4C4.8 14.9 4 13.3 4 11.5z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /></svg>
  ),
  profile: (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="3.8" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M4.8 19.5c1.2-3.3 4-5 7.2-5s6 1.7 7.2 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
  ),
};

export default function BottomNav({ unread = 0, onPlus, plusLabel = 'Plan a trip' }) {
  const tab = (to, key, label, extra) => (
    <NavLink to={to} end className={({ isActive }) => `bnav-tab ${isActive ? 'on' : ''}`} aria-label={label} title={label}>
      {Icon[key]}
      {extra}
    </NavLink>
  );
  return (
    <nav className="bnav" aria-label="Main">
      <div className="bnav-pill">
        {tab('/', 'trips', 'Trips')}
        {tab('/messages', 'messages', unread ? `Messages, ${unread} unread` : 'Messages', unread > 0 && <span className="bnav-dot" aria-hidden="true" />)}
        {tab('/profile', 'profile', 'Profile')}
      </div>
      {onPlus && (
        <button type="button" className="bnav-plus" onClick={onPlus} aria-label={plusLabel} title={plusLabel}>
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="#fff" strokeWidth="3" strokeLinecap="round" /></svg>
        </button>
      )}
    </nav>
  );
}
