// Messages routes (/messages and /messages/:id).
// Phones: exactly as before, the inbox OR one chat full screen.
// Desktop: two panes, the inbox on the left and the open chat (or a hint) on the right.
import { useParams } from 'react-router-dom';
import { useIsDesktop } from '../useDesktop';
import Messages from './Messages';
import Chat from './Chat';

export default function DmSplit() {
  const { id } = useParams();
  const desk = useIsDesktop();
  if (!desk) return id ? <Chat /> : <Messages />;
  return (
    <div className="dm-split">
      <div className="dm-split-list">
        <Messages activeId={id} />
      </div>
      <div className="dm-split-pane">
        {id ? (
          <Chat key={id} />
        ) : (
          <div className="dm-split-empty">
            <svg width="56" height="56" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11.5C4 7.4 7.6 4.5 12 4.5s8 2.9 8 7-3.6 7-8 7c-1 0-2-.1-2.9-.4L5 19.5l1.2-3.4C4.8 14.9 4 13.3 4 11.5z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /></svg>
            <h2>Your messages</h2>
            <p>Pick a conversation on the left, or search for a trip mate to start one.</p>
          </div>
        )}
      </div>
    </div>
  );
}
