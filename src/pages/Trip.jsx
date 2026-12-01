import { useEffect, useState, useCallback } from 'react';
import { useNavigate, useParams, useSearchParams, Link } from 'react-router-dom';
import { api } from '../api';
import Modal from '../components/Modal';
import { TripForm, StayForm, TransportForm, ExpenseForm, PlanForm } from '../components/Forms';
import Budget from '../components/Budget';
import Itinerary from '../components/Itinerary';
import ExploreChat from '../components/ExploreChat';
import GettingThere from '../components/GettingThere';
import Saved from '../components/Saved';
import FindStays from '../components/FindStays';
import Mates, { Avatar } from '../components/Mates';
import InviteSheet from '../components/InviteSheet';
import Suggestions from '../components/Suggestions';
import DeleteTrip from '../components/DeleteTrip';
import { BackButton, SectionIcon, ui, fmtDM, tripPlace } from '../components/ui';
import { useAuth } from '../auth';
import { tripPeople, myPersonId } from '../utils';

// The first five match the Figma icon row; Saved and Day plan scroll in after them
// Section order: Itinerary, Find stays, Explore, Budget, Travel, Saved, Day plan (then Edit)
const TABS = [
  { id: 'plan', label: 'Itinerary' },
  { id: 'stays', label: 'Find stays' },
  { id: 'explore', label: 'Explore' },
  { id: 'budget', label: 'Budget' },
  { id: 'travel', label: 'Travel' },
  { id: 'saved', label: 'Saved', icon: '' },
  { id: 'chat', label: 'Chat' }, // opens the group chat page
];

export default function Trip() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  // The + on a home card lands here with ?add=1: open the "Add to trip" menu once
  useEffect(() => {
    if (params.get('add') !== '1') return;
    setModal({ type: 'add' });
    const p = new URLSearchParams(params);
    p.delete('add');
    setParams(p, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const tab = params.get('tab') && params.get('tab') !== 'day' ? params.get('tab') : 'plan';
  const [trip, setTrip] = useState(null);
  const [err, setErr] = useState('');
  const [modal, setModal] = useState(null); // {type, item}
  const [chatUnread, setChatUnread] = useState(0);
  useEffect(() => {
    api(`/trips/${id}`)
      .then((d) => {
        setTrip(d.trip);
        setChatUnread(d.chatUnread || 0);
      })
      .catch((e) => setErr(e.message));
  }, [id]);

  // Saved: count places saved since this device last opened the Saved tab (red badge on its icon)
  const seenKey = `tm_seen_saved_${id}`;
  const [seenSaved, setSeenSaved] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(seenKey));
    } catch {
      return null;
    }
  });
  const savedIds = trip ? trip.saved.map((s) => String(s._id)) : null;
  const savedSig = savedIds ? savedIds.join(',') : '';
  useEffect(() => {
    if (!savedIds) return;
    // first visit on this device: everything already there counts as seen; opening Saved marks all seen
    if (seenSaved == null || tab === 'saved') {
      const missing = savedIds.some((x) => !(seenSaved || []).includes(x));
      if (seenSaved == null || missing) {
        localStorage.setItem(seenKey, JSON.stringify(savedIds));
        setSeenSaved(savedIds);
      }
    }
  }, [savedSig, tab]); // eslint-disable-line react-hooks/exhaustive-deps
  const newSaved = savedIds && seenSaved ? savedIds.filter((x) => !seenSaved.includes(x)).length : 0;

  // Short message at the bottom, e.g. "Sent to Asha for approval"
  const [toast, setToast] = useState('');
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 2800);
    return () => clearTimeout(t);
  }, [toast]);
  const hostFirst = trip?.user?.name?.split(' ')[0] || 'the host';
  const sentMsg = `Sent to ${hostFirst} for approval`;
  useEffect(() => {
    if (params.get('sent') !== '1' || !trip) return;
    setToast(sentMsg);
    const p = new URLSearchParams(params);
    p.delete('sent');
    setParams(p, { replace: true });
  }, [trip]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = useCallback(() => setModal(null), []);
  const setTab = (t) => setParams(t === 'plan' ? {} : { tab: t }, { replace: true });

  // generic sub-doc helpers
  const apply = (d) => {
    setTrip(d.trip);
    if (d.suggested) setToast(sentMsg);
    return d;
  };
  const sub = {
    add: async (path, body) => apply(await api(`/trips/${id}/${path}`, { method: 'POST', body })),
    update: async (path, subId, body) => apply(await api(`/trips/${id}/${path}/${subId}`, { method: 'PATCH', body })),
    remove: async (path, subId) => apply(await api(`/trips/${id}/${path}/${subId}`, { method: 'DELETE' })),
  };
  const suggestions = {
    approve: async (sg) => {
      try {
        apply(await api(`/trips/${id}/suggestions/${sg._id}/approve`, { method: 'POST' }));
        setToast('Approved and added to the trip');
      } catch (e) {
        // the item it pointed at is gone; refresh so the dropped suggestion disappears
        api(`/trips/${id}`).then((d) => setTrip(d.trip)).catch(() => {});
        throw e;
      }
    },
    reject: async (sg) => apply(await api(`/trips/${id}/suggestions/${sg._id}`, { method: 'DELETE' })),
  };

  if (err) return <div className="error">{err} <Link to="/">Back</Link></div>;
  if (!trip) return <div className="spinner" />;

  const people = tripPeople(trip);
  const myId = myPersonId(trip, user);

  const saveTrip = async (body) => {
    apply(await api(`/trips/${id}`, { method: 'PATCH', body }));
    close();
  };
  const isHost = String(trip.user?._id) === String(user.id);
  const pendingCount = (trip.suggestions || []).length;
  const myPending = (trip.suggestions || []).filter((x) => String(x.by?._id) === String(user.id)).length;
  const showSuggest = isHost || myPending > 0 || tab === 'suggest';
  const tabs = showSuggest ? [...TABS, { id: 'suggest', label: 'Suggestions' }] : TABS;
  // Confirmed in the DeleteTrip sheet (type the trip's name)
  const deleteTrip = async () => {
    await api(`/trips/${id}`, { method: 'DELETE' });
    nav('/', { replace: true });
  };

  const isOwner = String(trip.user?._id) === String(user.id);
  const mates = {
    add: async (email) => setTrip((await api(`/trips/${id}/members`, { method: 'POST', body: { email } })).trip),
    remove: async (memberId) => setTrip((await api(`/trips/${id}/members/${memberId}`, { method: 'DELETE' })).trip),
    leave: async (memberId) => {
      await api(`/trips/${id}/members/${memberId}`, { method: 'DELETE' });
      nav('/');
    },
  };

  const openStay = (item) => setModal({ type: 'stay', item });
  const openTransport = (item) => setModal({ type: 'transport', item });
  const openExpense = (item) => setModal({ type: 'expense', item });
  const openCost = (kind, item) => (kind === 'stay' ? openStay : kind === 'transport' ? openTransport : openExpense)(item);

  const lastStay = trip.stays[trip.stays.length - 1];

  return (
    <>
      {/* Photo header (Figma frame 3) */}
      {/* Plain header: back + trip name (no cover picture) */}
      <header className="trip-head">
        <BackButton label="All trips" />
        <h1 className="trip-head-title">
          <span className="trip-name">{trip.title}</span>
          {/* Dates next to the name, only once they're set */}
          {trip.startDate && (
            <span className="trip-head-dates">
              {fmtDM(trip.startDate)}
              {trip.endDate && fmtDM(trip.endDate) !== fmtDM(trip.startDate) ? ` – ${fmtDM(trip.endDate)}` : ''}
            </span>
          )}
        </h1>
        <span className="trip-head-space" />
      </header>

      <div className="trip-sheet">
        <div className="trip-bar">
          <button className="trip-avatars" onClick={() => setModal({ type: 'mates' })} aria-label={`Trip mates (${people.length})`} title="Trip mates">
            {/* You first, with the blue ring; then the others */}
            {[...people].sort((x, y) => (y.userId === String(user.id)) - (x.userId === String(user.id))).slice(0, 2).map((p) => (
              <span key={p.id} className={`ta-face ${p.userId === String(user.id) ? 'me' : ''}`}>
                <Avatar name={p.name} pending={p.pending} src={p.avatar} size={42} />
              </span>
            ))}
            {people.length > 2 && <span className="avatar more">+{people.length - 2}</span>}
            <span className="ta-count">{people.length} {people.length === 1 ? 'person' : 'people'}</span>
          </button>
          <div className="trip-bar-actions">
            <button className="pill-btn blue" onClick={() => setModal({ type: 'invite' })}>
              Invite <img src={ui('share-white.png')} alt="" width="12" height="12" />
            </button>
          </div>
        </div>
        <nav className="section-row" aria-label="Trip sections">
          {tabs.flatMap((t, ti) => [
            <button key={t.id} className={`section-tab ${tab === t.id ? 'on' : ''}`} onClick={() => (t.id === 'chat' ? nav(`/trips/${id}/chat`) : setTab(t.id))} aria-current={tab === t.id ? 'page' : undefined}>
              <span className="section-ico-wrap">
                <SectionIcon id={t.id} emoji={t.icon} />
                {t.id === 'saved' && newSaved > 0 && tab !== 'saved' && (
                  <span className="section-dot" aria-label={`${newSaved} new`}>{newSaved > 9 ? '9+' : newSaved}</span>
                )}
                {t.id === 'chat' && chatUnread > 0 && (
                  <span className="section-dot" aria-label={`${chatUnread} unread`}>{chatUnread > 9 ? '9+' : chatUnread}</span>
                )}
                {t.id === 'suggest' && isHost && pendingCount > 0 && (
                  <span className="section-dot" aria-label={`${pendingCount} waiting`}>{pendingCount > 9 ? '9+' : pendingCount}</span>
                )}
              </span>
              <span className="section-label">{t.label}</span>
            </button>,
            // "Edit" comes last in the row; it opens the Edit trip sheet instead of a tab
            ti === tabs.length - 1 && (
              <button key="edit" className="section-tab" onClick={() => nav(`/trips/${id}/edit`)}>
                <SectionIcon id="edit" />
                <span className="section-label">Manage</span>
              </button>
            ),
          ])}
        </nav>

        <div className="trip-content">
      {tab === 'plan' && (
        <Itinerary
          trip={trip}
          people={people}
          onAddStay={() => openStay({})}
          onAddTransport={() => openTransport({})}
          onEditStay={openStay}
          onEditTransport={openTransport}
          onExplore={(stayId) => setParams({ tab: 'explore', stay: stayId }, { replace: true })}
          onExploreCat={(cat) => setParams(cat ? { tab: 'explore', cat } : { tab: 'explore' }, { replace: true })}
          onAddMenu={() => setModal({ type: 'add' })}
          onEditPlace={(s) => setModal({ type: 'plan', item: s })}
        />
      )}
      {tab === 'budget' && (
        <Budget trip={trip} myId={myId} onAddExpense={() => openExpense({})} onEdit={openCost} onMates={() => setModal({ type: 'mates' })} />
      )}
      {tab === 'stays' && <FindStays trip={trip} onAddStay={(b) => sub.add('stays', b)} />}
      {tab === 'explore' && (
        <ExploreChat
          trip={trip}
          key={`${params.get('stay') || ''}|${params.get('cat') || ''}`}
          initialStay={params.get('stay')}
          initialCat={params.get('cat')}
          onSave={(item) => sub.add('saved', item)}
          onAddStay={() => openStay({})}
        />
      )}
      {tab === 'travel' && <GettingThere trip={trip} onAdd={(defaults) => setModal({ type: 'transport', item: {}, defaults })} />}
      {tab === 'suggest' && (
        <Suggestions trip={trip} me={user} isHost={isHost} onApprove={suggestions.approve} onReject={suggestions.reject} />
      )}
      {tab === 'saved' && (
        <Saved
          trip={trip}
          onToggle={(s) => sub.update('saved', s._id, { done: !s.done })}
          onRemove={(s) => sub.remove('saved', s._id)}
          onExplore={() => setTab('explore')}
          onPlan={(s) => setModal({ type: 'plan', item: s })}
        />
      )}
        </div>
      </div>

      {modal?.type === 'add' && (
        <Modal title="Add to trip" onClose={close} className="add-sheet">
          <div className="add-list">
            <button className="add-row" onClick={() => openStay({})}>
              <span className="add-ico"><SectionIcon id="stays" /></span>
              <span className="add-text"><b>Hotel / Airbnb</b><span>Where you’re staying</span></span>
              <svg className="add-chev" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
            <button className="add-row" onClick={() => openTransport({})}>
              <span className="add-ico"><SectionIcon id="travel" /></span>
              <span className="add-text"><b>Flight / train / car</b><span>How you’re getting around</span></span>
              <svg className="add-chev" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
            <button className="add-row" onClick={() => openExpense({})}>
              <span className="add-ico"><SectionIcon id="budget" /></span>
              <span className="add-text"><b>Expense</b><span>Food, tickets, anything you paid for</span></span>
              <svg className="add-chev" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
          </div>
        </Modal>
      )}
      {modal?.type === 'trip' && (
        <Modal title="Edit trip" onClose={close}>
          <TripForm initial={trip} onSubmit={saveTrip} onDelete={isOwner ? () => setModal({ type: 'delete' }) : undefined} />
        </Modal>
      )}
      {modal?.type === 'delete' && (
        <Modal title="Delete trip?" onClose={close}>
          <DeleteTrip trip={trip} people={people} onDelete={deleteTrip} onCancel={() => setModal({ type: 'trip' })} />
        </Modal>
      )}
      {modal?.type === 'expense' && (
        <Modal title={modal.item._id ? 'Edit expense' : 'Add expense'} onClose={close}>
          <ExpenseForm
            people={people}
            me={myId}
            initial={modal.item}
            onSubmit={async (b) => {
              modal.item._id ? await sub.update('expenses', modal.item._id, b) : await sub.add('expenses', b);
              close();
            }}
            onDelete={
              modal.item._id &&
              (async () => {
                if (confirm('Delete this expense?')) {
                  await sub.remove('expenses', modal.item._id);
                  close();
                }
              })
            }
          />
        </Modal>
      )}
      {modal?.type === 'plan' && (
        <Modal title={modal.item.planAt ? 'On your itinerary' : 'Add to itinerary'} onClose={close}>
          <PlanForm
            place={modal.item}
            trip={trip}
            onSubmit={async (b) => {
              await sub.update('saved', modal.item._id, b);
              close();
            }}
            onRemove={modal.item.planAt && (async () => {
              await sub.update('saved', modal.item._id, { planAt: null });
              close();
            })}
          />
        </Modal>
      )}
      {modal?.type === 'invite' && (
        <Modal title={`Invite to ${trip.title}`} onClose={close}>
          <InviteSheet trip={trip} people={people} onAdd={mates.add} />
        </Modal>
      )}
      {modal?.type === 'mates' && (
        <Modal title="Members" onClose={close}>
          <Mates trip={trip} me={user} onAdd={mates.add} onRemove={mates.remove} onLeave={mates.leave} />
        </Modal>
      )}
      {modal?.type === 'stay' && (
        <Modal title={modal.item._id ? 'Edit stay' : 'Add a stay'} onClose={close}>
          <StayForm
            people={people}
            me={myId}
            initial={modal.item._id ? modal.item : { city: trip.destination }}
            onSubmit={async (b) => {
              modal.item._id ? await sub.update('stays', modal.item._id, b) : await sub.add('stays', b);
              close();
            }}
            onDelete={
              modal.item._id &&
              (async () => {
                if (confirm('Delete this stay?')) {
                  await sub.remove('stays', modal.item._id);
                  close();
                }
              })
            }
          />
        </Modal>
      )}
      {modal?.type === 'transport' && (
        <Modal title={modal.item._id ? 'Edit ticket' : 'Add travel'} onClose={close}>
          <TransportForm
            people={people}
            me={myId}
            initial={modal.item}
            defaults={modal.defaults || { from: trip.transports.length ? lastStay?.city || '' : trip.origin, to: trip.transports.length ? '' : trip.stays[0]?.city || trip.destination }}
            onSubmit={async (b) => {
              modal.item._id ? await sub.update('transports', modal.item._id, b) : await sub.add('transports', b);
              close();
            }}
            onDelete={
              modal.item._id &&
              (async () => {
                if (confirm('Delete this ticket?')) {
                  await sub.remove('transports', modal.item._id);
                  close();
                }
              })
            }
          />
        </Modal>
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  );
}
