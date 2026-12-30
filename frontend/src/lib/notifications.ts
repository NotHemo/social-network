"use client";

// The signed-in user's notifications, shared by the nav bell, the live
// banners and the notifications page, so reading or deleting one anywhere
// shows everywhere at once. Loaded once, then kept live by two pushes:
// "notification" (a new one) and "notifications_update" (read, unread or
// deleted, from this tab or another). Loaded again every time the socket
// connects, since anything created while it was down (or still connecting)
// was stored but not pushed.

import { useSyncExternalStore } from "react";
import { api } from "@/lib/apiClient";
import { wsClient } from "@/lib/wsClient";
import { onFollowRequestHandled } from "@/lib/followRequests";
import { followRequesterOf } from "@/lib/describeNotification";
import type {
  AppNotification,
  NotificationBatchAction,
  NotificationsUpdate,
} from "@/types/social";

export type NotificationsState = {
  // Newest first.
  items: AppNotification[];
  loaded: boolean;
  // Goes up by one per live arrival; the bell replays its ring on it.
  arrivals: number;
  // The arrival number each live notification came in with. A view compares
  // it with the count when it opened to animate only what is new since.
  arrivalOf: Readonly<Record<number, number>>;
};

const EMPTY: NotificationsState = { items: [], loaded: false, arrivals: 0, arrivalOf: {} };
// The server takes at most this many ids per batch call.
const BATCH_LIMIT = 500;

let state: NotificationsState = EMPTY;
let viewerID: number | null = null;
// Goes up whenever the list changes here (a push, or a change made in this
// tab), so a load can tell its response is already out of date.
let revision = 0;
// Only the newest load may publish.
let loadSeq = 0;
let unwire: (() => void) | null = null;
const listeners = new Set<() => void>();
const arrivalListeners = new Set<(n: AppNotification) => void>();

function publish(next: Partial<NotificationsState>) {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
}

function newestFirst(a: AppNotification, b: AppNotification): number {
  return new Date(b.created_at).getTime() - new Date(a.created_at).getTime() || b.id - a.id;
}

function apply(action: NotificationBatchAction, ids: number[]) {
  const hit = new Set(ids);
  if (!state.items.some((n) => hit.has(n.id))) return;
  revision++;
  if (action === "delete") {
    publish({ items: state.items.filter((n) => !hit.has(n.id)) });
    return;
  }
  const isRead = action === "read";
  publish({
    items: state.items.map((n) => (hit.has(n.id) && n.is_read !== isRead ? { ...n, is_read: isRead } : n)),
  });
}

// Puts notifications back the way they were before a change the server
// did not take.
function restore(previous: AppNotification[], action: NotificationBatchAction) {
  if (previous.length === 0) return;
  revision++;
  if (action === "delete") {
    const present = new Set(state.items.map((n) => n.id));
    const missing = previous.filter((n) => !present.has(n.id));
    if (missing.length > 0) publish({ items: [...state.items, ...missing].sort(newestFirst) });
    return;
  }
  const was = new Map(previous.map((n) => [n.id, n.is_read]));
  publish({
    items: state.items.map((n) => {
      const previousRead = was.get(n.id);
      return previousRead === undefined || previousRead === n.is_read ? n : { ...n, is_read: previousRead };
    }),
  });
}

function load(forViewer: number) {
  const seq = ++loadSeq;
  const revisionBefore = revision;
  api
    .get<AppNotification[]>("/api/notifications")
    .then((list) => {
      if (viewerID !== forViewer || seq !== loadSeq) return;
      // Something changed while the request was out (a push arrived, or a
      // change was made here), so the response may already be behind it.
      // Ask again rather than undo that change.
      if (revision !== revisionBefore) {
        load(forViewer);
        return;
      }
      publish({ items: list, loaded: true });
    })
    .catch(() => {
      if (viewerID === forViewer && seq === loadSeq) publish({ loaded: true });
    });
}

// Called by the bell once it knows who is signed in; again for a different
// account starts over.
export function startNotifications(userID: number) {
  if (viewerID === userID) return;
  stopNotifications();
  viewerID = userID;

  const stopPush = wsClient.subscribe("notification", (raw) => {
    const incoming = raw as AppNotification;
    if (viewerID !== userID || state.items.some((n) => n.id === incoming.id)) return;
    // One follow request card per person: the server replaces the old one on
    // a re-request, so the list does too.
    const requester = followRequesterOf(incoming);
    const rest =
      requester === null ? state.items : state.items.filter((n) => followRequesterOf(n) !== requester);
    const arrivals = state.arrivals + 1;
    revision++;
    publish({
      items: [incoming, ...rest],
      arrivals,
      arrivalOf: { ...state.arrivalOf, [incoming.id]: arrivals },
    });
    arrivalListeners.forEach((listener) => listener(incoming));
  });

  const stopUpdates = wsClient.subscribe("notifications_update", (raw) => {
    const update = raw as NotificationsUpdate;
    if (viewerID === userID && Array.isArray(update.ids)) apply(update.action, update.ids);
  });

  // Answering a follow request clears its notifications on the server.
  const stopHandled = onFollowRequestHandled((requesterID) => {
    const ids = state.items.filter((n) => followRequesterOf(n) === requesterID).map((n) => n.id);
    apply("delete", ids);
  });

  // Every connect, the first included: a notification created while the
  // socket was down, or still connecting, was stored but never pushed.
  const stopReady = wsClient.subscribe("ready", () => load(userID));

  unwire = () => {
    stopPush();
    stopUpdates();
    stopHandled();
    stopReady();
  };
  load(userID);
}

export function stopNotifications() {
  unwire?.();
  unwire = null;
  viewerID = null;
  if (state !== EMPTY) {
    state = EMPTY;
    listeners.forEach((listener) => listener());
  }
}

// Marks notifications read or unread, or deletes them: on screen at once,
// then on the server in one request (the server tells the other tabs). If
// the request fails, whatever the server did not take is put back, so the
// list never shows a change that did not happen, and the error is passed on
// for the caller to report.
export async function changeNotifications(ids: number[], action: NotificationBatchAction) {
  const unique = [...new Set(ids)];
  if (unique.length === 0 || viewerID === null) return;
  const forViewer = viewerID;
  const wanted = new Set(unique);
  const before = state.items.filter((n) => wanted.has(n.id));
  apply(action, unique);
  let sent = 0;
  try {
    for (; sent < unique.length; sent += BATCH_LIMIT) {
      await api.post("/api/notifications/batch", { ids: unique.slice(sent, sent + BATCH_LIMIT), action });
    }
  } catch (err) {
    if (viewerID === forViewer) {
      const failed = new Set(unique.slice(sent));
      restore(before.filter((n) => failed.has(n.id)), action);
      load(forViewer);
    }
    throw err;
  }
}

// Every live arrival, for the banners.
export function onNotificationArrived(listener: (n: AppNotification) => void): () => void {
  arrivalListeners.add(listener);
  return () => {
    arrivalListeners.delete(listener);
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useNotifications(): NotificationsState {
  return useSyncExternalStore(subscribe, () => state, () => EMPTY);
}
