import { useEffect, useRef, useState } from 'react';
import { Sparkles, X, Copy, Send, Loader2 } from 'lucide-react';
import './RagAssistant.css';

const BASE_URL = `${window.location.protocol}//${window.location.hostname}:8080`;

const SOURCES = [
  { value: 'PRIVATE', label: 'Private chat' },
  { value: 'GROUP', label: 'Group chat' },
  { value: 'OT', label: 'Collab doc (OT)' },
  { value: 'CRDT', label: 'Raw CRDT doc' },
];

const MODES = [
  { value: 'ASK', label: 'Ask' },
  { value: 'SUMMARIZE', label: 'Summarize' },
  { value: 'REPLY', label: 'Draft reply' },
];

const PLACEHOLDER = {
  ASK: 'Ask anything about this chat or document…',
  SUMMARIZE: 'Optional: what should the summary focus on?',
  REPLY: 'Optional: how should the reply sound? (e.g. "polite, say yes to Friday")',
};

const sourceForTab = (tab) => {
  switch (tab) {
    case 'group': return 'GROUP';
    case 'collab': return 'OT';
    case 'collab3': return 'CRDT';
    default: return 'PRIVATE';
  }
};

export default function RagAssistant({
  activeTab,
  userChat = [],
  joinedRoom,
  crdtTextRef,
  crdtDocId,
  sendPrivateMessage,
  sendGroupMessage,
}) {
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState(sourceForTab(activeTab));
  const [mode, setMode] = useState('ASK');
  const [friendChatId, setFriendChatId] = useState('');
  const [roomId, setRoomId] = useState(joinedRoom || '');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [history, setHistory] = useState([]);
  const answersEndRef = useRef(null);

  // Follow the tab the user is on.
  useEffect(() => { setSource(sourceForTab(activeTab)); }, [activeTab]);
  useEffect(() => { if (joinedRoom) setRoomId(joinedRoom); }, [joinedRoom]);
  useEffect(() => {
    if (!friendChatId && userChat.length > 0) setFriendChatId(String(userChat[0].chatId));
  }, [userChat, friendChatId]);
  useEffect(() => {
    answersEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [history, loading]);

  const friend = userChat.find((c) => String(c.chatId) === String(friendChatId));

  const targetLabel = () => {
    if (source === 'PRIVATE') return friend ? `chat with ${friend.friends}` : 'private chat';
    if (source === 'CRDT') return 'CRDT document';
    return `room ${roomId}`;
  };

  const validate = () => {
    if (source === 'PRIVATE' && !friendChatId) return 'Pick a friend first.';
    if ((source === 'GROUP' || source === 'OT') && !String(roomId).trim()) return 'Enter a room ID.';
    if (source === 'CRDT' && !(crdtTextRef?.current ?? '').trim())
      return 'The CRDT document is empty. Open the Raw CRDT tab and add some text first.';
    if (mode === 'ASK' && !query.trim()) return 'Type a question.';
    return '';
  };

  const submit = async (e) => {
    e?.preventDefault();
    const problem = validate();
    if (problem) { setError(problem); return; }
    setError('');
    setLoading(true);

    const body = {
      source,
      mode,
      query: query.trim(),
      targetId: source === 'PRIVATE' ? String(friendChatId)
        : source === 'CRDT' ? crdtDocId
        : String(roomId).trim(),
      ...(source === 'CRDT' ? { context: crdtTextRef?.current ?? '' } : {}),
    };

    // Never let the spinner run forever: the backend gives up after ~75 s, so abort a bit later.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 100_000);

    try {
      const response = await fetch(`${BASE_URL}/rag/query`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${sessionStorage.getItem('jwt')}`,
        },
        body: JSON.stringify(body),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.message || `Request failed (${response.status})`);
      }
      setHistory((prev) => [...prev, {
        id: Date.now(),
        mode,
        source,
        target: targetLabel(),
        friendName: friend?.friends,
        roomId: String(roomId).trim(),
        question: query.trim(),
        answer: data.answer,
        truncated: data.truncated,
        chunksUsed: data.chunksUsed,
        totalChunks: data.totalChunks,
      }]);
      setQuery('');
    } catch (err) {
      if (err.name === 'AbortError') {
        setError('The AI took too long to answer. Please try again.');
      } else if (err instanceof TypeError) {
        setError('Could not reach the server. Is the backend running?');
      } else {
        setError(err.message || 'Something went wrong.');
      }
    } finally {
      clearTimeout(timer);
      setLoading(false);
    }
  };

  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) submit(e);
  };

  const canSend = (item) => {
    if (item.mode !== 'REPLY') return false;
    if (item.source === 'PRIVATE') return !!item.friendName;
    if (item.source === 'GROUP') return !!joinedRoom && String(joinedRoom) === item.roomId;
    return false;
  };

  const sendDraft = (item) => {
    if (item.source === 'PRIVATE') {
      sendPrivateMessage?.(item.friendName, item.answer);
    } else if (item.source === 'GROUP') {
      sendGroupMessage?.({ type: 'CHAT', content: item.answer });
    }
  };

  if (!open) {
    return (
      <button className="rag-fab" onClick={() => setOpen(true)} title="AI assistant">
        <Sparkles size={18} />
        <span>Ask AI</span>
      </button>
    );
  }

  return (
    <aside className="rag-panel" aria-label="AI assistant">
      <header className="rag-header">
        <div className="rag-title"><Sparkles size={16} /> AI Assistant</div>
        <button className="rag-icon-btn" onClick={() => setOpen(false)} aria-label="Close"><X size={16} /></button>
      </header>

      <div className="rag-controls">
        <label className="rag-field">
          <span>Source</span>
          <select value={source} onChange={(e) => setSource(e.target.value)}>
            {SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </label>

        {source === 'PRIVATE' && (
          <label className="rag-field">
            <span>Friend</span>
            <select value={friendChatId} onChange={(e) => setFriendChatId(e.target.value)}>
              {userChat.length === 0 && <option value="">No chats yet</option>}
              {userChat.map((c) => <option key={c.chatId} value={c.chatId}>{c.friends}</option>)}
            </select>
          </label>
        )}
        {(source === 'GROUP' || source === 'OT') && (
          <label className="rag-field">
            <span>Room ID</span>
            <input value={roomId} onChange={(e) => setRoomId(e.target.value)} placeholder="e.g. 101" />
          </label>
        )}
        {source === 'CRDT' && (
          <p className="rag-hint">Uses the text currently open in the Raw CRDT tab.</p>
        )}

        <div className="rag-modes" role="tablist">
          {MODES.map((m) => (
            <button
              key={m.value}
              type="button"
              className={`rag-mode ${mode === m.value ? 'active' : ''}`}
              onClick={() => setMode(m.value)}
            >{m.label}</button>
          ))}
        </div>
      </div>

      <div className="rag-answers">
        {history.length === 0 && !loading && (
          <div className="rag-empty">
            Ask a question, get a summary, or draft a reply based on your chats and documents.
          </div>
        )}
        {history.map((item) => (
          <div key={item.id} className="rag-item">
            <div className="rag-meta">
              {MODES.find((m) => m.value === item.mode)?.label} · {item.target}
            </div>
            {item.question && <div className="rag-question">{item.question}</div>}
            <div className="rag-answer">{item.answer}</div>
            {item.truncated && (
              <div className="rag-note">Long source: used the {item.chunksUsed} most relevant of {item.totalChunks} sections.</div>
            )}
            <div className="rag-actions">
              <button className="rag-icon-btn" onClick={() => navigator.clipboard?.writeText(item.answer)} title="Copy">
                <Copy size={14} /> Copy
              </button>
              {canSend(item) && (
                <button className="rag-icon-btn" onClick={() => sendDraft(item)} title="Send this reply">
                  <Send size={14} /> Send
                </button>
              )}
            </div>
          </div>
        ))}
        {loading && (
          <div className="rag-loading"><Loader2 size={16} className="rag-spin" /> Reading {targetLabel()}…</div>
        )}
        <div ref={answersEndRef} />
      </div>

      <form className="rag-input" onSubmit={submit}>
        {error && <div className="rag-error">{error}</div>}
        <textarea
          rows={2}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={PLACEHOLDER[mode]}
          disabled={loading}
        />
        <button type="submit" className="rag-submit" disabled={loading}>
          {mode === 'ASK' ? 'Ask' : mode === 'SUMMARIZE' ? 'Summarize' : 'Draft'}
        </button>
      </form>
    </aside>
  );
}
