"use client";

// Unread private messages, one entry per person, for the notification bell.
// It starts from the unread counts the server already keeps (so it survives a
// reload) and then follows the same "private_message" socket event the chat
// uses, so it makes no requests after the first. A conversation leaves the
// list once it is opened, and messages from the thread on screen never join.

import { useSyncExternalStore } from "react";
import { api } from "@/lib/apiClient";
import { wsClient } from "@/lib/wsClient";
import type { ChatMessage, ConversationSummary } from "@/types/chat";
import type { UserSummary } from "@/types/social";

export type UnreadThread = {
  user: UserSummary;
  count: number;
  preview: string;
  lastID: number;
  // When the newest unread message was sent (ISO), for "5m ago".
  lastAt: string;
  // When it arrived in this tab, 0 for ones loaded at start.
  arrivedAt: number;
  // The arrivals count it came in with (0 for ones loaded at start), so the
  // bell can animate only what arrives while it is open.
  arrival: number;
};

export type UnreadMessages = {
  threads: UnreadThread[];
  // Goes up by one per live message, which the bell uses to replay its ring.
  arrivals: number;
};

const EMPTY: UnreadMessages = { threads: [], arrivals: 0 };
let state: UnreadMessages = EMPTY;
let viewerID: number | null = null;
let openThreadID: number | null = null;
let stopListening: (() => void) | null = null;
const listeners = new Set<() => void>();
// Told which conversations were just read here, so other views (the
// Messages rail) can clear their own unread counts.
const readListeners = new Set<(userIDs: number[]) => void>();
// Told about each message that joins the list live, for the banners.
const arrivalListeners = new Set<(thread: UnreadThread) => void>();

function announceRead(userIDs: number[]) {
  if (userIDs.length > 0) readListeners.forEach((listener) => listener(userIDs));
}

function publish(threads: UnreadThread[], arrived = false) {
  state = { threads, arrivals: state.arrivals + (arrived ? 1 : 0) };
  listeners.forEach((listener) => listener());
}

function without(userID: number): UnreadThread[] {
  return state.threads.filter((t) => t.user.id !== userID);
}

// Called by the bell once it knows who is signed in; again for a different
// account starts over.
export function startUnreadMessages(userID: number) {
  if (viewerID === userID) return;
  stopListening?.();
  viewerID = userID;
  publish([]);

  stopListening = wsClient.subscribe("private_message", (raw) => {
    const msg = raw as ChatMessage;
    if (viewerID !== userID || msg.group_id != null) return;

    // Replying means the conversation has been read.
    if (msg.sender.id === userID) {
      if (msg.recipient_id != null && state.threads.some((t) => t.user.id === msg.recipient_id)) {
        publish(without(msg.recipient_id));
      }
      return;
    }
    if (msg.sender.id === openThreadID) return;

    const previous = state.threads.find((t) => t.user.id === msg.sender.id);
    if (previous && previous.lastID >= msg.id) return;
    const thread: UnreadThread = {
      user: msg.sender,
      count: (previous?.count ?? 0) + 1,
      preview: msg.content,
      lastID: msg.id,
      lastAt: msg.created_at,
      arrivedAt: Date.now(),
      arrival: state.arrivals + 1,
    };
    publish([thread, ...without(msg.sender.id)], true);
    arrivalListeners.forEach((listener) => listener(thread));
  });

  api
    .get<ConversationSummary[]>("/api/conversations")
    .then((list) => {
      if (viewerID !== userID) return;
      const loaded = list
        .filter((c) => c.unread_count > 0 && c.last_message && !c.last_message.from_me)
        .filter((c) => c.user.id !== openThreadID)
        .map((c) => ({
          user: c.user,
          count: c.unread_count,
          preview: c.last_message!.content,
          lastID: c.last_message!.id,
          lastAt: c.last_message!.created_at,
          arrivedAt: 0,
          arrival: 0,
        }));
      // A live message that landed while this request was in flight is newer
      // than the backlog, but it is not instead of it: dropping the loaded
      // entry showed "1" for a thread with five unread messages plus a new
      // one, until the next reload. Keep the live copy's preview and
      // ordering, take the larger count.
      const live = state.threads;
      const merged = live.map((t) => {
        const backlog = loaded.find((l) => l.user.id === t.user.id);
        return backlog && backlog.count > t.count ? { ...t, count: backlog.count } : t;
      });
      publish([...merged, ...loaded.filter((l) => !live.some((t) => t.user.id === l.user.id))]);
    })
    .catch(() => {
      // Live messages still arrive; only the backlog is missing until reload.
    });
}

export function stopUnreadMessages() {
  stopListening?.();
  stopListening = null;
  viewerID = null;
  if (state.threads.length > 0) publish([]);
}

// The chat page reports the private thread on screen (null when none), which
// also clears that person's entry.
export function openMessageThread(userID: number | null) {
  openThreadID = userID;
  if (userID !== null && state.threads.some((t) => t.user.id === userID)) {
    publish(without(userID));
  }
}

// "Mark all as read" in the bell: every unread conversation is marked read on
// the server, exactly as opening it would, so it stays read after a reload and
// each sender's "Seen" updates. Best-effort per conversation; one that fails
// simply comes back on the next load.
export async function markAllMessagesRead() {
  await markMessagesRead(state.threads.map((t) => t.user.id));
}

// Marks the given people's conversations read, the same way "Mark all as
// read" does: gone from the list at once, then read on the server.
export async function markMessagesRead(userIDs: number[]) {
  const hit = new Set(userIDs);
  const ids = state.threads.filter((t) => hit.has(t.user.id)).map((t) => t.user.id);
  if (ids.length === 0) return;
  publish(state.threads.filter((t) => !hit.has(t.user.id)));
  announceRead(ids);
  await Promise.allSettled(ids.map((id) => api.post(`/api/messages/${id}/read`)));
}

export function onUnreadMessageArrived(listener: (thread: UnreadThread) => void): () => void {
  arrivalListeners.add(listener);
  return () => {
    arrivalListeners.delete(listener);
  };
}

export function onConversationsRead(listener: (userIDs: number[]) => void): () => void {
  readListeners.add(listener);
  return () => {
    readListeners.delete(listener);
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useUnreadMessages(): UnreadMessages {
  return useSyncExternalStore(subscribe, () => state, () => EMPTY);
}
