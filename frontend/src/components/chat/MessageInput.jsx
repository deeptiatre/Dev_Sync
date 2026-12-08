import { useState, useRef, useEffect } from 'react';
import { toast } from 'react-hot-toast';

const MAX_MESSAGE_LENGTH = 2000;
const DEV_EMOJIS = ['👍', '✅', '🚀', '🐛', '🔥', '💡', '👀', '🎉'];

const MessageInput = ({ onSend, onTyping, disabled = false }) => {
  const [text, setText] = useState('');
  const [showEmojis, setShowEmojis] = useState(false);
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkName, setLinkName] = useState('');
  const [sending, setSending] = useState(false);

  const typingTimeoutRef = useRef(null);
  const isTypingRef = useRef(false);
  const onTypingRef = useRef(onTyping);
  useEffect(() => {
    onTypingRef.current = onTyping;
  }, [onTyping]);

  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
      if (isTypingRef.current) {
        isTypingRef.current = false;
        onTypingRef.current?.(false);
      }
    };
  }, []);

  const stopTyping = () => {
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
    if (isTypingRef.current) {
      isTypingRef.current = false;
      onTyping?.(false);
    }
  };

  const handleTextChange = (e) => {
    const val = e.target.value;
    if (val.length > MAX_MESSAGE_LENGTH) return;
    setText(val);

    if (val.trim()) {
      if (!isTypingRef.current) {
        isTypingRef.current = true;
        onTyping?.(true);
      }
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
      typingTimeoutRef.current = setTimeout(() => {
        isTypingRef.current = false;
        onTyping?.(false);
      }, 2000);
    } else {
      stopTyping();
    }
  };

  const handleSend = async (e) => {
    e?.preventDefault();
    if (sending || disabled) return;

    const trimmed = text.trim();
    const trimmedUrl = linkUrl.trim();
    let fileAttachment = null;

    if (trimmedUrl) {
      if (!/^https?:\/\/.+/i.test(trimmedUrl)) {
        toast.error('Attachment link must start with http:// or https://');
        return;
      }
      fileAttachment = {
        url: trimmedUrl,
        name: linkName.trim() || 'Shared Link',
        type: 'link'
      };
    }

    if (!trimmed && !fileAttachment) return;

    setSending(true);
    stopTyping();
    const ok = await onSend(trimmed, fileAttachment);
    setSending(false);

    if (ok) {
      setText('');
      setLinkUrl('');
      setLinkName('');
      setShowLinkInput(false);
      setShowEmojis(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <form className="chat-composer" onSubmit={handleSend}>
      {showEmojis && (
        <div className="chat-emoji-bar">
          {DEV_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              className="chat-emoji-btn"
              onClick={() => setText((prev) => (prev + emoji).slice(0, MAX_MESSAGE_LENGTH))}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      {showLinkInput && (
        <div className="chat-link-box">
          <input
            type="url"
            className="chat-link-input"
            placeholder="https://... (file or resource link)"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
          />
          <input
            type="text"
            className="chat-link-input"
            placeholder="Label (optional)"
            value={linkName}
            onChange={(e) => setLinkName(e.target.value)}
            maxLength={120}
          />
        </div>
      )}

      <div className="chat-input-row">
        <button
          type="button"
          className={`chat-tool-btn ${showEmojis ? 'active' : ''}`}
          onClick={() => setShowEmojis((prev) => !prev)}
          title="Insert emoji"
        >
          😊
        </button>

        <button
          type="button"
          className={`chat-tool-btn ${showLinkInput ? 'active' : ''}`}
          onClick={() => setShowLinkInput((prev) => !prev)}
          title="Attach link"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"></path>
          </svg>
        </button>

        <textarea
          className="chat-textarea"
          rows={1}
          placeholder="Message team... (Enter to send)"
          value={text}
          onChange={handleTextChange}
          onKeyDown={handleKeyDown}
          disabled={disabled || sending}
        />

        <button
          type="submit"
          className="chat-send-btn"
          disabled={disabled || sending || (!text.trim() && !linkUrl.trim())}
          title="Send message"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="22" y1="2" x2="11" y2="13"></line>
            <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
          </svg>
        </button>
      </div>

      {text.length > 1600 && (
        <div className="chat-char-count">
          {text.length}/{MAX_MESSAGE_LENGTH}
        </div>
      )}
    </form>
  );
};

export default MessageInput;
