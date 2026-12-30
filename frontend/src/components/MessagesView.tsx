"use client";

// The whole chat experience in one split view: direct messages and group
// chats down the side, the open conversation on the right. The open thread
// lives in the URL (/messages/{userId}, /messages/g/{groupId}) so a refresh
// or a link from a profile lands on the right conversation.
//
// Sends are optimistic: a pending bubble shows at once with a temp_id and is
// swapped for the real message by whichever arrives first, the server's echo
// or its message_ack (see backend/handlers/chat.go for why both exist).

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/apiClient";
import { wsClient } from "@/lib/wsClient";
import { openMessageThread } from "@/lib/unreadMessages";
import { useOnline } from "@/lib/presence";
import { useAuth } from "@/context/AuthContext";
import { Avatar } from "@/components/Avatar";
import { EmojiPicker } from "@/components/EmojiPicker";
import { displayName } from "@/lib/userDisplay";
import type {
  ChatContact,
  ChatMessage,
  MessageAck,
  MessagesDelivered,
  MessagesSeen,
  TypingEvent,
} from "@/types/chat";
import type { Group, Page, UserSummary } from "@/types/social";

export type ChatTarget = { type: "user" | "group"; id: number };

type Pending = ChatMessage & { tempID: string; pending: true; failed?: boolean };
type ThreadMessage = ChatMessage | Pending;
const isPending = (m: ThreadMessage): m is Pending => "pending" in m;

const PAGE = 30;
const TYPING_SEND_EVERY_MS = 2000;
const TYPING_SHOW_FOR_MS = 3500;

// ---- time helpers (viewer's own timezone) --------------------------------

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

function ago(iso: string): string {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 45) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

const dayKey = (iso: string) => new Date(iso).toDateString();

function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short", year: "numeric" });
}

export default function MessagesView({ initial }: { initial: ChatTarget | null }) {
  const router = useRouter();
  const { user } = useAuth();
  const online = useOnline();

  const [contacts, setContacts] = useState<ChatContact[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [active, setActive] = useState<ChatTarget | null>(initial);
  const [peer, setPeer] = useState<UserSummary | null>(null); // header for a user thread
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [nextBefore, setNextBefore] = useState<number | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [blocked, setBlocked] = useState(false); // not allowed to message this user
  // The "new messages" line: which message it sits above, and how many were
  // waiting when the conversation was opened.
  const [unread, setUnread] = useState<{ fromID: number; count: number } | null>(null);
  const [typers, setTypers] = useState<Record<number, string>>({});
  const [filter, setFilter] = useState("");
  const [finding, setFinding] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const activeKey = active ? `${active.type}:${active.id}` : "";
  // The conversation whose history has arrived. Until it matches activeKey
  // the thread is loading, not empty, so the "say hello" line waits for it.
  const [loadedKey, setLoadedKey] = useState("");
  const viewKeyRef = useRef("");

  // Tells the notification bell which private thread is on screen: its
  // messages are read as they arrive, and opening it clears its bell entry.
  const openUserID = active?.type === "user" ? active.id : null;
  useEffect(() => {
    openMessageThread(openUserID);
    return () => openMessageThread(null);
  }, [openUserID]);

  // Browser Back/Forward changes the URL (and so `initial`) without a remount.
  const initialKey = initial ? `${initial.type}:${initial.id}` : "";
  useEffect(() => {
    setActive((prev) => ((prev ? `${prev.type}:${prev.id}` : "") === initialKey ? prev : initial));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialKey]);

  const activeRef = useRef(active);
  activeRef.current = active;
  // Read at the start of a load, before opening the conversation clears it.
  const contactsRef = useRef(contacts);
  contactsRef.current = contacts;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const atBottomRef = useRef(true);
  const unreadRef = useRef<HTMLParagraphElement | null>(null);
  const typerTimers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});

  const scrollToBottom = () =>
    requestAnimationFrame(() => {
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });

  // Sidebar: people you can message, and groups you belong to.
  const loadSidebar = useCallback(() => {
    api.get<ChatContact[]>("/api/chat/contacts").then(setContacts).catch(() => {});
    api
      .get<Page<Group>>("/api/groups")
      .then((p) => setGroups(p.items.filter((g) => g.viewer_state === "member" || g.viewer_state === "creator")))
      .catch(() => {});
  }, []);
  useEffect(loadSidebar, [loadSidebar]);

  // Newest page of the open conversation. Opening a DM marks it read on the
  // server, so the sidebar badge is cleared here to match.
  useEffect(() => {
    if (!active) {
      viewKeyRef.current = "";
      return;
    }
    let ignore = false;
    // Only a switch clears the thread. A reload of the same one (after a
    // reconnect) keeps it on screen until the fresh page replaces it.
    if (viewKeyRef.current !== activeKey) {
      viewKeyRef.current = activeKey;
      setMessages([]);
      setNextBefore(null);
      setBlocked(false);
      setTypers({});
      setUnread(null);
      setLoadedKey("");
    }
    // How many were waiting, taken before the fetch: opening the conversation
    // is what marks them read, and in development React runs this effect
    // twice, so the second answer can already come back read.
    const waiting =
      active.type === "user"
        ? (contactsRef.current.find((c) => c.user.id === active.id)?.unread_count ?? 0)
        : 0;
    const url =
      active.type === "user"
        ? `/api/messages/${active.id}?limit=${PAGE}`
        : `/api/groups/${active.id}/messages?limit=${PAGE}`;
    api
      .get<Page<ChatMessage>>(url)
      .then((page) => {
        if (ignore) return;
        const items = [...page.items].reverse();
        setMessages(items);
        setNextBefore(page.next_before);
        setLoadedKey(activeKey);
        // Where you stopped reading last time. The server marks this page
        // read only after answering it, so read_at still tells the truth
        // here; the line then sits above the first message you have not
        // seen, the way Discord and WhatsApp do it.
        // Only ever set, never cleared here: this page is marked read as
        // soon as it is answered, so a second load of the same conversation
        // (React's development double-run, or a reconnect) would otherwise
        // wipe the line. Switching conversations clears it above.
        const unreadNow = items.filter((m) => m.sender.id !== user?.id && !m.read_at);
        // If this answer is already marked read, the count taken before the
        // fetch still says where the line goes: the last `waiting` messages
        // from the other person.
        const theirs = items.filter((m) => m.sender.id !== user?.id);
        const missed = unreadNow.length > 0 ? unreadNow : waiting > 0 ? theirs.slice(-waiting) : [];
        if (missed.length > 0) setUnread({ fromID: missed[0].id, count: missed.length });
        atBottomRef.current = true;
        // With messages waiting, the effect below opens the view at the line
        // instead; jumping to the bottom here would scroll straight past it.
        if (missed.length === 0) scrollToBottom();
        if (active.type === "user") {
          setContacts((cs) => cs.map((c) => (c.user.id === active.id ? { ...c, unread_count: 0 } : c)));
          // Marked read now that it is on screen, rather than by the fetch
          // itself, so the "new messages" line above still knows what was new.
          api.post(`/api/messages/${active.id}/read`).catch(() => {});
        }
      })
      .catch((err) => {
        if (!ignore && err instanceof ApiError && err.status === 404) setBlocked(true);
      });
    if (active.type === "user") {
      api.get<UserSummary>(`/api/users/${active.id}`).then((u) => !ignore && setPeer(u)).catch(() => {});
    }
    return () => {
      ignore = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey, reloadTick]);

  // Opening a conversation with unread messages lands on the first of them
  // rather than at the very bottom, so nothing is scrolled past unseen.
  useEffect(() => {
    if (!unread) return;
    const line = unreadRef.current;
    if (line) line.scrollIntoView({ block: "center" });
  }, [unread, activeKey]);

  // Live traffic. Subscribed once; the open thread is read through a ref, so
  // switching conversations never needs a resubscribe.
  useEffect(() => {
    if (!user) return;

    const removeTyper = (id: number) => {
      clearTimeout(typerTimers.current[id]);
      delete typerTimers.current[id];
      setTypers((t) => {
        if (!(id in t)) return t;
        const next = { ...t };
        delete next[id];
        return next;
      });
    };

    // Puts a server message into the open thread: it replaces my pending
    // bubble with the same text, or is appended; a real id never lands twice.
    const place = (msg: ChatMessage) => {
      const fromMe = msg.sender.id === user.id;
      const wasAtBottom = atBottomRef.current;
      setMessages((prev) => {
        if (prev.some((m) => !isPending(m) && m.id === msg.id)) return prev;
        if (fromMe) {
          const i = prev.findIndex((m) => isPending(m) && !m.failed && m.content === msg.content);
          if (i !== -1) {
            const next = [...prev];
            next[i] = msg;
            return next;
          }
        }
        return [...prev, msg];
      });
      // Never yank someone reading history back down, unless it is their own.
      if (fromMe || wasAtBottom) scrollToBottom();
    };

    const offPrivate = wsClient.subscribe("private_message", (raw) => {
      const msg = raw as ChatMessage;
      const fromMe = msg.sender.id === user.id;
      const otherID = fromMe ? msg.recipient_id : msg.sender.id;
      if (otherID == null) return;
      const a = activeRef.current;
      const isOpen = a?.type === "user" && a.id === otherID;

      if (isOpen) {
        place(msg);
        if (!fromMe) {
          removeTyper(msg.sender.id);
          // Seen on arrival, since the thread is on screen.
          wsClient.send("mark_read", { user_id: otherID });
        }
      }

      setContacts((cs) => {
        const i = cs.findIndex((c) => c.user.id === otherID);
        if (i === -1) {
          loadSidebar(); // someone new; fetch the full row
          return cs;
        }
        const c = cs[i];
        const next = [...cs];
        next.splice(i, 1);
        next.unshift({
          ...c,
          last_message: { id: msg.id, content: msg.content, created_at: msg.created_at, from_me: fromMe },
          unread_count: isOpen ? 0 : fromMe ? c.unread_count : c.unread_count + 1,
        });
        return next;
      });
    });

    const offGroup = wsClient.subscribe("group_message", (raw) => {
      const msg = raw as ChatMessage;
      const a = activeRef.current;
      if (a?.type === "group" && a.id === msg.group_id) {
        place(msg);
        if (msg.sender.id !== user.id) removeTyper(msg.sender.id);
      }
    });

    const offAck = wsClient.subscribe("message_ack", (raw) => {
      const ack = raw as MessageAck;
      setMessages((prev) => {
        // The echo may have got here first and already placed it.
        if (prev.some((m) => !isPending(m) && m.id === ack.id)) {
          return prev.filter((m) => !(isPending(m) && m.tempID === ack.temp_id));
        }
        const i = prev.findIndex((m) => isPending(m) && m.tempID === ack.temp_id);
        if (i === -1) return prev;
        const p = prev[i] as Pending;
        const next = [...prev];
        next[i] = {
          id: ack.id,
          sender: p.sender,
          recipient_id: p.recipient_id,
          group_id: p.group_id,
          content: p.content,
          created_at: ack.created_at,
          delivered_at: ack.delivered_at ?? null,
        };
        return next;
      });
    });

    const offTyping = wsClient.subscribe("typing", (raw) => {
      const e = raw as TypingEvent;
      const a = activeRef.current;
      const here =
        a &&
        (e.scope === "group"
          ? a.type === "group" && e.group_id === a.id
          : a.type === "user" && e.from.id === a.id);
      if (!here) return;
      clearTimeout(typerTimers.current[e.from.id]);
      setTypers((t) => ({ ...t, [e.from.id]: displayName(e.from) }));
      typerTimers.current[e.from.id] = setTimeout(() => removeTyper(e.from.id), TYPING_SHOW_FOR_MS);
    });

    // The second tick: the other side's browser has the message now.
    const offDelivered = wsClient.subscribe("messages_delivered", (raw) => {
      const done = raw as MessagesDelivered;
      const a = activeRef.current;
      if (a?.type !== "user" || a.id !== done.to) return;
      const ids = new Set(done.ids);
      setMessages((prev) =>
        prev.map((m) =>
          !isPending(m) && ids.has(m.id) ? { ...m, delivered_at: done.delivered_at } : m,
        ),
      );
    });

    const offSeen = wsClient.subscribe("messages_seen", (raw) => {
      const seen = raw as MessagesSeen;
      const a = activeRef.current;
      if (a?.type !== "user" || a.id !== seen.by) return;
      const ids = new Set(seen.ids);
      setMessages((prev) =>
        prev.map((m) => (!isPending(m) && ids.has(m.id) ? { ...m, read_at: seen.read_at } : m)),
      );
    });

    // Anything sent while the socket was down was stored but never pushed.
    const offReconnect = wsClient.onReconnect(() => {
      loadSidebar();
      setReloadTick((t) => t + 1);
    });

    const timers = typerTimers.current;
    return () => {
      offPrivate();
      offGroup();
      offAck();
      offTyping();
      offSeen();
      offDelivered();
      offReconnect();
      Object.values(timers).forEach(clearTimeout);
    };
  }, [user, loadSidebar]);

  // ---- actions ------------------------------------------------------------

  async function loadOlder() {
    const a = activeRef.current;
    if (!a || nextBefore == null || loadingOlder) return;
    setLoadingOlder(true);
    const el = scrollRef.current;
    const prevHeight = el?.scrollHeight ?? 0;
    try {
      const base = a.type === "user" ? `/api/messages/${a.id}` : `/api/groups/${a.id}/messages`;
      const page = await api.get<Page<ChatMessage>>(`${base}?before=${nextBefore}&limit=${PAGE}`);
      setMessages((prev) => [...[...page.items].reverse(), ...prev]);
      setNextBefore(page.next_before);
      // Keep the message being read in the same spot after older ones land above.
      requestAnimationFrame(() => {
        if (el) el.scrollTop = el.scrollHeight - prevHeight;
      });
    } catch {
      // The next scroll to the top simply tries again.
    } finally {
      setLoadingOlder(false);
    }
  }

  function onScroll() {
    const el = scrollRef.current;
    if (!el) return;
    atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (el.scrollTop < 60) loadOlder();
  }

  const lastTypingSent = useRef(0);
  function signalTyping() {
    const a = activeRef.current;
    if (!a) return;
    const now = Date.now();
    if (now - lastTypingSent.current < TYPING_SEND_EVERY_MS) return;
    lastTypingSent.current = now;
    wsClient.send(
      "typing",
      a.type === "user" ? { scope: "private", recipient_id: a.id } : { scope: "group", group_id: a.id },
    );
  }

  function send(content: string) {
    const a = activeRef.current;
    if (!a || !user) return;
    const tempID = crypto.randomUUID();
    const pending: Pending = {
      id: 0,
      sender: {
        id: user.id,
        first_name: user.first_name,
        last_name: user.last_name,
        nickname: user.nickname,
        avatar_path: user.avatar_path,
      },
      ...(a.type === "user" ? { recipient_id: a.id } : { group_id: a.id }),
      content,
      created_at: new Date().toISOString(),
      tempID,
      pending: true,
    };
    setMessages((prev) => [...prev, pending]);
    atBottomRef.current = true;
    scrollToBottom();
    lastTypingSent.current = 0;

    const sent =
      a.type === "user"
        ? wsClient.send("private_message", { recipient_id: a.id, content, temp_id: tempID })
        : wsClient.send("group_message", { group_id: a.id, content, temp_id: tempID });
    if (!sent) {
      setMessages((prev) => prev.map((m) => (isPending(m) && m.tempID === tempID ? { ...m, failed: true } : m)));
    }
  }

  function openThread(next: ChatTarget) {
    setActive(next);
    setFinding(false);
    setFilter("");
    router.replace(next.type === "user" ? `/messages/${next.id}` : `/messages/g/${next.id}`);
  }

  function backToList() {
    setActive(null);
    router.replace("/messages");
  }

  // ---- render -------------------------------------------------------------

  const q = filter.trim().toLowerCase();
  const shownContacts = useMemo(
    () =>
      q
        ? contacts.filter((c) =>
            `${displayName(c.user)} ${c.user.first_name} ${c.user.last_name}`.toLowerCase().includes(q),
          )
        : contacts,
    [contacts, q],
  );
  const shownGroups = useMemo(
    () => (q ? groups.filter((g) => g.title.toLowerCase().includes(q)) : groups),
    [groups, q],
  );

  const activeContact = active?.type === "user" ? contacts.find((c) => c.user.id === active.id) : undefined;
  // An old conversation with someone you may no longer message stays readable,
  // without a composer.
  const canSend = active?.type !== "user" || activeContact?.can_message !== false;
  const peerUser =
    active?.type === "user" ? (activeContact?.user ?? (peer && peer.id === active.id ? peer : null)) : null;
  const activeGroup = active?.type === "group" ? groups.find((g) => g.id === active.id) : undefined;

  const typerNames = Object.values(typers);

  return (
    <div className={`chat${active ? "" : " chat--list"}`}>
      <aside className="chat__sidebar">
        <div className="chat__side-head">
          <h1 className="chat__title">Messages</h1>
          <button
            type="button"
            className={`sys-btn sys-btn--sm${finding ? " is-chosen" : ""}`}
            onClick={() => {
              setFinding((f) => !f);
              setFilter("");
            }}
          >
            {finding ? "Close" : "New message"}
          </button>
        </div>

        {finding && (
          <div className="chat__find">
            <input
              className="sys-input"
              autoFocus
              placeholder="search people and groups"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>
        )}

        <div className="chat__list">
          <p className="chat__section">Direct messages</p>
          {shownContacts.length === 0 && (
            <p className="chat__side-empty">
              {q ? "No one matches that name." : "Follow someone to start a conversation."}
            </p>
          )}
          {shownContacts.map((c) => {
            const isOn = online.has(c.user.id);
            const selected = active?.type === "user" && active.id === c.user.id;
            return (
              <button
                key={c.user.id}
                type="button"
                className={`chat__contact${selected ? " chat__contact--active" : ""}`}
                onClick={() => openThread({ type: "user", id: c.user.id })}
              >
                <span className="chat__avatar">
                  <Avatar user={c.user} />
                  <span className={`chat__dot${isOn ? " chat__dot--on" : ""}`} title={isOn ? "Online" : "Offline"} />
                </span>
                <span className="chat__cbody">
                  <span className="chat__cname">{displayName(c.user)}</span>
                  <span className="chat__cpreview">
                    {c.last_message
                      ? `${c.last_message.from_me ? "You: " : ""}${c.last_message.content}`
                      : "Say hello"}
                  </span>
                </span>
                <span className="chat__cside">
                  {c.last_message && <span className="chat__ctime">{ago(c.last_message.created_at)}</span>}
                  {c.unread_count > 0 && (
                    <span className="chat__unread">{c.unread_count > 9 ? "9+" : c.unread_count}</span>
                  )}
                </span>
              </button>
            );
          })}

          <p className="chat__section">Group chats</p>
          {shownGroups.length === 0 && (
            <p className="chat__side-empty">
              {q ? "No group matches that name." : "Join a group to chat with its members."}
            </p>
          )}
          {shownGroups.map((g) => {
            const selected = active?.type === "group" && active.id === g.id;
            return (
              <button
                key={g.id}
                type="button"
                className={`chat__contact${selected ? " chat__contact--active" : ""}`}
                onClick={() => openThread({ type: "group", id: g.id })}
              >
                <span className="chat__avatar chat__avatar--group" aria-hidden>
                  #
                </span>
                <span className="chat__cbody">
                  <span className="chat__cname">{g.title}</span>
                  <span className="chat__cpreview">
                    {g.member_count} {g.member_count === 1 ? "member" : "members"}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </aside>

      <section className="chat__main">
        {!active ? (
          <p className="chat__placeholder">
            Pick a conversation, or start one with <strong>New message</strong>.
          </p>
        ) : (
          <>
            <header className="chat__header">
              <button
                type="button"
                className="chat__back sys-btn sys-btn--ghost sys-btn--sm"
                onClick={backToList}
                aria-label="Back to conversations"
              >
                &larr;
              </button>
              {active.type === "user"
                ? peerUser && (
                    <Link href={`/users/${peerUser.id}`} className="chat__peer">
                      <span className="chat__avatar">
                        <Avatar user={peerUser} />
                        <span className={`chat__dot${online.has(peerUser.id) ? " chat__dot--on" : ""}`} />
                      </span>
                      <span className="chat__peer-text">
                        <span className="chat__peer-name">{displayName(peerUser)}</span>
                        <span className={`chat__peer-sub${online.has(peerUser.id) ? " chat__peer-sub--on" : ""}`}>
                          {online.has(peerUser.id) ? "Online" : "Offline"}
                        </span>
                      </span>
                    </Link>
                  )
                : (
                    <Link href={`/groups/${active.id}`} className="chat__peer">
                      <span className="chat__avatar chat__avatar--group" aria-hidden>
                        #
                      </span>
                      <span className="chat__peer-text">
                        <span className="chat__peer-name">{activeGroup?.title ?? "Group chat"}</span>
                        {activeGroup && (
                          <span className="chat__peer-sub">
                            {activeGroup.member_count} {activeGroup.member_count === 1 ? "member" : "members"}
                          </span>
                        )}
                      </span>
                    </Link>
                  )}
            </header>

            {blocked ? (
              <p className="chat__notice">
                This conversation is not open to you: it is up to each person, in their Settings, who may message
                them. The usual answer is someone you follow, or who follows you.
              </p>
            ) : (
              <>
                <div className="chat__messages" ref={scrollRef} onScroll={onScroll}>
                  {loadingOlder && <p className="chat__loading">Loading older messages…</p>}
                  {/* Scrolling to the top loads more too; the button also works
                      when the thread is too short to scroll. */}
                  {!loadingOlder && nextBefore != null && messages.length > 0 && (
                    <button type="button" className="sys-btn sys-btn--ghost sys-btn--sm chat__older" onClick={loadOlder}>
                      Load earlier messages
                    </button>
                  )}
                  {messages.length === 0 && loadedKey === activeKey && (
                    <div className="chat__start">
                      <p className="chat__placeholder">
                        {active.type === "user" && peerUser
                          ? `This is the start of your conversation with ${displayName(peerUser)}.`
                          : "No messages yet. Say hello."}
                      </p>
                      {/* No suggested emoji greetings here: emojis appear only
                          when the composer's emoji button is clicked. */}
                    </div>
                  )}
                  {messages.map((m, i) => {
                    const prev = messages[i - 1];
                    const mine = m.sender.id === user?.id;
                    const showSender = active.type === "group" && !mine;
                    const newDay = !prev || dayKey(prev.created_at) !== dayKey(m.created_at);
                    return (
                      <div key={isPending(m) ? m.tempID : m.id}>
                        {newDay && <p className="chat__day">{dayLabel(m.created_at)}</p>}
                        {/* Where you stopped reading; the view opens here. */}
                        {!isPending(m) && unread?.fromID === m.id && (
                          <p className="chat__unread-line" ref={unreadRef}>
                            <span>
                              {unread.count} new {unread.count === 1 ? "message" : "messages"}
                            </span>
                          </p>
                        )}
                        <div
                          className={`msg${mine ? " msg--mine" : ""}${isPending(m) ? " msg--pending" : ""}${
                            isPending(m) && m.failed ? " msg--failed" : ""
                          }`}
                        >
                          {showSender && (
                            <Link href={`/users/${m.sender.id}`} className="msg__avatar">
                              <Avatar user={m.sender} />
                            </Link>
                          )}
                          <div className="msg__col">
                            <div className="msg__bubble">
                              {showSender && (
                                <Link href={`/users/${m.sender.id}`} className="msg__sender">
                                  {displayName(m.sender)}
                                </Link>
                              )}
                              <p className="msg__text">{m.content}</p>
                            </div>
                            <p className="msg__meta">
                              {isPending(m) && m.failed ? (
                                <span className="msg__failed">Not sent</span>
                              ) : isPending(m) ? (
                                <span>Sending…</span>
                              ) : (
                                <>
                                  <span>{clock(m.created_at)}</span>
                                  <span>&middot; {ago(m.created_at)}</span>
                                </>
                              )}
                              {active.type === "user" && mine && !isPending(m) && (
                                <MessageTicks read={!!m.read_at} delivered={!!m.delivered_at} />
                              )}
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="chat__typing" aria-live="polite">
                  {typerNames.length > 0 && (
                    <>
                      <span>
                        {typerNames[0]}
                        {typerNames.length > 1
                          ? ` and ${typerNames.length - 1} other${typerNames.length > 2 ? "s" : ""} are`
                          : " is"}{" "}
                        typing
                      </span>
                      <span className="chat__typing-dots" aria-hidden>
                        <span />
                        <span />
                        <span />
                      </span>
                    </>
                  )}
                </div>

                {canSend ? (
                  <Composer key={activeKey} onSend={send} onTyping={signalTyping} />
                ) : (
                  <p className="chat__readonly">
                    You can read this conversation, but {peerUser ? displayName(peerUser) : "this person"} is not
                    taking messages from you right now. Their Settings decide who may write; following them is
                    often all it takes.
                  </p>
                )}
              </>
            )}
          </>
        )}
      </section>
    </div>
  );
}

// One tick when the message is stored, two when it has reached the other
// person's browser, and green once they have read it — which only ever
// happens when both of them keep read receipts on (see the Go side's
// ReceiptsShared). The label is what a screen reader hears.
function MessageTicks({ read, delivered }: { read: boolean; delivered: boolean }) {
  const state = read ? "read" : delivered ? "delivered" : "sent";
  const label = read ? "Read" : delivered ? "Delivered" : "Sent";
  return (
    <span className={`msg__ticks msg__ticks--${state}`} title={label} aria-label={label} role="img">
      <svg viewBox="0 0 20 12" aria-hidden="true" focusable="false">
        <path className="msg__tick msg__tick--first" d="M1.5 6.6 4.6 9.7 11 2.8" />
        <path className="msg__tick msg__tick--second" d="M8.4 6.6 11.5 9.7 18 2.8" />
      </svg>
    </span>
  );
}

// Keeps the draft in its own state so typing does not re-render the thread.
function Composer({ onSend, onTyping }: { onSend: (text: string) => void; onTyping: () => void }) {
  const [text, setText] = useState("");

  function submit(e: FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    onSend(body);
    setText("");
  }

  // Enter sends. Browsers do this on their own, but only at the keypress
  // step, which extensions such as Grammarly can cancel, leaving Enter doing
  // nothing; keydown comes first. Held-down Enter sends once, and Enter that
  // confirms an IME composition is left alone.
  function sendOnEnter(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (!e.repeat) e.currentTarget.form?.requestSubmit();
  }

  return (
    <form className="chat__composer" onSubmit={submit}>
      <EmojiPicker onSelect={(emoji) => setText((t) => t + emoji)} />
      <input
        className="sys-input"
        placeholder="Type a message…"
        value={text}
        maxLength={2000}
        onKeyDown={sendOnEnter}
        onChange={(e) => {
          setText(e.target.value);
          if (e.target.value.trim()) onTyping();
        }}
      />
      <button type="submit" className="sys-btn" disabled={!text.trim()}>
        Send
      </button>
    </form>
  );
}
