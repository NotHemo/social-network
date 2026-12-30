"use client";

// The nav's notification bell (Phase 2, Person 1): an icon with the unread
// count on its corner, opening the latest notifications and unread messages.
// Every notification says who did what; the full list, with filters and
// bulk actions, is the notifications page.

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { displayName } from "@/lib/userDisplay";
import { timeAgo, useNow } from "@/lib/clock";
import { describeNotification, notificationSentence } from "@/lib/describeNotification";
import { changeNotifications, useNotifications } from "@/lib/notifications";
import { markAllMessagesRead, useUnreadMessages } from "@/lib/unreadMessages";
import { setBellOpen } from "@/lib/toasts";
import { NotificationGlyph } from "@/components/NotificationGlyph";
import {
  NotificationActions,
  NotificationAvatar,
  NotificationText,
} from "@/components/NotificationParts";
import type { AppNotification } from "@/types/social";

// The list shows the newest few; the page has the rest.
const SHOWN = 8;

export function NotificationBell() {
  const pathname = usePathname();
  const now = useNow();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const { items: notifications, loaded, arrivals: notificationArrivals, arrivalOf } = useNotifications();
  // Unread private messages sit in their own group above the notifications,
  // styled apart from them (the brief asks for the two to look different).
  const { threads: messageThreads, arrivals: messageArrivals } = useUnreadMessages();

  // Everything that arrives live rings the bell; `ring` doubles as a key that
  // replays the animation. Items that arrive while the list is open slide in:
  // `opened` records where both arrival counters stood when it opened.
  const ring = notificationArrivals + messageArrivals;
  const [opened, setOpened] = useState({ notifications: 0, messages: 0 });

  // "Clear all" asks first, in a strip above the list's foot.
  const [clearing, setClearing] = useState(false);
  const [clearBusy, setClearBusy] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);
  const clearRef = useRef<HTMLButtonElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);

  // Every unread message counts, not every conversation: seven from one
  // person is 7. Messages stay counted until they are actually read.
  const unreadMessages = messageThreads.reduce((total, t) => total + t.count, 0);
  const unreadNotifications = notifications.filter((n) => !n.is_read);
  const unreadCount = unreadNotifications.length + unreadMessages;
  const badge = unreadCount > 99 ? "99+" : String(unreadCount);

  function show(next: boolean) {
    setOpen(next);
    setBellOpen(next);
    if (next) {
      setOpened({ notifications: notificationArrivals, messages: messageArrivals });
      setClearing(false);
      setClearError(null);
    }
  }

  // Nothing left to clear (another tab cleared them, say): the question goes.
  if (clearing && !clearBusy && notifications.length === 0) setClearing(false);

  // The question takes focus on its safe answer, Keep.
  useEffect(() => {
    if (clearing) keepRef.current?.focus();
  }, [clearing]);

  // Close on a click outside or on Escape, like any menu.
  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setBellOpen(false);
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        setBellOpen(false);
        // Back to the bell, rather than dropping focus to the page.
        if (rootRef.current?.contains(document.activeElement)) buttonRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Leaving the page with the list open must not keep banners muted.
  useEffect(() => () => setBellOpen(false), []);

  function markEverythingRead() {
    changeNotifications(
      unreadNotifications.map((n) => n.id),
      "read",
    ).catch(() => {
      // The store reloads the list, so it shows what really happened.
    });
    void markAllMessagesRead();
  }

  // Deletes every notification in the list. Unread messages are left alone:
  // clearing them would mark them read, and tell their senders "Seen".
  async function clearAll() {
    setClearBusy(true);
    setClearError(null);
    try {
      await changeNotifications(
        notifications.map((n) => n.id),
        "delete",
      );
      setClearing(false);
    } catch {
      // The store has already put back whatever the server did not delete.
      setClearError("Could not clear your notifications. Try again.");
    } finally {
      setClearBusy(false);
    }
  }

  function keepNotifications() {
    setClearing(false);
    setClearError(null);
    clearRef.current?.focus();
  }

  // Opening a notification reads it.
  function openNotification(n: AppNotification) {
    if (!n.is_read) changeNotifications([n.id], "read").catch(() => {});
    show(false);
  }

  const shown = notifications.slice(0, SHOWN);

  return (
    <div className="nav__alerts" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className={`nav__alerts-btn nav__bell${pathname === "/notifications" ? " is-active" : ""}`}
        aria-label={
          // The badge deliberately counts both kinds, so the label has to say
          // both -- "Notifications (7 unread)" was a lie whenever some of
          // those seven were messages.
          unreadCount === 0
            ? "Notifications"
            : `Notifications: ${unreadNotifications.length} unread, ${unreadMessages} unread message${unreadMessages === 1 ? "" : "s"}`
        }
        aria-expanded={open}
        title="Notifications"
        onClick={() => show(!open)}
      >
        <span className="nav__alerts-mark nav__bell-mark" aria-hidden>
          <svg
            key={ring}
            className={ring > 0 ? "nav__alerts-bell is-ringing" : "nav__alerts-bell"}
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.4}
            strokeLinecap="round"
            strokeLinejoin="round"
            focusable="false"
          >
            <path d="M8 1.75V3" />
            <path d="M4 11.5V7a4 4 0 0 1 8 0v4.5L13.25 13H2.75Z" />
            <path d="M6.5 13.5a1.5 1.5 0 0 0 3 0" />
          </svg>
        </span>
        {unreadCount > 0 && (
          <span
            key={ring}
            className={ring > 0 ? "nav__alerts-count nav__bell-badge is-popping" : "nav__alerts-count nav__bell-badge"}
            aria-hidden
          >
            {badge}
          </span>
        )}
      </button>

      {open && (
        <div className="alerts alerts--rich" role="dialog" aria-label="Notifications">
          <div className="alerts__inner">
            <div className="alerts__head">
              Notifications
              <span className="alerts__state">
                {!loaded ? "syncing" : unreadCount > 0 ? `${unreadCount} new` : "all read"}
              </span>
              {loaded && (notifications.length > 0 || messageThreads.length > 0) && (
                <button
                  type="button"
                  className="alerts__mark"
                  onClick={markEverythingRead}
                  disabled={unreadCount === 0}
                >
                  Mark all as read
                </button>
              )}
            </div>

            {!loaded && messageThreads.length === 0 ? (
              <p className="composer-sys__note">Loading…</p>
            ) : notifications.length === 0 && messageThreads.length === 0 ? (
              <p className="composer-sys__note">No notifications yet.</p>
            ) : (
              <>
                {messageThreads.length > 0 && (
                  <>
                    <p className="alerts__group">Messages</p>
                    <ul className="alerts__list">
                      {messageThreads.map((t) => (
                        <li
                          // The last message is part of the key, so a new one
                          // re-enters and plays the arrival animation.
                          key={`${t.user.id}:${t.lastID}`}
                          className={`alert alert--message${t.arrival > opened.messages ? " is-fresh" : ""}`}
                        >
                          <Link
                            href={`/messages/${t.user.id}`}
                            className="alert__message"
                            onClick={() => show(false)}
                          >
                            <span className="alert__kind">
                              <NotificationGlyph kind="message" className="alert__glyph" />
                              Message · {displayName(t.user)}
                            </span>
                            <span className="alert__text">{t.preview}</span>
                            {t.count > 1 && <span className="alert__count">{t.count} new messages</span>}
                          </Link>
                        </li>
                      ))}
                    </ul>
                    {notifications.length > 0 && <p className="alerts__group">Notifications</p>}
                  </>
                )}
                {shown.length > 0 && (
                  <ul className="alerts__list">
                    {shown.map((n) => {
                      const d = describeNotification(n);
                      const fresh = (arrivalOf[n.id] ?? 0) > opened.notifications;
                      return (
                        <li
                          key={n.id}
                          className={`alert note ${n.is_read ? "alert--read" : "alert--unread"}${fresh ? " is-fresh" : ""}`}
                        >
                          <NotificationAvatar actor={d.actor} kind={d.kind} />
                          <div className="note__body">
                            {d.href ? (
                              <Link
                                href={d.href}
                                className="note__text note__link"
                                title={notificationSentence(d)}
                                onClick={() => openNotification(n)}
                              >
                                <NotificationText description={d} />
                              </Link>
                            ) : (
                              <span className="note__text">
                                <NotificationText description={d} />
                              </span>
                            )}
                            {d.detail && <span className="note__detail">{d.detail}</span>}
                            <span className="note__meta">
                              {d.label} · {timeAgo(n.created_at, now)}
                            </span>
                            <NotificationActions notification={n} />
                          </div>
                          {!n.is_read && <span className="note__dot" role="img" aria-label="Unread" />}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            )}
          </div>

          {clearing && (
            <div
              className="post__confirm alerts__confirm"
              role="group"
              aria-label="Confirm clearing all notifications"
            >
              <span className="post__delete-ask">Clear all notifications?</span>
              <span className="alerts__confirm-actions">
                <button
                  type="button"
                  className="post__delete post__delete--yes"
                  onClick={clearAll}
                  disabled={clearBusy}
                >
                  {clearBusy ? "Clearing…" : "Clear"}
                </button>
                <button
                  ref={keepRef}
                  type="button"
                  className="post__delete post__delete--keep"
                  onClick={keepNotifications}
                  disabled={clearBusy}
                >
                  Keep
                </button>
              </span>
              {clearError && <p className="post__delete-error">{clearError}</p>}
            </div>
          )}

          <div className="alerts__foot">
            <Link href="/notifications" className="alerts__all" onClick={() => show(false)}>
              All notifications
              {notifications.length > SHOWN && (
                <span className="alerts__all-more">+{notifications.length - SHOWN} more</span>
              )}
              <span className="alerts__all-arrow" aria-hidden>
                →
              </span>
            </Link>
            {loaded && notifications.length > 0 && (
              <button
                ref={clearRef}
                type="button"
                className={clearing ? "alerts__clear is-armed" : "alerts__clear"}
                onClick={() => (clearing ? keepNotifications() : setClearing(true))}
                aria-expanded={clearing}
                disabled={clearBusy}
              >
                Clear all
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
