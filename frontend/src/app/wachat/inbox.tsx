'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HEADER_FILES, HeaderFilePreview, WhatsAppFileField, type HeaderFile, type UploadedFile } from '@/components/whatsapp-file-field';
import { adminApi as api } from '@/lib/admin-client';

/**
 * Live chat on the Atlease WhatsApp number: chat list on the left, the open chat on the right.
 * Polls the list every 5 s and the open chat every 4 s. Files are loaded and uploaded on signed
 * links straight to the API, because the website's proxy cannot carry large files.
 */

type Status = 'received' | 'pending' | 'sent' | 'delivered' | 'read' | 'failed';

type Chat = {
  id: string;
  waId: string;
  phone: string;
  profileName: string | null;
  studentName: string | null;
  studentStatus: string | null;
  userName: string | null;
  organizationName: string | null;
  hostelName: string | null;
  lastMessageAt: string | null;
  lastMessageText: string | null;
  lastMessageDirection: 'in' | 'out' | null;
  lastMessageStatus: Status | null;
  unreadCount: number;
  replyWindowEndsAt: string | null;
  canReply: boolean;
};

type ChatList = {
  configured: boolean;
  webhookReady: boolean;
  filesReady: boolean;
  unreadTotal: number;
  unreadChats: number;
  chats: Chat[];
};

type Message = {
  id: string;
  direction: 'in' | 'out';
  type: string;
  text: string;
  mediaUrl: string | null;
  hasMedia: boolean;
  mimeType: string | null;
  fileName: string | null;
  fileSize: number | null;
  templateName: string | null;
  status: Status;
  error: string | null;
  sentByName: string | null;
  timestamp: string;
};

type Template = {
  name: string;
  language: string;
  category: string;
  header: string | null;
  /** The header is a file. The template's own one goes out unless another is chosen. */
  headerFile?: HeaderFile | null;
  headerFileUrl?: string | null;
  body: string;
  footer: string | null;
  bodyParams: number;
  linkButtonIndex: number | null;
  linkButtonUrl: string | null;
  buttons: string[];
  supported: boolean;
};

const CHAT_POLL_MS = 5000;
const MESSAGE_POLL_MS = 4000;
const AVATAR_COLORS = ['bg-indigo-600', 'bg-sky-600', 'bg-violet-600', 'bg-rose-500', 'bg-amber-500', 'bg-emerald-600', 'bg-teal-600', 'bg-pink-500'];
const MB = 1024 * 1024;

const errorText = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);
const chatTitle = (c: Chat) => c.studentName || c.userName || c.profileName || c.phone;

function chatSubtitle(c: Chat): string {
  const who = c.studentName ? 'Tenant' : c.userName ? 'Atlease user' : 'Not registered';
  return [who, c.hostelName, c.organizationName && c.organizationName !== c.hostelName ? c.organizationName : null].filter(Boolean).join(' · ');
}

function initials(name: string): string {
  const letters = name.replace(/[^\p{L}\s]/gu, '').trim().split(/\s+/).filter(Boolean).map((w) => w[0]);
  return (letters.slice(0, 2).join('') || '#').toUpperCase();
}

function avatarColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length]!;
}

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

function yesterdayOf(d: Date) {
  const y = new Date(d);
  y.setDate(d.getDate() - 1);
  return y;
}

function listTime(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const now = new Date();
  if (sameDay(d, now)) return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  if (sameDay(d, yesterdayOf(now))) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function dayLabel(d: Date): string {
  const now = new Date();
  if (sameDay(d, now)) return 'Today';
  if (sameDay(d, yesterdayOf(now))) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
}

const bubbleTime = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

function fileSizeText(bytes: number | null): string {
  if (!bytes) return '';
  if (bytes < MB) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / MB).toFixed(1)} MB`;
}

function windowLeft(iso: string | null): string {
  if (!iso) return '';
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return '';
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return h > 0 ? `${h}h ${m}m left` : `${m}m left`;
}

function mergeMessages(current: Message[], incoming: Message[]): Message[] {
  const byId = new Map(current.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
}

/** Same rule as the API: what WhatsApp sends a file as, and its size limit. */
function limitFor(mime: string): { kind: string; max: number } {
  if (mime === 'image/jpeg' || mime === 'image/png') return { kind: 'Photos', max: 5 * MB };
  if (mime === 'video/mp4' || mime === 'video/3gpp') return { kind: 'Videos', max: 16 * MB };
  if (/^audio\/(aac|mp4|mpeg|amr|ogg)$/.test(mime)) return { kind: 'Audio files', max: 16 * MB };
  return { kind: 'Documents', max: 100 * MB };
}

/* ---------------------------------- icons --------------------------------- */

const Svg = ({ children, size = 18, className = '' }: { children: React.ReactNode; size?: number; className?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
    {children}
  </svg>
);
const IconSearch = () => <Svg size={16}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></Svg>;
const IconPlus = () => <Svg><path d="M12 5v14M5 12h14" /></Svg>;
const IconBack = () => <Svg size={20}><path d="M19 12H5M12 19l-7-7 7-7" /></Svg>;
const IconClip = () => <Svg size={20}><path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" /></Svg>;
const IconTemplate = ({ size = 20 }: { size?: number }) => <Svg size={size}><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18M9 21V9" /></Svg>;
const IconSend = () => <Svg><path d="m22 2-7 20-4-9-9-4Z" /><path d="M22 2 11 13" /></Svg>;
const IconFile = ({ size = 18 }: { size?: number }) => <Svg size={size}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" /><path d="M14 2v6h6" /></Svg>;
const IconDownload = () => <Svg><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" /></Svg>;
const IconX = ({ size = 16 }: { size?: number }) => <Svg size={size}><path d="M18 6 6 18M6 6l12 12" /></Svg>;
const IconChat = () => <Svg size={30}><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.6 8.6 0 0 1-3.8-.9L3 21l1.9-5.2a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 17 0Z" /></Svg>;

function StatusIcon({ status, className = '' }: { status: Status | null; className?: string }) {
  if (status === 'pending') return <Svg size={13} className={`text-slate-400 ${className}`}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Svg>;
  if (status === 'sent') return <Svg size={15} className={`text-slate-400 ${className}`}><path d="M20 6 9 17l-5-5" /></Svg>;
  if (status === 'delivered' || status === 'read') {
    return (
      <Svg size={16} className={`${status === 'read' ? 'text-sky-500' : 'text-slate-400'} ${className}`}>
        <path d="M18 6 7 17l-5-5" /><path d="m22 10-7.5 7.5L13 16" />
      </Svg>
    );
  }
  if (status === 'failed') return <Svg size={15} className={`text-red-500 ${className}`}><circle cx="12" cy="12" r="9" /><path d="M12 8v4M12 16h.01" /></Svg>;
  return null;
}

/* ---------------------------------- inbox --------------------------------- */

export function WhatsAppInbox() {
  const [list, setList] = useState<ChatList | null>(null);
  const [listError, setListError] = useState('');
  const [query, setQuery] = useState('');
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [showNewChat, setShowNewChat] = useState(false);

  const loadChats = useCallback(async () => {
    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    if (onlyUnread) params.set('unread', '1');
    try {
      setList(await api.get<ChatList>(`/v1/platform/whatsapp/inbox/chats?${params.toString()}`));
      setListError('');
    } catch (err) {
      setListError(errorText(err, 'Could not load chats'));
    }
  }, [query, onlyUnread]);

  useEffect(() => {
    const first = setTimeout(loadChats, query ? 300 : 0);
    const timer = setInterval(loadChats, CHAT_POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [loadChats, query]);

  const chats = list?.chats ?? [];
  const activeChat = chats.find((c) => c.id === activeId) ?? null;

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden bg-white">
      {/* Chat list */}
      <aside className={`${activeId ? 'hidden md:flex' : 'flex'} w-full shrink-0 flex-col border-r border-slate-200 md:w-90`}>
        <div className="flex items-center justify-between px-4 pb-3 pt-4">
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold">WhatsApp chats</h1>
            {!!list?.unreadTotal && <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-bold text-white">{list.unreadTotal}</span>}
          </div>
          <button
            onClick={() => setShowNewChat(true)}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-50 text-indigo-800 hover:bg-indigo-100"
            title="New chat"
            aria-label="New chat"
          >
            <IconPlus />
          </button>
        </div>

        <div className="px-4 pb-3">
          <div className="flex items-center gap-2 rounded-xl bg-slate-100 px-3 py-2.5 text-slate-400">
            <IconSearch />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name or number"
              aria-label="Search chats"
              className="w-full bg-transparent text-sm text-slate-800 outline-none placeholder:text-slate-400"
            />
            {query && (
              <button onClick={() => setQuery('')} className="hover:text-slate-600" aria-label="Clear search"><IconX size={14} /></button>
            )}
          </div>
        </div>

        <div className="flex gap-1 border-b border-slate-200 px-4" role="tablist">
          {[
            { unread: false, label: 'All' },
            { unread: true, label: list?.unreadChats ? `Unread (${list.unreadChats})` : 'Unread' },
          ].map((t) => (
            <button
              key={String(t.unread)}
              role="tab"
              aria-selected={onlyUnread === t.unread}
              onClick={() => setOnlyUnread(t.unread)}
              className={`-mb-px border-b-2 px-3 pb-2 text-sm font-semibold ${
                onlyUnread === t.unread ? 'border-indigo-700 text-indigo-800' : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {list && !list.configured && (
          <p className="mx-4 mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">WhatsApp is not set up on the server, so nothing can be sent.</p>
        )}
        {list?.configured && !list.webhookReady && (
          <p className="mx-4 mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
            WHATSAPP_APP_SECRET or WHATSAPP_VERIFY_TOKEN is missing on the server, so incoming messages and ticks will not arrive.
          </p>
        )}
        {listError && <p role="alert" className="mx-4 mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{listError}</p>}

        <div className="flex-1 overflow-y-auto">
          {!list && !listError ? (
            <p className="py-10 text-center text-sm text-slate-400">Loading chats…</p>
          ) : chats.length === 0 ? (
            <p className="px-6 py-12 text-center text-sm text-slate-500">
              {query || onlyUnread ? 'No chats match.' : 'No chats yet. Messages sent to the Atlease WhatsApp number show up here.'}
            </p>
          ) : (
            chats.map((c) => <ChatRow key={c.id} chat={c} active={c.id === activeId} onClick={() => setActiveId(c.id)} />)
          )}
        </div>
      </aside>

      {/* Conversation */}
      <section className={`${activeId ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col`}>
        {activeId ? (
          <Conversation key={activeId} chatId={activeId} listChat={activeChat} onBack={() => setActiveId(null)} onChanged={loadChats} />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-[#EFEAE2] px-6 text-center text-slate-500">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-white text-emerald-600 shadow-sm"><IconChat /></div>
            <p className="text-base font-semibold text-slate-700">Atlease WhatsApp</p>
            <p className="max-w-xs text-sm">Pick a chat to read and reply, or start a new one with a template.</p>
          </div>
        )}
      </section>

      {showNewChat && (
        <TemplateModal
          onClose={() => setShowNewChat(false)}
          onSent={(chatId) => {
            setShowNewChat(false);
            loadChats();
            if (chatId) setActiveId(chatId);
          }}
        />
      )}
    </div>
  );
}

function Avatar({ name, seed, size = 'h-12 w-12 text-base' }: { name: string; seed: string; size?: string }) {
  return <div className={`${size} ${avatarColor(seed)} flex shrink-0 items-center justify-center rounded-full font-semibold text-white`}>{initials(name)}</div>;
}

function ChatRow({ chat, active, onClick }: { chat: Chat; active: boolean; onClick: () => void }) {
  const title = chatTitle(chat);
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-3 border-b border-slate-100 px-4 py-3 text-left ${active ? 'bg-indigo-50' : 'hover:bg-slate-50'}`}
    >
      <Avatar name={title} seed={chat.waId} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate font-semibold text-slate-900">{title}</span>
          <span className={`shrink-0 text-xs ${chat.unreadCount ? 'font-semibold text-emerald-700' : 'text-slate-400'}`}>{listTime(chat.lastMessageAt)}</span>
        </div>
        <div className="mt-0.5 flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1 text-sm text-slate-500">
            {chat.lastMessageDirection === 'out' && <StatusIcon status={chat.lastMessageStatus} className="shrink-0" />}
            <span className="truncate">{chat.lastMessageText || ' '}</span>
          </span>
          {chat.unreadCount > 0 && (
            <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 px-1.5 text-[11px] font-bold text-white">
              {chat.unreadCount}
            </span>
          )}
        </div>
        <p className="mt-0.5 truncate text-xs text-slate-400">{chatSubtitle(chat)}</p>
      </div>
    </button>
  );
}

/* ------------------------------- conversation ------------------------------ */

function Conversation({ chatId, listChat, onBack, onChanged }: { chatId: string; listChat: Chat | null; onBack: () => void; onChanged: () => void }) {
  const [chat, setChat] = useState<Chat | null>(listChat);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [showTemplate, setShowTemplate] = useState(false);
  const [notice, setNotice] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

  const loadLatest = useCallback(
    async (first: boolean) => {
      try {
        const data = await api.get<{ chat: Chat; messages: Message[]; hasMore: boolean }>(`/v1/platform/whatsapp/inbox/chats/${chatId}/messages`);
        setChat(data.chat);
        setMessages((cur) => (first ? data.messages : mergeMessages(cur, data.messages)));
        if (first) setHasMore(data.hasMore);
      } catch (err) {
        if (first) setNotice(errorText(err, 'Could not open the chat'));
      } finally {
        if (first) setLoading(false);
      }
    },
    [chatId],
  );

  useEffect(() => {
    const first = setTimeout(() => loadLatest(true).then(onChanged), 0);
    const timer = setInterval(() => loadLatest(false), MESSAGE_POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadLatest]);

  // Stay on the newest message unless the admin has scrolled up.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  async function loadOlder() {
    const oldest = messages[0];
    if (!oldest) return;
    setLoadingOlder(true);
    const el = scrollRef.current;
    const prevHeight = el?.scrollHeight ?? 0;
    try {
      const data = await api.get<{ messages: Message[]; hasMore: boolean }>(
        `/v1/platform/whatsapp/inbox/chats/${chatId}/messages?before=${encodeURIComponent(oldest.timestamp)}`,
      );
      stickToBottom.current = false;
      setMessages((cur) => mergeMessages(cur, data.messages));
      setHasMore(data.hasMore);
      requestAnimationFrame(() => {
        if (el) el.scrollTop = el.scrollHeight - prevHeight;
      });
    } catch (err) {
      setNotice(errorText(err, 'Could not load older messages'));
    } finally {
      setLoadingOlder(false);
    }
  }

  function addOrReplace(m: Message) {
    stickToBottom.current = true;
    setMessages((cur) => mergeMessages(cur, [m]));
    if (m.status === 'failed') setNotice(m.error ? `Not sent: ${m.error}` : 'Not sent');
    onChanged();
  }

  const title = chat ? chatTitle(chat) : '';
  const left = windowLeft(chat?.replyWindowEndsAt ?? null);

  const rows = useMemo(() => {
    const out: ({ kind: 'day'; label: string; key: string } | { kind: 'msg'; m: Message })[] = [];
    let last: Date | null = null;
    for (const m of messages) {
      const d = new Date(m.timestamp);
      if (!last || !sameDay(last, d)) out.push({ kind: 'day', label: dayLabel(d), key: `d-${m.id}` });
      out.push({ kind: 'msg', m });
      last = d;
    }
    return out;
  }, [messages]);

  return (
    <>
      <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-2.5">
        <button onClick={onBack} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 md:hidden" aria-label="Back to chats"><IconBack /></button>
        {chat && <Avatar name={title} seed={chat.waId} size="h-10 w-10 text-sm" />}
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-slate-900">{title}</p>
          <p className="truncate text-xs text-slate-500">{chat ? [chat.phone, chatSubtitle(chat), chat.profileName && chat.profileName !== title ? `WhatsApp: ${chat.profileName}` : null].filter(Boolean).join(' · ') : ''}</p>
        </div>
        {chat && (
          <span className={`hidden shrink-0 rounded-full px-3 py-1 text-xs font-medium sm:inline-flex ${chat.canReply ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
            {chat.canReply ? `Reply window: ${left}` : 'Reply window closed'}
          </span>
        )}
      </header>

      {notice && (
        <div role="alert" className="flex items-start gap-2 bg-red-50 px-4 py-2 text-sm text-red-700">
          <span className="flex-1">{notice}</span>
          <button onClick={() => setNotice('')} aria-label="Dismiss"><IconX size={14} /></button>
        </div>
      )}

      <div
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="flex-1 overflow-y-auto bg-[#EFEAE2] px-3 py-4 sm:px-10"
      >
        {loading ? (
          <p className="py-10 text-center text-sm text-slate-500">Loading…</p>
        ) : (
          <>
            {hasMore && (
              <div className="mb-3 flex justify-center">
                <button onClick={loadOlder} disabled={loadingOlder} className="rounded-full bg-white px-4 py-1.5 text-xs font-medium text-slate-600 shadow-sm hover:bg-slate-50 disabled:opacity-60">
                  {loadingOlder ? 'Loading…' : 'Load older messages'}
                </button>
              </div>
            )}
            {rows.length === 0 && <p className="py-10 text-center text-sm text-slate-500">No messages yet.</p>}
            {rows.map((r) =>
              r.kind === 'day' ? (
                <div key={r.key} className="my-3 flex justify-center">
                  <span className="rounded-lg bg-white/90 px-3 py-1 text-xs font-medium text-slate-500 shadow-sm">{r.label}</span>
                </div>
              ) : (
                <Bubble key={r.m.id} m={r.m} onMediaSaved={addOrReplace} onError={setNotice} />
              ),
            )}
          </>
        )}
      </div>

      {chat && <Composer chat={chat} onSent={addOrReplace} onError={setNotice} onTemplate={() => setShowTemplate(true)} />}

      {showTemplate && chat && (
        <TemplateModal
          chat={chat}
          onClose={() => setShowTemplate(false)}
          onSent={(_, m) => {
            setShowTemplate(false);
            if (m) addOrReplace(m);
          }}
        />
      )}
    </>
  );
}

function Bubble({ m, onMediaSaved, onError }: { m: Message; onMediaSaved: (m: Message) => void; onError: (text: string) => void }) {
  const out = m.direction === 'out';
  return (
    <div className={`mb-1.5 flex ${out ? 'justify-end' : 'justify-start'}`}>
      <div className="max-w-[85%] sm:max-w-[65%]">
        {out && m.sentByName && <p className="mb-0.5 text-right text-[11px] text-slate-500">{m.sentByName}</p>}
        <div className={`rounded-xl px-2.5 py-1.5 shadow-sm ${out ? 'rounded-tr-sm bg-[#D9FDD3]' : 'rounded-tl-sm bg-white'}`}>
          {m.type === 'template' && (
            <p className="mb-1 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-indigo-700">
              <IconTemplate size={12} /> Template{m.templateName ? ` · ${m.templateName}` : ''}
            </p>
          )}
          {m.hasMedia && <MediaView m={m} onSaved={onMediaSaved} onError={onError} />}
          {m.text && <p className="whitespace-pre-wrap wrap-break-word px-0.5 text-[15px] leading-snug text-slate-900">{m.text}</p>}
          {!m.text && !m.hasMedia && <p className="px-0.5 text-sm italic text-slate-500">[{m.type}]</p>}
          <div className="mt-0.5 flex items-center justify-end gap-1 text-[11px] text-slate-500">
            <span>{bubbleTime(m.timestamp)}</span>
            {out && <StatusIcon status={m.status} />}
          </div>
        </div>
        {out && m.status === 'failed' && <p className="mt-0.5 text-right text-[11px] text-red-600">Not sent{m.error ? `: ${m.error}` : ''}</p>}
      </div>
    </div>
  );
}

function MediaView({ m, onSaved, onError }: { m: Message; onSaved: (m: Message) => void; onError: (text: string) => void }) {
  const [retrying, setRetrying] = useState(false);

  if (!m.mediaUrl) {
    return (
      <div className="mb-1 flex items-center gap-3 rounded-lg bg-black/5 px-3 py-2.5 text-sm text-slate-600">
        <IconFile />
        <span className="flex-1">{m.fileName || 'File'} not saved yet</span>
        {m.direction === 'in' && (
          <button
            disabled={retrying}
            onClick={async () => {
              setRetrying(true);
              try {
                const data = await api.post<{ message: Message }>(`/v1/platform/whatsapp/inbox/messages/${m.id}/fetch-media`);
                onSaved(data.message);
              } catch (err) {
                onError(errorText(err, 'Could not get the file'));
              } finally {
                setRetrying(false);
              }
            }}
            className="text-xs font-semibold text-indigo-700 disabled:opacity-60"
          >
            {retrying ? 'Trying…' : 'Retry'}
          </button>
        )}
      </div>
    );
  }

  if (m.type === 'image' || m.type === 'sticker') {
    return (
      <a href={m.mediaUrl} target="_blank" rel="noreferrer" className="mb-1 block">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={m.mediaUrl} alt={m.fileName || 'Photo'} className={m.type === 'sticker' ? 'h-32 w-32 object-contain' : 'max-h-80 w-full rounded-lg object-cover'} />
      </a>
    );
  }
  if (m.type === 'video') return <video src={m.mediaUrl} controls preload="metadata" className="mb-1 max-h-80 w-full rounded-lg bg-black" />;
  if (m.type === 'audio') return <audio src={m.mediaUrl} controls preload="metadata" className="mb-1 w-64 max-w-full" />;
  return (
    <a href={m.mediaUrl} target="_blank" rel="noreferrer" className="mb-1 flex items-center gap-3 rounded-lg bg-black/5 px-3 py-2.5 hover:bg-black/10">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-red-500 text-white"><IconFile size={20} /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-slate-900">{m.fileName || 'Document'}</span>
        <span className="block text-xs text-slate-500">{[m.mimeType?.split('/')[1]?.toUpperCase(), fileSizeText(m.fileSize)].filter(Boolean).join(' · ')}</span>
      </span>
      <span className="text-slate-500"><IconDownload /></span>
    </a>
  );
}

/* --------------------------------- composer -------------------------------- */

const ACCEPT = 'image/jpeg,image/png,video/mp4,video/3gpp,audio/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip';

function Composer({ chat, onSent, onError, onTemplate }: { chat: Chat; onSent: (m: Message) => void; onError: (text: string) => void; onTemplate: () => void }) {
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const preview = useMemo(() => (file && file.type.startsWith('image/') ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [text]);

  function pickFile(f: File) {
    const { kind, max } = limitFor(f.type || 'application/octet-stream');
    if (f.size > max) {
      onError(`WhatsApp allows ${kind.toLowerCase()} up to ${max / MB} MB. This file is ${fileSizeText(f.size)}.`);
      return;
    }
    setFile(f);
  }

  async function sendFile(f: File, caption: string): Promise<Message> {
    const { url } = await api.post<{ url: string }>(`/v1/platform/whatsapp/inbox/chats/${chat.id}/upload-link`);
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': f.type || 'application/octet-stream',
          'X-File-Name': encodeURIComponent(f.name),
          ...(caption && { 'X-Caption': encodeURIComponent(caption) }),
        },
        body: f,
      });
    } catch {
      throw new Error('Could not reach the Atlease server to upload the file.');
    }
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new Error(json?.error?.message ?? `Upload failed (${res.status})`);
    return json.data.message as Message;
  }

  async function send() {
    const body = text.trim();
    if (sending || (!body && !file)) return;
    setSending(true);
    try {
      if (file) {
        onSent(await sendFile(file, body));
        setFile(null);
      } else {
        onSent((await api.post<{ message: Message }>(`/v1/platform/whatsapp/inbox/chats/${chat.id}/messages`, { text: body })).message);
      }
      setText('');
    } catch (err) {
      onError(errorText(err, 'Could not send'));
    } finally {
      setSending(false);
      boxRef.current?.focus();
    }
  }

  if (!chat.canReply) {
    return (
      <div className="flex flex-col items-center gap-2 border-t border-slate-200 bg-white px-4 py-3 text-center sm:flex-row sm:text-left">
        <p className="flex-1 text-sm text-slate-600">
          {chat.replyWindowEndsAt ? 'More than 24 hours since this person last wrote' : 'This person has not written yet'}, so WhatsApp allows only an approved template now.
        </p>
        <button onClick={onTemplate} className="flex items-center gap-2 rounded-xl bg-[#1F2266] px-4 py-2 text-sm font-semibold text-white hover:bg-[#2b2f85]">
          <IconTemplate size={16} /> Send template
        </button>
      </div>
    );
  }

  return (
    <div className="border-t border-slate-200 bg-white px-3 py-2.5">
      {file && (
        <div className="mb-2 flex items-center gap-3 rounded-xl bg-slate-50 px-3 py-2">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="" className="h-12 w-12 rounded-lg object-cover" />
          ) : (
            <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700"><IconFile size={20} /></span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-slate-800">{file.name}</p>
            <p className="text-xs text-slate-500">{fileSizeText(file.size)} · the text box becomes the caption</p>
          </div>
          <button onClick={() => setFile(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-600" aria-label="Remove file"><IconX /></button>
        </div>
      )}
      <div className="flex items-end gap-1.5">
        <button onClick={() => fileRef.current?.click()} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100" title="Attach photo, video, audio or document" aria-label="Attach file">
          <IconClip />
        </button>
        <input
          ref={fileRef}
          type="file"
          accept={ACCEPT}
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) pickFile(f);
            e.target.value = '';
          }}
        />
        <button onClick={onTemplate} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100" title="Send template" aria-label="Send template">
          <IconTemplate />
        </button>
        <textarea
          ref={boxRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          rows={1}
          maxLength={file ? 1024 : 4096}
          placeholder={file ? 'Add a caption…' : 'Type a message'}
          aria-label="Message"
          className="max-h-35 min-h-10 flex-1 resize-none rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2 text-[15px] text-slate-900 outline-none focus:border-indigo-600 focus:bg-white"
        />
        <button
          onClick={send}
          disabled={sending || (!text.trim() && !file)}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white hover:bg-emerald-700 disabled:bg-slate-300"
          title="Send"
          aria-label="Send"
        >
          {sending ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" /> : <IconSend />}
        </button>
      </div>
    </div>
  );
}

/* -------------------------------- templates -------------------------------- */

const input = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-600';

/** With `chat`: send a template in that chat. Without: start a new chat with a number. */
function TemplateModal({ chat, onClose, onSent }: { chat?: Chat; onClose: () => void; onSent: (chatId: string | null, message?: Message) => void }) {
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [selected, setSelected] = useState<Template | null>(null);
  const [params, setParams] = useState<string[]>([]);
  const [linkParam, setLinkParam] = useState('');
  const [media, setMedia] = useState<UploadedFile | null>(null);
  const [phone, setPhone] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .get<Template[]>('/v1/platform/whatsapp/inbox/templates')
      .then(setTemplates)
      .catch((err) => setLoadError(errorText(err, 'Could not load templates')));
  }, []);

  function pick(t: Template) {
    setSelected(t);
    setError('');
    setLinkParam('');
    setMedia(null);
    const name = chat ? chat.studentName || chat.userName || chat.profileName || '' : '';
    setParams(Array.from({ length: t.bodyParams }, (_, i) => (i === 0 ? name.split(' ')[0] ?? '' : '')));
  }

  const preview = selected
    ? [selected.header, selected.body.replace(/\{\{\s*(\d+)\s*\}\}/g, (all, n) => params[Number(n) - 1] || all), selected.footer].filter(Boolean).join('\n\n')
    : '';

  async function send() {
    if (!selected) return;
    setSending(true);
    setError('');
    try {
      const body = { name: selected.name, language: selected.language, params, ...(selected.linkButtonIndex !== null && { linkParam }), ...(media && { media: { id: media.id, fileName: media.fileName } }) };
      const data = chat
        ? await api.post<{ message: Message; chatId: string }>(`/v1/platform/whatsapp/inbox/chats/${chat.id}/template`, body)
        : await api.post<{ message: Message; chatId: string }>('/v1/platform/whatsapp/inbox/chats', { ...body, phone });
      if (data.message.status === 'failed') {
        setError(data.message.error ? `Not sent: ${data.message.error}` : 'Not sent');
        if (!chat) onSent(data.chatId, data.message);
        return;
      }
      onSent(data.chatId ?? null, data.message);
    } catch (err) {
      setError(errorText(err, 'Could not send the template'));
    } finally {
      setSending(false);
    }
  }

  const ready =
    selected &&
    (!selected.headerFile || media || selected.headerFileUrl) &&
    params.every((p) => p.trim()) &&
    (selected.linkButtonIndex === null || linkParam.trim()) &&
    (chat || phone.replace(/\D/g, '').length >= 10);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={chat ? 'Send template' : 'New chat'} className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <p className="text-lg font-bold">{chat ? 'Send template' : 'New chat'}</p>
            <p className="text-xs text-slate-500">{chat ? chatTitle(chat) : 'WhatsApp lets a business start a chat only with an approved template.'}</p>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100" aria-label="Close"><IconX size={18} /></button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {!chat && (
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">Mobile number</span>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit number, or +country code" inputMode="tel" className={input} />
            </label>
          )}

          <div>
            <span className="mb-1 block text-xs font-semibold text-slate-600">Template</span>
            {loadError ? (
              <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{loadError}</p>
            ) : !templates ? (
              <p className="py-6 text-center text-sm text-slate-400">Loading templates…</p>
            ) : templates.length === 0 ? (
              <p className="rounded-lg bg-slate-50 px-3 py-3 text-sm text-slate-600">No approved templates yet. Make one on the templates page; once Meta approves it, it shows here.</p>
            ) : (
              <div className="space-y-2">
                {templates.map((t) => (
                  <button
                    key={`${t.name}-${t.language}`}
                    disabled={!t.supported}
                    onClick={() => pick(t)}
                    className={`w-full rounded-xl border px-3 py-2.5 text-left disabled:cursor-not-allowed disabled:opacity-50 ${
                      selected?.name === t.name && selected.language === t.language ? 'border-indigo-600 bg-indigo-50' : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-mono text-sm font-semibold text-slate-800">{t.name}</span>
                      <span className="text-[11px] uppercase text-slate-400">{t.category.toLowerCase()} · {t.language}</span>
                    </span>
                    <span className="mt-1 line-clamp-2 block text-xs text-slate-500">{t.body}</span>
                    {!t.supported && <span className="mt-1 block text-[11px] text-amber-700">This kind of template can only be sent from WhatsApp Manager.</span>}
                  </button>
                ))}
              </div>
            )}
          </div>

          {selected?.headerFile && (
            <div>
              <span className="mb-1 block text-xs font-semibold text-slate-600">{HEADER_FILES[selected.headerFile].name} on top</span>
              <WhatsAppFileField key={`${selected.name}-${selected.language}`} format={selected.headerFile} use="send" saved={Boolean(selected.headerFileUrl)} fileName={media?.fileName ?? ''} onUploaded={setMedia} />
            </div>
          )}

          {selected && selected.bodyParams > 0 && (
            <div className="space-y-2">
              <span className="block text-xs font-semibold text-slate-600">Values</span>
              {params.map((p, i) => (
                <input key={i} value={p} placeholder={`{{${i + 1}}}`} aria-label={`Value for {{${i + 1}}}`} className={input}
                  onChange={(e) => setParams((cur) => cur.map((v, j) => (j === i ? e.target.value : v)))} />
              ))}
            </div>
          )}

          {selected && selected.linkButtonIndex !== null && (
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">End of the button link</span>
              <input value={linkParam} onChange={(e) => setLinkParam(e.target.value)} className={input} placeholder="e.g. abc123" />
              {selected.linkButtonUrl && <span className="mt-1 block break-all text-xs text-slate-500">{selected.linkButtonUrl.replace(/\{\{\s*\d+\s*\}\}/, linkParam || '{{1}}')}</span>}
            </label>
          )}

          {selected && (
            <div>
              <span className="mb-1 block text-xs font-semibold text-slate-600">Preview</span>
              <div className="rounded-xl bg-[#EFEAE2] p-3">
                <div className="ml-auto max-w-[90%] rounded-xl rounded-tr-sm bg-[#D9FDD3] px-3 py-2 text-sm text-slate-900 shadow-sm">
                  {selected.headerFile && <HeaderFilePreview format={selected.headerFile} url={media?.localUrl ?? selected.headerFileUrl ?? ''} fileName={media?.fileName ?? ''} />}
                  <p className="whitespace-pre-wrap">{preview}</p>
                  {selected.buttons.length > 0 && (
                    <div className="mt-2 divide-y divide-black/5 border-t border-black/5">
                      {selected.buttons.map((b, i) => <p key={i} className="py-1.5 text-center font-medium text-sky-600">{b}</p>)}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3">
          <button onClick={onClose} className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">Cancel</button>
          <button onClick={send} disabled={!ready || sending} className="rounded-lg bg-[#1F2266] px-4 py-2 text-sm font-semibold text-white hover:bg-[#2b2f85] disabled:bg-slate-300">
            {sending ? 'Sending…' : 'Send'}
          </button>
        </div>
      </div>
    </div>
  );
}
