// Manage trip (/trips/:id/edit): the trip form, trip mates (invite / remove / leave), then Delete trip.
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { TripForm } from '../components/Forms';
import Modal from '../components/Modal';
import DeleteTrip from '../components/DeleteTrip';
import Mates from '../components/Mates';
import InviteSheet from '../components/InviteSheet';
import { BackButton, ui } from '../components/ui';
import { tripPeople } from '../utils';

export default function EditTrip() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const [trip, setTrip] = useState(null);
  const [err, setErr] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [inviting, setInviting] = useState(false);

  useEffect(() => {
    api(`/trips/${id}`).then((d) => setTrip(d.trip)).catch((e) => setErr(e.message));
  }, [id]);

  if (err) return (
    <div className="et">
      <div className="et-top"><BackButton to={`/trips/${id}`} /><h1>Manage trip</h1><span /></div>
      <div className="error">{err}</div>
    </div>
  );
  if (!trip) return <div className="spinner" />;

  const isOwner = String(trip.user?._id) === String(user.id);
  const save = async (body) => {
    const d = await api(`/trips/${id}`, { method: 'PATCH', body });
    nav(d.suggested ? `/trips/${id}?sent=1` : `/trips/${id}`, { replace: true });
  };
  const mates = {
    add: async (email) => setTrip((await api(`/trips/${id}/members`, { method: 'POST', body: { email } })).trip),
    remove: async (memberId) => setTrip((await api(`/trips/${id}/members/${memberId}`, { method: 'DELETE' })).trip),
    leave: async (memberId) => {
      await api(`/trips/${id}/members/${memberId}`, { method: 'DELETE' });
      nav('/', { replace: true });
    },
  };
  const remove = async () => {
    await api(`/trips/${id}`, { method: 'DELETE' });
    nav('/', { replace: true });
  };

  return (
    <div className="et">
      <div className="et-top">
        <BackButton to={`/trips/${id}`} />
        <h1>Manage trip</h1>
        <span />
      </div>

      <section className="et-section">
        <TripForm initial={trip} onSubmit={save} />
      </section>

      <section className="et-mates">
        <div className="et-mates-head">
          <h2>Trip mates</h2>
          <button type="button" className="pill-btn blue" onClick={() => setInviting(true)}>
            Invite <img src={ui('share-white.png')} alt="" width="12" height="12" />
          </button>
        </div>
        <Mates trip={trip} me={user} onAdd={mates.add} onRemove={mates.remove} onLeave={mates.leave} />
      </section>

      {isOwner && (
        <section className="et-danger">
          <h2>Delete trip</h2>
          <p>Removes the trip and everything in it for you and your mates. This can’t be undone.</p>
          <button type="button" className="et-delete" onClick={() => setDeleting(true)}>Delete trip</button>
        </section>
      )}

      {inviting && (
        <Modal title={`Invite to ${trip.title}`} onClose={() => setInviting(false)}>
          <InviteSheet trip={trip} people={tripPeople(trip)} onAdd={mates.add} />
        </Modal>
      )}

      {deleting && (
        <Modal title="Delete trip?" onClose={() => setDeleting(false)}>
          <DeleteTrip trip={trip} people={tripPeople(trip)} onDelete={remove} onCancel={() => setDeleting(false)} />
        </Modal>
      )}
    </div>
  );
}
