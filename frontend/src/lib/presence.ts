"use client";

// Who is online, as far as this viewer is allowed to know. The hub sends a
// snapshot on every (re)connect and a delta when someone's first tab opens or
// last tab closes, or when a follow change opens or closes whether you may see
// them. This keeps one shared set; every change publishes a fresh copy, so
// components re-render and never hold a stale one.
//
// AuthContext imports this module for its side effect, so it is listening
// before the socket opens. It once lived only in the messages page's code,
// which loads on navigation: by then the connect-time snapshot had already
// gone by, and everyone showed as offline until a refresh.

import { useSyncExternalStore } from "react";
import { wsClient } from "@/lib/wsClient";
import type { PresenceEvent, PresenceSnapshot } from "@/types/chat";

const EMPTY: ReadonlySet<number> = new Set();
let online: ReadonlySet<number> = EMPTY;
const listeners = new Set<() => void>();
let wired = false;

function publish(next: Set<number>) {
  online = next;
  listeners.forEach((listener) => listener());
}

function wire() {
  if (wired) return;
  wired = true;
  wsClient.subscribe("presence_snapshot", (raw) => {
    publish(new Set((raw as PresenceSnapshot).online));
  });
  wsClient.subscribe("presence", (raw) => {
    const e = raw as PresenceEvent;
    if (e.online === online.has(e.user_id)) return;
    const next = new Set(online);
    if (e.online) next.add(e.user_id);
    else next.delete(e.user_id);
    publish(next);
  });
  // Belt and braces: if this ever loads after the socket is already open, the
  // connect-time snapshot is gone, so ask for it. A socket that is not open
  // yet ignores this; its connect sends a snapshot anyway.
  wsClient.send("presence_request", {});
}

wire();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useOnline(): ReadonlySet<number> {
  return useSyncExternalStore(subscribe, () => online, () => EMPTY);
}
