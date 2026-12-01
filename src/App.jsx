import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './auth';
import AuthPage from './pages/Auth';
import Trips from './pages/Trips';
import Trip from './pages/Trip';
import EditTrip from './pages/EditTrip';
import HotelPage from './pages/HotelPage';
import Join from './pages/Join';
import Settings from './pages/Settings';
import Profile from './pages/Profile';
import Follows from './pages/Follows';
import DmSplit from './pages/DmSplit';
import SideNav from './components/SideNav';
import { useIsDesktop } from './useDesktop';
import Legal from './pages/Legal';
import Consent from './pages/Consent';
import TripChat from './pages/TripChat';

// Each screen draws its own header (see the Figma frames), so the shell is just the page area.
// Trip pages are full-bleed (photo header); the rest sit in a phone-width column.
function Shell({ children }) {
  const { pathname } = useLocation();
  const desk = useIsDesktop();
  const wide = pathname.startsWith('/trips/') && !pathname.endsWith('/edit');
  const main = <main className={wide ? 'page-wide' : 'page-narrow'}>{children}</main>;
  // Desktop: a sidebar on the left and the page beside it
  return desk ? (
    <div className="app-desk">
      <SideNav />
      <div className="app-desk-main">{main}</div>
    </div>
  ) : main;
}

export default function App() {
  const { user, ready } = useAuth();
  const { pathname } = useLocation();
  // Legal pages are readable by anyone, logged in or not
  const legal = { '/terms': 'terms', '/privacy': 'privacy', '/guidelines': 'guidelines' }[pathname];
  if (legal) return <Legal doc={legal} />;
  if (!ready) return <div className="center-screen"><div className="spinner" /></div>;
  if (!user) return <AuthPage />;
  if (user.needsConsent) return <Consent />;
  return (
    <Shell>
      <Routes>
        <Route path="/" element={<Trips />} />
        <Route path="/trips/:id" element={<Trip />} />
        <Route path="/trips/:id/edit" element={<EditTrip />} />
        <Route path="/trips/:id/chat" element={<TripChat />} />
        <Route path="/trips/:id/stay/:hotelId" element={<HotelPage />} />
        <Route path="/join/:code" element={<Join />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/people/:id" element={<Profile />} />
        <Route path="/people/:id/followers" element={<Follows tab="followers" />} />
        <Route path="/people/:id/following" element={<Follows tab="following" />} />
        <Route path="/messages" element={<DmSplit />} />
        <Route path="/messages/:id" element={<DmSplit />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  );
}
