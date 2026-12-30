"use client";

// Live banners, stacked under the bell like notifications on a locked phone:
// who it is from, what happened, and a tap to open it. New notifications and
// messages both come through here; each banner leaves on its own after a few
// seconds, and pointing at the stack (or focusing inside it) holds it.

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { useViewportHeight } from "@/lib/viewport";
import { displayName } from "@/lib/userDisplay";
import { describeNotification, notificationSentence } from "@/lib/describeNotification";
import { changeNotifications, onNotificationArrived, useNotifications } from "@/lib/notifications";
import { onUnreadMessageArrived, useUnreadMessages } from "@/lib/unreadMessages";
import {
  clearToasts,
  dismissToast,
  holdToasts,
  resetToasts,
  setOnNotificationsPage,
  showMessageToast,
  showNotificationToast,
  useToasts,
  type Toast,
} from "@/lib/toasts";
import { NotificationGlyph, type GlyphKind } from "@/components/NotificationGlyph";
import {
  NotificationActions,
  NotificationAvatar,
  NotificationText,
} from "@/components/NotificationParts";

// How many banners fit is worked out from the window, not fixed: the gap
// between two of them, the room kept free above (the nav) and below, and the
// line the "Clear all" bar takes when there is more than one. A banner's own
// height is measured, so a wrapped preview or a request with buttons counts
// for what it really is.
const TOAST_GAP = 10;
const EDGE_ROOM = 28;
const BAR_ROOM = 32;
const FALLBACK_NAV = 64;
const FALLBACK_SLOT = 104;
// Anything past this is counted in the "+N more" link instead.
const MOST = 20;

export function NotificationToasts() {
  const { user } = useAuth();
  const pathname = usePathname();
  const toasts = useToasts();
  const { items } = useNotifications();
  const { threads } = useUnreadMessages();
  const userID = user?.id;
  const stackRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const viewport = useViewportHeight();
  // Measured from the stack itself: how tall its tallest banner is, and how
  // much room the nav keeps at the top of the window.
  const [metrics, setMetrics] = useState({ slot: FALLBACK_SLOT, nav: FALLBACK_NAV });

  useEffect(() => {
    if (!userID) return;
    const stopNotifications = onNotificationArrived((n) => showNotificationToast(n));
    const stopMessages = onUnreadMessageArrived((t) => showMessageToast(t.user, t.preview, t.lastID));
    return () => {
      stopNotifications();
      stopMessages();
      resetToasts();
    };
  }, [userID]);

  // The notifications page shows new ones arriving itself.
  useEffect(() => {
    setOnNotificationsPage(pathname === "/notifications");
  }, [pathname]);

  // A banner whose notification was read, answered or deleted somewhere else
  // (or whose conversation was opened) has nothing left to tell.
  const stale = toasts.filter(
    (t) =>
      !t.leaving &&
      (t.kind === "notification"
        ? !items.some((n) => n.id === t.notification.id && !n.is_read)
        : !threads.some((th) => th.user.id === t.user.id)),
  );
  const staleKeys = stale.map((t) => t.key).join(",");
  useEffect(() => {
    if (staleKeys) staleKeys.split(",").forEach(dismissToast);
  }, [staleKeys]);

  const live = toasts.filter((t) => !stale.includes(t));

  // The banners are re-measured whenever the list changes size, so the count
  // follows the real cards rather than an assumed height. ResizeObserver
  // reports the first size on its own, which is why nothing is measured in
  // the effect body.
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const observer = new ResizeObserver(() => {
      let tallest = 0;
      for (const item of Array.from(list.children)) {
        tallest = Math.max(tallest, (item as HTMLElement).offsetHeight);
      }
      const nav =
        parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--nav-h")) || FALLBACK_NAV;
      setMetrics((current) => {
        const slot = tallest > 0 ? tallest : current.slot;
        const same = Math.abs(current.slot - slot) < 2 && Math.abs(current.nav - nav) < 2;
        return same ? current : { slot, nav };
      });
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, []);

  // The window decides how many fit — a phone shows two, a tall desktop
  // shows ten — and the rest are counted in the "+N more" link.
  const room = viewport - metrics.nav - EDGE_ROOM - (live.length > 1 ? BAR_ROOM : 0);
  const fit = Math.max(1, Math.min(MOST, Math.floor((room + TOAST_GAP) / (metrics.slot + TOAST_GAP))));

  // What is left over keeps its own timer and is counted in the "+N more"
  // link, exactly as it was when the limit was a fixed four.
  const shown = live.slice(0, fit);
  const more = live.length - shown.length;

  // A banner removed from under the pointer, or while one of its buttons has
  // focus, fires no mouseleave or blur, so after every change the real hover
  // and focus state is reported instead of trusting the events alone.
  useEffect(() => {
    const stack = stackRef.current;
    holdToasts({
      hover: !!stack?.matches(":hover"),
      focus: !!stack?.contains(document.activeElement),
    });
  }, [toasts]);

  if (!user) return null;

  // The section, and its live region, stay mounted while signed in even with
  // nothing to show: screen readers skip content that arrives together with
  // a newly added live region, so each banner would go unannounced.
  return (
    <section
      ref={stackRef}
      className="toasts"
      aria-label="New notifications"
      onMouseEnter={() => holdToasts({ hover: true })}
      onMouseLeave={() => holdToasts({ hover: false })}
      onFocus={() => holdToasts({ focus: true })}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) holdToasts({ focus: false });
      }}
    >
      {live.length > 1 && (
        <div className="toasts__bar">
          <button type="button" className="toasts__clear" onClick={clearToasts}>
            Clear all
          </button>
        </div>
      )}
      <ol className="toasts__list" aria-live="polite" ref={listRef}>
        {shown.map((toast) => (
          <li key={toast.key} className={toast.leaving ? "toast-slot is-leaving" : "toast-slot"}>
            <div className="toast-slot__clip">
              <ToastCard toast={toast} />
            </div>
          </li>
        ))}
      </ol>
      {more > 0 && (
        <Link href="/notifications" className="toasts__more" onClick={clearToasts}>
          +{more} more
        </Link>
      )}
    </section>
  );
}

function ToastCard({ toast }: { toast: Toast }) {
  if (toast.kind === "message") {
    return (
      <article className="toast toast--message">
        <ToastHead label="Message" kind="message" toastKey={toast.key} />
        <Link href={`/messages/${toast.user.id}`} className="toast__body" onClick={() => dismissToast(toast.key)}>
          <NotificationAvatar actor={toast.user} kind="message" />
          <span className="toast__text">
            <strong className="note-text__actor">{displayName(toast.user)}</strong>
            <span className="toast__preview">{toast.preview}</span>
          </span>
        </Link>
      </article>
    );
  }

  const n = toast.notification;
  const d = describeNotification(n);
  return (
    <article className="toast">
      <ToastHead label={d.label} kind={d.kind} toastKey={toast.key} />
      <Link
        href={d.href ?? "/notifications"}
        className="toast__body"
        title={notificationSentence(d)}
        onClick={() => {
          dismissToast(toast.key);
          changeNotifications([n.id], "read").catch(() => {});
        }}
      >
        <NotificationAvatar actor={d.actor} kind={d.kind} />
        <span className="toast__text">
          <span>
            <NotificationText description={d} />
          </span>
          {d.detail && <span className="toast__detail">{d.detail}</span>}
        </span>
      </Link>
      <NotificationActions notification={n} />
    </article>
  );
}

function ToastHead({
  label,
  kind,
  toastKey,
}: {
  label: string;
  kind: GlyphKind;
  toastKey: string;
}) {
  return (
    <header className="toast__head">
      <NotificationGlyph kind={kind} className="toast__glyph" />
      <span className="toast__label">{label}</span>
      <span className="toast__time">now</span>
      <button
        type="button"
        className="toast__close"
        aria-label={`Dismiss ${label.toLowerCase()}`}
        onClick={() => dismissToast(toastKey)}
      >
        <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false">
          <path d="M3 3l6 6M9 3l-6 6" />
        </svg>
      </button>
    </header>
  );
}
