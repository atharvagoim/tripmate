// Desktop sidebar (≥1024px): logo, Trips / Messages / Profile / Settings, and you at the bottom.
// On phones it isn't rendered; the floating bottom bar is used instead.
import { NavLink } from 'react-router-dom';
import { useAuth } from '../auth';
import Logo from './Logo';
import { Avatar } from './Mates';
import { useUnreadDMs } from '../pages/Messages';

const I = {
  trips: <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3.5" width="16" height="7" rx="2.5" fill="currentColor" /><rect x="4" y="13.5" width="16" height="7" rx="2.5" fill="currentColor" /></svg>,
  messages: <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11.5C4 7.4 7.6 4.5 12 4.5s8 2.9 8 7-3.6 7-8 7c-1 0-2-.1-2.9-.4L5 19.5l1.2-3.4C4.8 14.9 4 13.3 4 11.5z" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" /></svg>,
  profile: <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="3.8" fill="none" stroke="currentColor" strokeWidth="1.9" /><path d="M4.8 19.5c1.2-3.3 4-5 7.2-5s6 1.7 7.2 5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" /></svg>,
  settings: <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4z" fill="none" stroke="currentColor" strokeWidth="1.9" /><path d="M19.4 13.5a7.6 7.6 0 0 0 0-3l2-1.6-2-3.4-2.4 1a7.4 7.4 0 0 0-2.6-1.5L14 2.5h-4l-.4 2.5A7.4 7.4 0 0 0 7 6.5l-2.4-1-2 3.4 2 1.6a7.6 7.6 0 0 0 0 3l-2 1.6 2 3.4 2.4-1a7.4 7.4 0 0 0 2.6 1.5l.4 2.5h4l.4-2.5a7.4 7.4 0 0 0 2.6-1.5l2.4 1 2-3.4z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" /></svg>,
};

export default function SideNav() {
  const { user } = useAuth();
  const unread = useUnreadDMs();
  const item = (to, key, label, extra, end = false) => (
    <NavLink to={to} end={end} className={({ isActive }) => `snav-item ${isActive ? 'on' : ''}`}>
      <span className="snav-ico">{I[key]}</span>
      <span className="snav-label">{label}</span>
      {extra}
    </NavLink>
  );
  return (
    <aside className="snav" aria-label="Main">
      <NavLink to="/" className="snav-logo" aria-label="TripMate home"><Logo height={38} /></NavLink>
      <nav className="snav-list">
        {item('/', 'trips', 'Trips', null, true)}
        {item('/messages', 'messages', 'Messages', unread > 0 && <span className="snav-badge">{unread > 9 ? '9+' : unread}</span>)}
        {item('/profile', 'profile', 'Profile')}
        {item('/settings', 'settings', 'Settings')}
      </nav>
      <NavLink to="/profile" className="snav-me">
        <Avatar name={user.name} src={user.avatar} size={36} />
        <span className="snav-me-text">
          <b>{user.name}</b>
          {user.handle && <span>@{user.handle}</span>}
        </span>
      </NavLink>
    </aside>
  );
}
