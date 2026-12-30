"use client";

// Live banners for what arrives while you are using the site, listed newest
// first like notifications on a phone's lock screen. Each one leaves on its
// own after a few seconds; pointing at the stack, or focusing inside it,
// holds them all until that ends. The timers live here rather than in a
// component, so a banner keeps its remaining time across re-renders.

import { useSyncExternalStore } from "react";
import { getSettings } from "@/lib/settings";
import type { AppNotification, UserSummary } from "@/types/social";

export type Toast =
  | { key: string; kind: "notification"; notification: AppNotification; leaving: boolean }
  | {
      key: string;
      kind: "message";
      user: UserSummary;
      preview: string;
      leaving: boolean;
    };

// How long a banner stays, and the length of its exit animation (keep in
// step with toast-leave in system.css).
const LIFETIME_MS = 7000;
const LEAVE_MS = 240;
// After the pointer leaves, a banner that had nearly run out still gets a
// moment before it goes.
const RESUME_MIN_MS = 1500;
// Older banners past this are dropped rather than piling up off screen. The
// stack itself shows as many as the window has room for (see
// NotificationToasts), which on a tall screen is more than a handful.
const KEEP = 24;

type Timer = { handle: ReturnType<typeof setTimeout> | null; deadline: number; remaining: number };

let toasts: Toast[] = [];
let paused = false;
// What is holding the banners: the pointer over the stack, and keyboard focus
// inside it. Tracked apart, so losing one does not release the other.
const holds = { hover: false, focus: false };
// While the bell's list is open everything is already on screen there.
let bellOpen = false;
// On the notifications page new notifications appear in the page itself.
let onNotificationsPage = false;
const timers = new Map<string, Timer>();
const listeners = new Set<() => void>();

function publish(next: Toast[]) {
  toasts = next;
  listeners.forEach((listener) => listener());
}

function run(key: string, timer: Timer) {
  timer.deadline = Date.now() + timer.remaining;
  timer.handle = setTimeout(() => dismissToast(key), timer.remaining);
}

function arm(key: string) {
  const previous = timers.get(key);
  if (previous?.handle) clearTimeout(previous.handle);
  const timer: Timer = { handle: null, deadline: 0, remaining: LIFETIME_MS };
  timers.set(key, timer);
  if (!paused) run(key, timer);
}

function forget(key: string) {
  const timer = timers.get(key);
  if (timer?.handle) clearTimeout(timer.handle);
  timers.delete(key);
}

function add(toast: Toast, replacing?: (t: Toast) => boolean) {
  const kept = toasts.filter((t) => {
    if (replacing && replacing(t)) {
      forget(t.key);
      return false;
    }
    return true;
  });
  const next = [toast, ...kept];
  next.slice(KEEP).forEach((t) => forget(t.key));
  publish(next.slice(0, KEEP));
  arm(toast.key);
}

export function showNotificationToast(notification: AppNotification) {
  if (bellOpen || onNotificationsPage || !getSettings().popups) return;
  add({ key: `n:${notification.id}`, kind: "notification", notification, leaving: false });
}

// Every message gets its own banner, stacked newest first, the way a phone
// lists each message as it comes in.
export function showMessageToast(user: UserSummary, preview: string, messageID: number) {
  if (bellOpen || !getSettings().popups) return;
  add({ key: `m:${messageID}`, kind: "message", user, preview, leaving: false });
}

export function dismissToast(key: string) {
  forget(key);
  if (!toasts.some((t) => t.key === key && !t.leaving)) return;
  publish(toasts.map((t) => (t.key === key ? { ...t, leaving: true } : t)));
  setTimeout(() => {
    publish(toasts.filter((t) => t.key !== key));
    // Closing the last banner from under the pointer never fires a
    // mouseleave, which would leave the next ones held forever.
    if (toasts.length === 0) holdToasts({ hover: false, focus: false });
  }, LEAVE_MS);
}

export function clearToasts() {
  toasts.forEach((t) => dismissToast(t.key));
}

function pause() {
  if (paused) return;
  paused = true;
  timers.forEach((timer) => {
    if (timer.handle === null) return;
    clearTimeout(timer.handle);
    timer.handle = null;
    timer.remaining = Math.max(RESUME_MIN_MS, timer.deadline - Date.now());
  });
}

function resume() {
  if (!paused) return;
  paused = false;
  timers.forEach((timer, key) => run(key, timer));
}

// The stack reports what is holding it; the timers run only when nothing is.
export function holdToasts(change: { hover?: boolean; focus?: boolean }) {
  if (change.hover !== undefined) holds.hover = change.hover;
  if (change.focus !== undefined) holds.focus = change.focus;
  if (holds.hover || holds.focus) pause();
  else resume();
}

export function setBellOpen(open: boolean) {
  bellOpen = open;
  if (open) clearToasts();
}

export function setOnNotificationsPage(on: boolean) {
  onNotificationsPage = on;
  if (on) toasts.filter((t) => t.kind === "notification").forEach((t) => dismissToast(t.key));
}

// Signing out, or another account signing in.
export function resetToasts() {
  timers.forEach((timer) => timer.handle && clearTimeout(timer.handle));
  timers.clear();
  paused = false;
  holds.hover = false;
  holds.focus = false;
  if (toasts.length > 0) publish([]);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const NONE: Toast[] = [];

export function useToasts(): Toast[] {
  return useSyncExternalStore(subscribe, () => toasts, () => NONE);
}
