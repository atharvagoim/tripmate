// The red "Invite" button's sheet: a ready-to-send join link with Share / WhatsApp / Copy,
// plus add-by-email for the owner. Mates can share the link too once the owner has turned it on.
import { useEffect, useState } from 'react';
import { api } from '../api';
import { Avatar } from './Mates';
import { ui } from './ui';

export default function InviteSheet({ trip, people, onAdd }) {
  const [code, setCode] = useState(undefined); // undefined = loading, null = link is off
  const [owner, setOwner] = useState(false);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState('');
  const [email, setEmail] = useState('');
  const [added, setAdded] = useState('');
  const [busy, setBusy] = useState(false);
  const url = code ? `${window.location.origin}/join/${code}` : '';
  const text = `Join our trip "${trip.title}" on TripMate`;
  const canShare = typeof navigator !== 'undefined' && !!navigator.share;

  const link = async (method) => {
    setErr('');
    try {
      setCode((await api(`/trips/${trip._id}/invite`, { method })).code);
      setCopied(false);
    } catch (e) {
      setErr(e.message);
    }
  };

  // Open with a link ready: the owner gets one made automatically if it was off
  useEffect(() => {
    let live = true;
    api(`/trips/${trip._id}/invite`)
      .then(async (d) => {
        if (!live) return;
        setOwner(!!d.owner);
        if (!d.code && d.owner) {
          const made = await api(`/trips/${trip._id}/invite`, { method: 'POST' });
          if (live) setCode(made.code);
        } else setCode(d.code);
      })
      .catch((e) => live && (setErr(e.message), setCode(null)));
    return () => {
      live = false;
    };
  }, [trip._id]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setErr('Could not copy. Press and hold the link to copy it.');
    }
  };
  const [igCopied, setIgCopied] = useState(false);
  const toInstagram = async () => {
    try {
      await navigator.clipboard.writeText(`${text}: ${url}`);
      setIgCopied(true);
      setTimeout(() => setIgCopied(false), 2500);
    } catch {
      /* clipboard blocked: Instagram still opens */
    }
    window.open('https://www.instagram.com/direct/inbox/', '_blank', 'noopener');
  };
  const share = async () => {
    try {
      await navigator.share({ title: trip.title, text, url });
    } catch (e) {
      if (e.name !== 'AbortError') copy();
    }
  };
  const addByEmail = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    setAdded('');
    try {
      await onAdd(email.trim());
      setAdded(email.trim());
      setEmail('');
    } catch (e2) {
      setErr(e2.message);
    }
    setBusy(false);
  };

  return (
    <div className="invite-sheet">
      <div className="inv-going">
        <span className="inv-stack">
          {people.slice(0, 4).map((p) => <Avatar key={p.id} name={p.name} pending={p.pending} src={p.avatar} size={34} />)}
          {people.length > 4 && <span className="avatar more">+{people.length - 4}</span>}
        </span>
        <span>{people.length === 1 ? 'Just you so far' : `${people.length} going`}</span>
      </div>

      {code === undefined && <div className="inv-link skeleton" aria-label="Making your link" />}

      {code && (
        <>
          <p className="inv-lead">Anyone with this link can join the trip.</p>
          <div className="inv-link">
            <input value={url} readOnly onFocus={(e) => e.target.select()} aria-label="Invite link" />
            <button type="button" className="inv-copy icon" onClick={copy} aria-label={copied ? 'Link copied' : 'Copy link'} title={copied ? 'Copied' : 'Copy link'}>
              {copied ? (
                <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
              ) : (
                <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><rect x="8.5" y="8.5" width="11" height="11" rx="2.5" fill="none" stroke="#fff" strokeWidth="2" /><path d="M15.5 5.5v-.3a1.7 1.7 0 0 0-1.7-1.7H6.2a1.7 1.7 0 0 0-1.7 1.7v7.6a1.7 1.7 0 0 0 1.7 1.7h.3" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" /></svg>
              )}
            </button>
          </div>
          <div className="inv-apps" aria-label="Share the link">
            <a className="inv-app" href={`https://wa.me/?text=${encodeURIComponent(`${text}: ${url}`)}`} target="_blank" rel="noreferrer">
              <svg width="54" height="54" viewBox="0 0 48 48" aria-hidden="true">
                <rect width="48" height="48" rx="14" fill="#25D366" />
                <path d="M24 11.5a12.4 12.4 0 0 0-10.7 18.7L11.8 36l6-1.6A12.4 12.4 0 1 0 24 11.5z" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinejoin="round" />
                <path d="M19.6 18.4c.3-.7.7-.7 1-.7h.8c.3 0 .6.1.8.6l1 2.4c.1.3.1.6-.1.9l-.7.9c-.2.2-.2.5 0 .8.6 1 1.4 1.9 2.4 2.6.3.2.6.2.8 0l.9-1c.2-.3.6-.3.9-.2l2.3 1.1c.4.2.5.5.5.8 0 .9-.6 2.1-1.6 2.4-1 .3-2.6.3-5-1.2-2.1-1.3-3.6-3.3-4.1-4.6-.6-1.5-.5-2.8.1-3.8z" fill="#fff" />
              </svg>
              <span>WhatsApp</span>
            </a>
            <button type="button" className="inv-app" onClick={toInstagram}>
              <svg width="54" height="54" viewBox="0 0 48 48" aria-hidden="true">
                <defs>
                  <radialGradient id="ig-grad" cx="30%" cy="107%" r="150%">
                    <stop offset="0" stopColor="#fdf497" /><stop offset="0.05" stopColor="#fdf497" /><stop offset="0.45" stopColor="#fd5949" /><stop offset="0.6" stopColor="#d6249f" /><stop offset="0.9" stopColor="#285AEB" />
                  </radialGradient>
                </defs>
                <rect width="48" height="48" rx="14" fill="url(#ig-grad)" />
                <rect x="12.5" y="12.5" width="23" height="23" rx="7" fill="none" stroke="#fff" strokeWidth="2.6" />
                <circle cx="24" cy="24" r="5.6" fill="none" stroke="#fff" strokeWidth="2.6" />
                <circle cx="30.6" cy="17.4" r="1.6" fill="#fff" />
              </svg>
              <span>{igCopied ? 'Link copied' : 'Instagram'}</span>
            </button>
            <a className="inv-app" href={`https://www.snapchat.com/scan?attachmentUrl=${encodeURIComponent(url)}`} target="_blank" rel="noreferrer">
              <svg width="54" height="54" viewBox="0 0 48 48" aria-hidden="true">
                <rect width="48" height="48" rx="14" fill="#FFFC00" />
                <path d="M24 11c-4.8 0-8.2 3.5-8.2 8.3v3.2l-1.8-.6c-.6-.2-1.2.4-.9 1 .4.8 1.5 1.3 2.6 1.7-.7 2.2-2.5 4.2-4.8 5.1-.5.2-.5.9 0 1.1 1.2.5 2.6.8 3.2 1 .2.6.3 1.5 1 1.5.9 0 1.9-.5 3.5-.1 1.8.5 2.9 2.4 5.4 2.4s3.6-1.9 5.4-2.4c1.6-.4 2.6.1 3.5.1.7 0 .8-.9 1-1.5.6-.2 2-.5 3.2-1 .5-.2.5-.9 0-1.1-2.3-.9-4.1-2.9-4.8-5.1 1.1-.4 2.2-.9 2.6-1.7.3-.6-.3-1.2-.9-1l-1.8.6v-3.2c0-4.8-3.4-8.3-8.2-8.3z" fill="#fff" stroke="#000" strokeWidth="1.5" strokeLinejoin="round" />
              </svg>
              <span>Snapchat</span>
            </a>
          </div>
        </>
      )}

      {code === null && owner && (
        <button type="button" className="inv-btn black inv-on" onClick={() => link('POST')}>Turn on invite link</button>
      )}

      {code === null && !owner && (
        <p className="inv-lead">
          The invite link is off. Ask {trip.user?.name || 'the trip owner'} to tap Invite and share it with you.
        </p>
      )}


      {err && <div className="error">{err}</div>}

    </div>
  );
}
