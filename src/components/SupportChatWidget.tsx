import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Headphones,
  Loader2,
  RotateCcw,
  Send,
  X,
} from 'lucide-react';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  at: string;
}

interface SupportChatWidgetProps {
  activeTierLabel: string | null;
  onEscalateToAdmin?: (subject: string, transcript: string) => Promise<void>;
  isSignedIn?: boolean;
  onSignIn?: () => void;
}

const STORAGE_KEY = 'alpha_odds_support_chat_v1';
const STARTER_QUESTIONS = [
  'How do plans & payments work?',
  'Fast vs Deep Scout — what’s the difference?',
  'Can Instant Virtuals be predicted?',
  'How do I earn free AI credits?',
];

const WELCOME_MESSAGE: ChatMessage = {
  id: 'welcome',
  role: 'assistant',
  content:
    'Hi! I’m Alpha Odds Support. If anything about live scores, credits, plans, MoMo payments, AI predictions, or Instant Virtuals feels unclear, ask me here and I’ll explain it plainly.',
  at: new Date().toISOString(),
};

function makeId(): string {
  return `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function SupportChatWidget({
  activeTierLabel,
  onEscalateToAdmin,
  isSignedIn = false,
  onSignIn,
}: SupportChatWidgetProps) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME_MESSAGE]);
  const [suggestions, setSuggestions] = useState<string[]>(STARTER_QUESTIONS);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [escalating, setEscalating] = useState(false);
  const [escalated, setEscalated] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as ChatMessage[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setMessages(parsed.slice(-20));
        }
      }
    } catch {
      // ignore corrupted storage
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-20)));
    } catch {
      // ignore quota errors
    }
  }, [messages]);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => {
        scrollRef.current?.scrollTo({
          top: scrollRef.current.scrollHeight,
          behavior: 'smooth',
        });
        inputRef.current?.focus();
      }, 60);
    }
  }, [open, messages.length]);

  const sendMessage = async (rawText: string) => {
    const clean = rawText.trim().slice(0, 600);
    if (!clean || sending) return;

    const userMsg: ChatMessage = {
      id: makeId(),
      role: 'user',
      content: clean,
      at: new Date().toISOString(),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setDraft('');
    setError('');
    setSending(true);

    try {
      const resp = await fetch('/api/support/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activeTier: activeTierLabel || '',
          messages: nextHistory
            .filter((m) => m.id !== 'welcome')
            .slice(-10)
            .map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const data = (await resp.json()) as {
        reply?: string;
        suggestions?: string[];
        error?: string;
      };
      if (!resp.ok) {
        setError(data.error || 'Could not reach support right now. Please try again.');
        return;
      }
      setMessages((prev) => [
        ...prev,
        {
          id: makeId(),
          role: 'assistant',
          content: data.reply || 'I’m here to help — could you rephrase your question slightly?',
          at: new Date().toISOString(),
        },
      ]);
      if (Array.isArray(data.suggestions) && data.suggestions.length > 0) {
        setSuggestions(data.suggestions.slice(0, 3));
      }
    } catch {
      setError('Connection issue. Please check your internet and try again.');
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(draft);
    }
  };

  const handleCopyTranscript = async () => {
    const text = messages
      .filter((m) => m.id !== 'welcome')
      .map((m) => `${m.role === 'user' ? 'Me' : 'Alpha Odds Support'}: ${m.content}`)
      .join('\n\n');
    if (!text) return;
    try {
      await navigator.clipboard.writeText(`Alpha Odds Support Summary\n\n${text}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard blocked
    }
  };

  const handleReset = () => {
    setMessages([WELCOME_MESSAGE]);
    setSuggestions(STARTER_QUESTIONS);
    setError('');
    setEscalated(false);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const handleEscalate = async () => {
    if (!onEscalateToAdmin) return;
    if (!isSignedIn) {
      onSignIn?.();
      return;
    }
    const userMsgs = messages.filter((m) => m.role === 'user');
    if (userMsgs.length === 0 && !draft.trim()) {
      setError('Describe your question first, then tap Send to Admin.');
      return;
    }
    const subject = (userMsgs[0]?.content || draft.trim()).slice(0, 80);
    const transcript = messages
      .filter((m) => m.id !== 'welcome')
      .slice(-10)
      .map((m) => `${m.role === 'user' ? 'User' : 'AI Support'}: ${m.content}`)
      .join('\n\n')
      .slice(0, 1950);
    setEscalating(true);
    setError('');
    try {
      await onEscalateToAdmin(subject, transcript || draft.trim());
      setEscalated(true);
      setMessages((prev) => [
        ...prev,
        {
          id: makeId(),
          role: 'assistant',
          content:
            'Sent to our Admin Desk. When the admin replies, you will receive an alert right in your bell icon at the top of the page.',
          at: new Date().toISOString(),
        },
      ]);
    } catch {
      setError('Could not escalate right now. Please try again in a moment.');
    } finally {
      setEscalating(false);
    }
  };

  return (
    <>
      {/* Floating Support Trigger */}
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open Alpha Odds Support chat"
          className="fixed bottom-20 md:bottom-5 right-4 md:right-5 z-50 inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] bg-[#001E28] hover:bg-[#0A2E3B] dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white border border-white/15 rounded-sm shadow-lg transition-colors cursor-pointer"
        >
          <Headphones className="w-4 h-4 shrink-0" />
          <span className="text-xs font-bold tracking-wide">Support</span>
        </button>
      )}

      {/* Support Chat Panel */}
      {open && (
        <div
          role="dialog"
          aria-label="Alpha Odds AI Support Chat"
          className="fixed bottom-20 md:bottom-5 right-3 md:right-5 z-50 w-[calc(100vw-1.5rem)] max-w-[370px] h-[500px] max-h-[72vh] flex flex-col bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md shadow-2xl overflow-hidden"
        >
          {/* Header */}
          <div className="px-3.5 py-2.5 bg-[#001E28] text-white border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-sm bg-emerald-600 flex items-center justify-center shrink-0">
                <Headphones className="w-3.5 h-3.5 text-white" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold leading-tight truncate">Alpha Odds Support</p>
                <p className="text-[10px] text-slate-300 leading-tight truncate">
                  Instant answers about the app
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {messages.length > 1 && (
                <button
                  type="button"
                  onClick={() => void handleCopyTranscript()}
                  title="Copy conversation"
                  aria-label="Copy conversation"
                  className="w-7 h-7 inline-flex items-center justify-center rounded-sm text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              )}
              {messages.length > 1 && (
                <button
                  type="button"
                  onClick={handleReset}
                  title="Start new chat"
                  aria-label="Start new chat"
                  className="w-7 h-7 inline-flex items-center justify-center rounded-sm text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close support chat"
                className="w-7 h-7 inline-flex items-center justify-center rounded-sm text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div
            ref={scrollRef}
            className="flex-1 overflow-y-auto px-3 py-3 space-y-2.5 bg-slate-50 dark:bg-slate-950/70"
          >
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] px-3 py-2 rounded-sm text-xs leading-relaxed whitespace-pre-wrap ${
                    msg.role === 'user'
                      ? 'bg-[#0F7A4A] text-white'
                      : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-800'
                  }`}
                >
                  {msg.content}
                </div>
              </div>
            ))}

            {sending && (
              <div className="flex justify-start">
                <div className="inline-flex items-center gap-1.5 px-3 py-2 rounded-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0F7A4A] dark:text-emerald-400" />
                  <span>Replying...</span>
                </div>
              </div>
            )}

            {error && (
              <p role="alert" className="text-[11px] font-medium text-red-700 dark:text-red-400 px-1">
                {error}
              </p>
            )}
          </div>

          {/* Quick suggestions & escalate to admin */}
          {!sending && (
            <div className="px-3 py-2 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 space-y-2 shrink-0">
              {suggestions.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {suggestions.slice(0, 3).map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void sendMessage(q)}
                      className="px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-sm transition-colors cursor-pointer text-left"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              )}
              {onEscalateToAdmin && messages.length > 1 && (
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-[10px] text-slate-500 dark:text-slate-400">
                    {escalated ? 'Ticket sent to Admin Desk' : 'Still need help with a payment or account?'}
                  </span>
                  <button
                    type="button"
                    disabled={escalating || escalated}
                    onClick={() => void handleEscalate()}
                    className="px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-[#0F7A4A] dark:text-emerald-400 bg-[#ECFDF5] dark:bg-emerald-950/60 border border-[#0F7A4A]/25 dark:border-emerald-700/50 rounded-sm hover:bg-[#D1FAE5] dark:hover:bg-emerald-900/60 disabled:opacity-55 cursor-pointer shrink-0"
                  >
                    {escalated ? 'Sent' : escalating ? 'Sending...' : isSignedIn ? 'Send to Admin' : 'Sign in to Escalate'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage(draft);
            }}
            className="p-2.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-end gap-2 shrink-0"
          >
            <textarea
              ref={inputRef}
              rows={1}
              maxLength={600}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask anything about Alpha Odds..."
              aria-label="Ask Alpha Odds support a question"
              className="flex-1 resize-none max-h-24 px-2.5 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#0F7A4A]"
            />
            <button
              type="submit"
              disabled={sending || !draft.trim()}
              aria-label="Send message"
              className="w-9 h-9 inline-flex items-center justify-center rounded-sm bg-[#0F7A4A] hover:bg-[#0B613A] disabled:opacity-45 text-white transition-colors shrink-0 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
