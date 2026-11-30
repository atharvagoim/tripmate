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
import Messages from './pages/Messages';
import Chat from './pages/Chat';
import TripChat from './pages/TripChat';

// Each screen draws its own header (see the Figma frames), so the shell is just the page area.
// Trip pages are full-bleed (photo header); the rest sit in a phone-width column.
function Shell({ children }) {
  const { pathname } = useLocation();
  const wide = pathname.startsWith('/trips/') && !pathname.endsWith('/edit');
  return <main className={wide ? 'page-wide' : 'page-narrow'}>{children}</main>;
}

export default function App() {
  const { user, ready } = useAuth();
  if (!ready) return <div className="center-screen"><div className="spinner" /></div>;
  if (!user) return <AuthPage />;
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
        <Route path="/messages" element={<Messages />} />
        <Route path="/messages/:id" element={<Chat />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  );
}
