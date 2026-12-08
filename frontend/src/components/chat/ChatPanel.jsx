import { useRef, useEffect } from 'react';
import MessageInput from './MessageInput';

const isSafeHttpUrl = (url = '') => /^https?:\/\/.+/i.test(url);

const formatTime = (isoDate) => {
  if (!isoDate) return '';
  try {
    return new Date(isoDate).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
};

const ChatPanel = ({
  isOpen,
  onClose,
  messages = [],
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  onSendMessage,
  onDeleteMessage,
  onTyping,
  typingUsers = [],
  currentUserId,
  projectOwnerId
}) => {
  const listRef = useRef(null);
  const bottomRef = useRef(null);
  const prevCountRef = useRef(0);
  const prependingRef = useRef(false);
  const prevScrollHeightRef = useRef(0);

  // Scroll to bottom when opening or receiving new message; keep scroll anchor when prepending older history
  useEffect(() => {
    if (!isOpen) return;

    const prevCount = prevCountRef.current;
    prevCountRef.current = messages.length;

    if (prependingRef.current) {
      prependingRef.current = false;
      const el = listRef.current;
      if (el && prevScrollHeightRef.current > 0) {
        const delta = el.scrollHeight - prevScrollHeightRef.current;
        if (delta > 0) el.scrollTop += delta;
      }
      prevScrollHeightRef.current = 0;
      return;
    }

    if (messages.length >= prevCount) {
      bottomRef.current?.scrollIntoView({ behavior: prevCount === 0 ? 'auto' : 'smooth' });
    }
  }, [isOpen, messages.length]);

  if (!isOpen) return null;

  const canDelete = (msg) => {
    const senderId = msg.sender?._id || msg.sender;
    return (
      (senderId && currentUserId && senderId.toString() === currentUserId.toString()) ||
      (projectOwnerId && currentUserId && projectOwnerId.toString() === currentUserId.toString())
    );
  };

  const handleLoadOlder = async () => {
    prependingRef.current = true;
    prevScrollHeightRef.current = listRef.current?.scrollHeight || 0;
    const ok = await onLoadMore?.();
    if (!ok) {
      prependingRef.current = false;
      prevScrollHeightRef.current = 0;
    }
  };

  const typingNames = typingUsers.map((u) => u.name).filter(Boolean);
  const typingLabel =
    typingNames.length === 1
      ? `${typingNames[0]} is typing...`
      : typingNames.length > 1
        ? `${typingNames.slice(0, 2).join(', ')} are typing...`
        : '';

  return (
    <aside className="chat-panel" aria-label="Team chat">
      <div className="chat-header">
        <div className="chat-header-title">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
          </svg>
          <span>Team Chat</span>
        </div>
        <button
          type="button"
          className="chat-close-btn"
          onClick={onClose}
          title="Close chat"
          aria-label="Close chat"
        >
          ✕
        </button>
      </div>

      <div className="chat-messages-list" ref={listRef}>
        {hasMore && (
          <div className="chat-load-more-wrap">
            <button
              type="button"
              className="chat-load-more-btn"
              onClick={handleLoadOlder}
              disabled={loadingMore}
            >
              {loadingMore ? 'Loading...' : 'Load older messages'}
            </button>
          </div>
        )}

        {messages.length === 0 ? (
          <div className="chat-empty-state">
            <p>No messages yet.</p>
            <span>Start collaborating with your team here.</span>
          </div>
        ) : (
          messages.map((msg) => {
            const senderId = msg.sender?._id || msg.sender;
            const isOwn = Boolean(
              senderId && currentUserId && senderId.toString() === currentUserId.toString()
            );
            const senderName = msg.sender?.name || 'Teammate';
            const attachment = msg.fileAttachment;
            const hasAttachment = Boolean(attachment?.url && isSafeHttpUrl(attachment.url));

            return (
              <div
                key={msg._id}
                className={`chat-message-row ${isOwn ? 'own' : 'peer'}`}
              >
                {!isOwn && (
                  <div className="chat-avatar" title={senderName}>
                    {senderName.charAt(0).toUpperCase()}
                  </div>
                )}

                <div className={`chat-bubble ${isOwn ? 'own' : 'peer'}`}>
                  <div className="chat-bubble-meta">
                    <span className="chat-sender-name">{isOwn ? 'You' : senderName}</span>
                    <span className="chat-time">{formatTime(msg.createdAt)}</span>
                    {canDelete(msg) && (
                      <button
                        type="button"
                        className="chat-delete-btn"
                        onClick={() => onDeleteMessage?.(msg._id)}
                        title="Delete message"
                        aria-label="Delete message"
                      >
                        ✕
                      </button>
                    )}
                  </div>

                  {msg.content && <p className="chat-message-text">{msg.content}</p>}

                  {hasAttachment && (
                    <a
                      href={attachment.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="chat-attachment-link"
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
                        <polyline points="15 3 21 3 21 9"></polyline>
                        <line x1="10" y1="14" x2="21" y2="3"></line>
                      </svg>
                      <span>{attachment.name || attachment.url}</span>
                    </a>
                  )}
                </div>
              </div>
            );
          })
        )}

        {typingLabel && <div className="chat-typing-indicator">{typingLabel}</div>}
        <div ref={bottomRef} />
      </div>

      <MessageInput onSend={onSendMessage} onTyping={onTyping} />
    </aside>
  );
};

export default ChatPanel;
