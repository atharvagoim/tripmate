import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { Avatar } from '../components/Mates';
import { BackButton } from '../components/ui';
import UsernameField from '../components/UsernameField';
import { PasswordChecklist, passwordOk, nameError } from '../validate';
import Modal from '../components/Modal';
import DeleteTrip from '../components/DeleteTrip';
import { fmtTripRange } from '../components/ui';
import { tripPeople } from '../utils';

const SIZE = 256; // stored photo is a 256×256 square

// Centre-crop and shrink a picked image in the browser, so only a small JPEG is uploaded
async function toSquareJpeg(file) {
  if (!file.type.startsWith('image/')) throw new Error('Please pick an image file');
  if (file.size > 15 * 1024 * 1024) throw new Error('That image is over 15 MB, pick a smaller one');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("Couldn't read that image. Try a JPEG or PNG."));
      i.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; // transparent PNGs get a white background
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, SIZE, SIZE);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function Section({ title, desc, children, danger }) {
  return (
    <section className={`card settings-section ${danger ? 'danger' : ''}`}>
      <div className="settings-head">
        <h3>{title}</h3>
        {desc && <p className="muted small">{desc}</p>}
      </div>
      {children}
    </section>
  );
}

function Status({ ok, err }) {
  if (err) return <div className="error">{err}</div>;
  if (ok) return <div className="success small">{ok}</div>;
  return null;
}

function ProfileSection() {
  const { user, setUser } = useAuth();
  const fileRef = useRef(null);
  const [name, setName] = useState(user.name);
  const [homeCity, setHomeCity] = useState(user.homeCity || '');
  const [handle, setHandle] = useState(user.handle || '');
  const [handleOk, setHandleOk] = useState(true);
  const [photo, setPhoto] = useState(user.avatar || ''); // what's shown (may be unsaved)
  const [busy, setBusy] = useState(false);
  const [ok, setOk] = useState('');
  const [err, setErr] = useState('');

  const dirty = name.trim() !== user.name || homeCity.trim() !== (user.homeCity || '') || photo !== (user.avatar || '') || handle !== (user.handle || '');

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow picking the same file again
    if (!file) return;
    setErr('');
    setOk('');
    try {
      setPhoto(await toSquareJpeg(file));
    } catch (ex) {
      setErr(ex.message);
    }
  };

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    setOk('');
    try {
      const d = await api('/auth/me', { method: 'PATCH', body: { name, homeCity, avatar: photo, ...(handle !== (user.handle || '') ? { handle } : {}) } });
      setUser(d.user);
      setOk('Profile saved');
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="Profile">
      <form className="form" onSubmit={save}>
        <div className="photo-row">
          <Avatar name={name || user.name} src={photo} size={88} />
          <div className="photo-actions">
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/heic,image/*" hidden onChange={pick} />
            <button type="button" className="btn soft sm" onClick={() => fileRef.current?.click()}>
              {photo ? 'Change photo' : 'Upload photo'}
            </button>
            {photo && (
              <button type="button" className="photo-remove" onClick={() => setPhoto('')} aria-label="Remove photo" title="Remove photo">
                <img src="/ui/bin.png" alt="" width="26" height="26" />
              </button>
            )}
            <p className="muted tiny">Square crop from the centre. JPEG, PNG or WebP.</p>
          </div>
        </div>
        <div className="grid2">
          <label>Name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required /></label>
          <label>Home city <span className="muted">(default "travelling from")</span>
            <input value={homeCity} onChange={(e) => setHomeCity(e.target.value)} placeholder="Mumbai" maxLength={80} />
          </label>
        </div>
        {user.nextHandleChange ? (
          <label>Username
            <input value={`@${user.handle}`} disabled />
            <span className="field-note">You can change your username again on {new Date(user.nextHandleChange).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}.</span>
          </label>
        ) : (
          <div>
            <UsernameField value={handle} onChange={setHandle} current={user.handle || ''} onStatus={setHandleOk} />
            <span className="field-note">You can change your username once every 14 days.</span>
          </div>
        )}
        <label>Email<input value={user.email} disabled /></label>
        {user.dob && (
          <label>Date of birth <span className="muted">(can't be changed)</span>
            <input value={new Date(`${user.dob}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })} disabled />
          </label>
        )}
        <Status ok={ok} err={err} />
        <div className="form-actions">
          {dirty && (
            <button type="button" className="btn ghost" onClick={() => { setName(user.name); setHomeCity(user.homeCity || ''); setPhoto(user.avatar || ''); setHandle(user.handle || ''); setErr(''); }}>
              Undo changes
            </button>
          )}
          <button className="btn primary" disabled={busy || !dirty || !handleOk || Boolean(nameError(name))}>{busy ? 'Saving…' : 'Save profile'}</button>
        </div>
      </form>
    </Section>
  );
}

function PasswordSection() {
  const [f, setF] = useState({ current: '', next: '', confirm: '' });
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ok, setOk] = useState('');
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const save = async (e) => {
    e.preventDefault();
    setErr('');
    setOk('');
    if (!passwordOk(f.next)) return setErr('New password needs at least 8 characters, a letter and a number');
    if (f.next === f.current) return setErr('Choose a password different from your current one');
    if (f.next !== f.confirm) return setErr("New passwords don't match");
    setBusy(true);
    try {
      await api('/auth/password', { method: 'POST', body: { current: f.current, next: f.next } });
      setF({ current: '', next: '', confirm: '' });
      setOk('Password changed');
      setOpen(false); // close the drop-down; the row shows "Password changed ✓"
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  };

  // Drop-down: closed by default, tap the row to open the fields
  return (
    <section className="card settings-section">
      <button type="button" className="pw-toggle" aria-expanded={open} aria-controls="pw-body" onClick={() => setOpen((o) => !o)}>
        <span className="pw-toggle-text">
          <h3>Change password</h3>
          {ok && !open && <span className="pw-ok">{ok} ✓</span>}
        </span>
        <svg className={`pw-chevron ${open ? 'up' : ''}`} width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 9l6 6 6-6" fill="none" stroke="#000" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div id="pw-body" className={`pw-body ${open ? 'open' : ''}`} inert={open ? undefined : ''}>
        <div>
          <form className="form" onSubmit={save}>
            <label>Current password<input type="password" autoComplete="current-password" value={f.current} onChange={set('current')} required /></label>
            <div className="grid2">
              <label>New password<input type="password" autoComplete="new-password" minLength={8} maxLength={128} value={f.next} onChange={set('next')} required />{f.next && <PasswordChecklist value={f.next} />}</label>
              <label>Confirm new password<input type="password" autoComplete="new-password" minLength={8} maxLength={128} value={f.confirm} onChange={set('confirm')} required />{f.confirm && f.confirm !== f.next && <span className="field-note bad">Doesn't match yet</span>}</label>
            </div>
            <Status ok={ok} err={err} />
            <div className="form-actions">
              <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>
            </div>
          </form>
        </div>
      </div>
    </section>
  );
}

function DangerSection() {
  const { logout } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const del = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      await api('/auth/me', { method: 'DELETE', body: { password } });
      logout();
      nav('/', { replace: true });
    } catch (ex) {
      setErr(ex.message);
      setBusy(false);
    }
  };

  return (
    <Section title="Delete account" danger desc="Deletes your account and every trip you own. You'll also be removed from trips others added you to. This can't be undone.">
      {!open ? (
        <div className="form-actions start">
          <button className="btn ghost danger" onClick={() => setOpen(true)}>Delete my account…</button>
        </div>
      ) : (
        <form className="form" onSubmit={del}>
          <label>Enter your password to confirm
            <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus />
          </label>
          <Status err={err} />
          <div className="form-actions">
            <button type="button" className="btn ghost" onClick={() => { setOpen(false); setPassword(''); setErr(''); }}>Cancel</button>
            <button className="btn danger-solid" disabled={busy || !password}>{busy ? 'Deleting…' : 'Delete forever'}</button>
          </div>
        </form>
      )}
    </Section>
  );
}

// Every trip you're on: open it, manage it, delete it (host) or leave it (mate). Closed by default.
function TripsSection() {
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [trips, setTrips] = useState(null);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [deleting, setDeleting] = useState(null); // full trip, for the type-the-name sheet
  const [leaving, setLeaving] = useState(null); // trip summary
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || trips) return;
    api('/trips').then((d) => setTrips(d.trips)).catch((e) => setErr(e.message));
  }, [open, trips]);

  const hosted = (trips || []).filter((t) => t.isOwner);
  const joined = (trips || []).filter((t) => !t.isOwner);
  const gone = (id, msg) => {
    setTrips((all) => all.filter((t) => t._id !== id));
    setOk(msg);
  };

  const startDelete = async (t) => {
    setErr('');
    try {
      setDeleting((await api(`/trips/${t._id}`)).trip);
    } catch (e) {
      setErr(e.message);
    }
  };
  const doDelete = async () => {
    await api(`/trips/${deleting._id}`, { method: 'DELETE' });
    const title = deleting.title;
    setDeleting(null);
    gone(deleting._id, `Deleted ${title}`);
  };
  const doLeave = async () => {
    setBusy(true);
    setErr('');
    try {
      await api(`/trips/${leaving._id}/members/${leaving.myMemberId}`, { method: 'DELETE' });
      const title = leaving.title;
      gone(leaving._id, `You left ${title}`);
      setLeaving(null);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const row = (t) => (
    <li key={t._id} className="mt-row">
      <button type="button" className="mt-main" onClick={() => nav(`/trips/${t._id}`)}>
        <span className="mt-title">{t.title}</span>
        <span className="mt-meta">
          {[t.startDate ? fmtTripRange(t.startDate, t.endDate) : 'No dates yet', `${(t.mates || 0) + 1} ${(t.mates || 0) === 0 ? 'person' : 'people'}`, !t.isOwner && t.ownerName && `Host: ${t.ownerName}`].filter(Boolean).join(' · ')}
        </span>
      </button>
      <span className="mt-actions">
        <button type="button" className="mt-btn" onClick={() => nav(`/trips/${t._id}/edit`)}>Manage</button>
        {t.isOwner ? (
          <button type="button" className="mt-btn danger" onClick={() => startDelete(t)}>Delete</button>
        ) : (
          <button type="button" className="mt-btn danger" onClick={() => setLeaving(t)} disabled={!t.myMemberId}>Leave</button>
        )}
      </span>
    </li>
  );

  return (
    <section className="card settings-section">
      <button type="button" className="pw-toggle" aria-expanded={open} aria-controls="mt-body" onClick={() => setOpen((o) => !o)}>
        <span className="pw-toggle-text">
          <h3>Manage trips</h3>
          {ok && !open && <span className="pw-ok">{ok}</span>}
        </span>
        <svg className={`pw-chevron ${open ? 'up' : ''}`} width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 9l6 6 6-6" fill="none" stroke="#000" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div id="mt-body" className={`pw-body ${open ? 'open' : ''}`} inert={open ? undefined : ''}>
        <div>
          <div className="mt-body">
            {err && <div className="error">{err}</div>}
            {ok && <div className="success small">{ok}</div>}
            {!trips && !err && <div className="spinner" />}
            {trips && !trips.length && <p className="mt-empty">You're not on any trips yet.</p>}
            {hosted.length > 0 && (
              <>
                <h4 className="mt-h">Hosted by you <span>{hosted.length}</span></h4>
                <ul className="mt-list">{hosted.map(row)}</ul>
              </>
            )}
            {joined.length > 0 && (
              <>
                <h4 className="mt-h">Joined <span>{joined.length}</span></h4>
                <ul className="mt-list">{joined.map(row)}</ul>
              </>
            )}
          </div>
        </div>
      </div>

      {deleting && (
        <Modal title="Delete trip?" onClose={() => setDeleting(null)}>
          <DeleteTrip trip={deleting} people={tripPeople(deleting)} onDelete={doDelete} onCancel={() => setDeleting(null)} />
        </Modal>
      )}
      {leaving && (
        <Modal title="Leave trip?" onClose={() => !busy && setLeaving(null)}>
          <div className="mt-leave">
            <p>You'll lose access to <b>{leaving.title}</b>: its plans, budget and group chat. {leaving.ownerName ? `${leaving.ownerName.split(' ')[0]} can` : 'The host can'} invite you back later.</p>
            {err && <div className="error">{err}</div>}
            <div className="del-actions">
              <button type="button" className="del-cancel" onClick={() => setLeaving(null)} disabled={busy}>Cancel</button>
              <button type="button" className="del-go" onClick={doLeave} disabled={busy}>{busy ? 'Leaving…' : 'Leave trip'}</button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}

export default function Settings() {
  const { logout } = useAuth();
  return (
    <div className="settings">
      <div className="settings-top">
        <BackButton to="/profile" />
        <button className="settings-logout" onClick={logout}>Log out</button>
      </div>
      <div className="page-head">
        <h1>Settings</h1>
      </div>
      <ProfileSection />
      <TripsSection />
      <PasswordSection />
      <section className="card settings-section legal-links">
        <h3>Legal</h3>
        <Link to="/terms">Terms of Service</Link>
        <Link to="/privacy">Privacy Policy</Link>
        <Link to="/guidelines">Community Guidelines</Link>
      </section>
      <DangerSection />
    </div>
  );
}
