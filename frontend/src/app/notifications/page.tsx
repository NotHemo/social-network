"use client";

// Every notification, where the bell shows only the newest few. Filter by
// read state, tick several and mark them read or unread or delete them in
// one go, or answer requests in place. Grouped by day, newest first, and live:
// new ones slide in at the top, and anything changed in the bell or another
// tab shows here at once. Unread private messages lead the list in their own
// group, as they do in the bell; they are read by opening the conversation
// or marking them read, and they have no read copy to show under "Read".

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ApiError } from "@/lib/apiClient";
import { dayLabel, timeAgo, useNow } from "@/lib/clock";
import { describeNotification, notificationSentence } from "@/lib/describeNotification";
import { changeNotifications, useNotifications } from "@/lib/notifications";
import { markAllMessagesRead, markMessagesRead, useUnreadMessages } from "@/lib/unreadMessages";
import { displayName } from "@/lib/userDisplay";
import { ConversationsRail } from "@/components/ConversationsRail";
import {
  NotificationActions,
  NotificationAvatar,
  NotificationText,
} from "@/components/NotificationParts";
import type { AppNotification, NotificationBatchAction } from "@/types/social";

type Filter = "all" | "unread" | "read";

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
  { value: "read", label: "Read" },
];

function failure(err: unknown): string {
  return err instanceof ApiError ? err.message : "Could not update your notifications. Try again.";
}

export default function NotificationsPage() {
  const { items, loaded, arrivals, arrivalOf } = useNotifications();
  const { threads: messageThreads, arrivals: messageArrivals } = useUnreadMessages();
  const now = useNow();
  // Only what arrives after the page opened plays the arrival animation.
  const [openedAt] = useState(arrivals);
  const [messagesOpenedAt] = useState(messageArrivals);

  const [filter, setFilter] = useState<Filter>("all");
  const [selected, setSelected] = useState<ReadonlySet<number>>(() => new Set());
  // Rows toggled one at a time stay put in the Unread/Read view until the
  // filter changes, so the next row never slides under the pointer.
  const [pinned, setPinned] = useState<ReadonlySet<number>>(() => new Set());
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const clearButtonRef = useRef<HTMLButtonElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);

  const unreadIDs = items.filter((n) => !n.is_read).map((n) => n.id);
  // Each person with unread messages is one entry; the header counts every
  // message, the way the bell's badge does.
  const unreadMessageTotal = messageThreads.reduce((total, t) => total + t.count, 0);
  const counts: Record<Filter, number> = {
    all: items.length + messageThreads.length,
    unread: unreadIDs.length + messageThreads.length,
    read: items.length - unreadIDs.length,
  };
  // Messages are always unread here, so the Read view has none.
  const shownThreads = filter === "read" ? [] : messageThreads;
  const visible = items.filter(
    (n) => filter === "all" || (filter === "unread") === !n.is_read || pinned.has(n.id),
  );
  // A selection only ever covers what is on screen, so anything deleted
  // elsewhere, or filtered away, simply drops out of it.
  const picked = visible.filter((n) => selected.has(n.id));
  const pickedIDs = picked.map((n) => n.id);
  const allPicked = visible.length > 0 && picked.length === visible.length;
  const somePicked = picked.length > 0 && !allPicked;
  const askDelete = confirming && picked.length > 0;
  const askClear = clearing && items.length > 0;

  // Rows that left the view (deleted, or changed in another tab) leave the
  // selection too, and a delete prompt with nothing left to delete is
  // dropped, so neither comes back if those rows return.
  if (picked.length < selected.size) setSelected(new Set(pickedIDs));
  if (confirming && picked.length === 0) setConfirming(false);
  if (clearing && items.length === 0 && !busy) setClearing(false);

  // A checkbox's "some but not all" look can only be set from script.
  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = somePicked;
  }, [somePicked]);

  // The actions menu closes on a click outside it or on Escape. Opening it
  // moves focus to its first choice; Escape hands focus back to the button.
  useEffect(() => {
    if (!menuOpen) return;
    menuRef.current?.querySelector<HTMLButtonElement>(".notes-menu__list button:not(:disabled)")?.focus();
    function onPointer(event: PointerEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  // Either prompt takes focus on its safe choice, Keep.
  useEffect(() => {
    if (askDelete || askClear) keepRef.current?.focus();
  }, [askDelete, askClear]);

  // Newest first already, so each day's group is one run of the list.
  const days: { label: string; items: AppNotification[] }[] = [];
  for (const n of visible) {
    const label = dayLabel(n.created_at, now);
    const last = days[days.length - 1];
    if (last && last.label === label) last.items.push(n);
    else days.push({ label, items: [n] });
  }

  function chooseFilter(next: Filter) {
    setFilter(next);
    setSelected(new Set());
    setPinned(new Set());
    setConfirming(false);
    setClearing(false);
    setMenuOpen(false);
  }

  function toggle(id: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setConfirming(false);
    setClearing(false);
  }

  function toggleAll() {
    setSelected(allPicked ? new Set() : new Set(visible.map((n) => n.id)));
    setConfirming(false);
    setClearing(false);
  }

  async function runBulk(action: NotificationBatchAction, ids: number[]) {
    if (ids.length === 0) return;
    setMenuOpen(false);
    setConfirming(false);
    setClearing(false);
    setBusy(true);
    setError(null);
    try {
      await changeNotifications(ids, action);
      setSelected(new Set());
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
      // If focus went with the menu or the prompt, it comes back to the
      // toolbar rather than the top of the page.
      if (!document.activeElement || document.activeElement === document.body) selectAllRef.current?.focus();
    }
  }

  function cancelDelete() {
    setConfirming(false);
    menuButtonRef.current?.focus();
  }

  function cancelClear() {
    setClearing(false);
    clearButtonRef.current?.focus();
  }

  function toggleRead(n: AppNotification) {
    setError(null);
    if (filter !== "all") setPinned((prev) => new Set(prev).add(n.id));
    changeNotifications([n.id], n.is_read ? "unread" : "read").catch((err) => setError(failure(err)));
  }

  function openNotification(n: AppNotification) {
    if (!n.is_read) changeNotifications([n.id], "read").catch(() => {});
  }

  return (
    <div className="feed-shell feed-shell--rail">
      <div className="feed-main">
        <div className="feed-col notes-page">
          <div className="feed__head">
            <h1>Notifications</h1>
            <span className="feed__status">
              System · {loaded ? `${unreadIDs.length + unreadMessageTotal} unread` : "syncing"}
            </span>
            <button
              type="button"
              className="alerts__mark"
              onClick={() => {
                // Same as the bell: notifications and messages together.
                void markAllMessagesRead();
                runBulk("read", unreadIDs);
              }}
              disabled={!loaded || busy || (unreadIDs.length === 0 && messageThreads.length === 0)}
            >
              Mark all as read
            </button>
            <button
              ref={clearButtonRef}
              type="button"
              className={askClear ? "alerts__mark alerts__mark--danger is-armed" : "alerts__mark alerts__mark--danger"}
              onClick={() => {
                if (askClear) {
                  cancelClear();
                  return;
                }
                setMenuOpen(false);
                setConfirming(false);
                setClearing(true);
              }}
              aria-expanded={askClear}
              disabled={!loaded || busy || items.length === 0}
            >
              Clear all
            </button>
          </div>

          <div className="notes-tools">
            <label className="sys-check" title={allPicked ? "Clear the selection" : "Select everything shown"}>
              <input
                ref={selectAllRef}
                type="checkbox"
                checked={allPicked}
                onChange={toggleAll}
                disabled={visible.length === 0}
                aria-label={allPicked ? "Clear the selection" : "Select all shown notifications"}
              />
              <span className="sys-check__box" aria-hidden />
            </label>

            <div className="notes-menu" ref={menuRef}>
              <button
                ref={menuButtonRef}
                type="button"
                className="notes-menu__btn"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((o) => !o)}
                disabled={picked.length === 0 || busy}
              >
                Actions
                <svg viewBox="0 0 10 10" aria-hidden="true" focusable="false">
                  <path d="M2 3.5 5 6.5l3-3" />
                </svg>
              </button>
              {menuOpen && (
                <div className="notes-menu__list" role="group" aria-label="Actions for the selected notifications">
                  <button
                    type="button"
                    onClick={() => runBulk("read", pickedIDs)}
                    disabled={!picked.some((n) => !n.is_read)}
                  >
                    Mark as read
                  </button>
                  <button
                    type="button"
                    onClick={() => runBulk("unread", pickedIDs)}
                    disabled={!picked.some((n) => n.is_read)}
                  >
                    Mark as unread
                  </button>
                  <button
                    type="button"
                    className="is-danger"
                    onClick={() => {
                      setMenuOpen(false);
                      setClearing(false);
                      setConfirming(true);
                    }}
                  >
                    Delete
                  </button>
                </div>
              )}
            </div>

            <span className="notes-tools__count" aria-live="polite">
              {picked.length > 0 ? `${picked.length} selected` : "None selected"}
            </span>

            <div className="sys-filter notes-tools__filters" role="group" aria-label="Show notifications">
              {FILTERS.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  className={`sys-chip${filter === f.value ? " is-active" : ""}`}
                  aria-pressed={filter === f.value}
                  onClick={() => chooseFilter(f.value)}
                >
                  {f.label}
                  <span className="notes-tools__n">{counts[f.value]}</span>
                </button>
              ))}
            </div>
          </div>

          {askDelete && (
            <div
              className="post__confirm notes-confirm"
              role="group"
              aria-label="Confirm deleting"
              onKeyDown={(event) => {
                if (event.key === "Escape") cancelDelete();
              }}
            >
              <span className="post__delete-ask">
                Delete {picked.length} notification{picked.length === 1 ? "" : "s"}?
              </span>
              <span className="notes-confirm__actions">
                <button
                  type="button"
                  className="post__delete post__delete--yes"
                  onClick={() => runBulk("delete", pickedIDs)}
                  disabled={busy}
                >
                  {busy ? "Deleting…" : "Delete"}
                </button>
                <button
                  ref={keepRef}
                  type="button"
                  className="post__delete post__delete--keep"
                  onClick={cancelDelete}
                  disabled={busy}
                >
                  Keep
                </button>
              </span>
            </div>
          )}

          {askClear && (
            <div
              className="post__confirm notes-confirm"
              role="group"
              aria-label="Confirm clearing all notifications"
              onKeyDown={(event) => {
                if (event.key === "Escape") cancelClear();
              }}
            >
              <span className="post__delete-ask">
                Clear all {items.length} notification{items.length === 1 ? "" : "s"}?
              </span>
              <span className="notes-confirm__actions">
                <button
                  type="button"
                  className="post__delete post__delete--yes"
                  onClick={() => runBulk("delete", items.map((n) => n.id))}
                  disabled={busy}
                >
                  {busy ? "Clearing…" : "Clear all"}
                </button>
                <button
                  ref={keepRef}
                  type="button"
                  className="post__delete post__delete--keep"
                  onClick={cancelClear}
                  disabled={busy}
                >
                  Keep
                </button>
              </span>
            </div>
          )}

          {error && <p className="sys-error">{error}</p>}

          {!loaded && messageThreads.length === 0 ? null : items.length === 0 && messageThreads.length === 0 ? (
            <div className="feed__empty">
              <span className="finder__idle-tag">No notifications</span>
              <p>
                New messages, new followers, follow requests, likes and dislikes on your posts, group invitations,
                join requests and new events will show up here.
              </p>
            </div>
          ) : visible.length === 0 && shownThreads.length === 0 ? (
            <p className="sys-empty">No {filter} notifications</p>
          ) : (
            <div className="notes-days">
              {shownThreads.length > 0 && (
                <section className="notes-day" aria-label="Messages">
                  <h2 className="sys-heading notes-day__head">
                    Messages
                    <span className="notes-day__n">{shownThreads.length}</span>
                  </h2>
                  <ul className="notes-list">
                    {shownThreads.map((t) => {
                      const name = displayName(t.user);
                      return (
                        <li
                          // The last message is in the key, so a new one
                          // re-enters and plays the arrival animation.
                          key={`${t.user.id}:${t.lastID}`}
                          className={`note-row note-row--message is-unread${
                            t.arrival > messagesOpenedAt ? " is-fresh" : ""
                          }`}
                        >
                          {/* Keeps the column the checkboxes use; messages are
                              not part of the bulk actions. */}
                          <span className="sys-check note-row__check" aria-hidden />

                          <NotificationAvatar actor={t.user} kind="message" />

                          <div className="note-row__body">
                            <Link href={`/messages/${t.user.id}`} className="note-row__text note__link">
                              <strong className="note-text__actor">{name}</strong>{" "}
                              <span>
                                sent you {t.count === 1 ? "a message" : `${t.count} messages`}
                              </span>
                            </Link>
                            <span className="note-row__detail note-row__preview">{t.preview}</span>
                            <span className="note-row__meta">
                              <span className="note-row__kind">Message</span>
                              <span aria-hidden>·</span>
                              <time dateTime={t.lastAt} title={new Date(t.lastAt).toLocaleString()}>
                                {timeAgo(t.lastAt, now)}
                              </time>
                            </span>
                          </div>

                          <button
                            type="button"
                            className="note-row__status is-unread"
                            onClick={() => void markMessagesRead([t.user.id])}
                            title="Mark as read"
                            aria-label={`Unread. Mark as read: messages from ${name}`}
                          >
                            Unread
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}
              {days.map((day) => (
                <section key={day.label} className="notes-day" aria-label={day.label}>
                  <h2 className="sys-heading notes-day__head">
                    {day.label}
                    <span className="notes-day__n">{day.items.length}</span>
                  </h2>
                  <ul className="notes-list">
                    {day.items.map((n) => {
                      const d = describeNotification(n);
                      const sentence = notificationSentence(d);
                      const isPicked = selected.has(n.id);
                      const fresh = (arrivalOf[n.id] ?? 0) > openedAt;
                      return (
                        <li
                          key={n.id}
                          className={`note-row ${n.is_read ? "is-read" : "is-unread"}${isPicked ? " is-picked" : ""}${
                            fresh ? " is-fresh" : ""
                          }`}
                        >
                          <label className="sys-check note-row__check">
                            <input
                              type="checkbox"
                              checked={isPicked}
                              onChange={() => toggle(n.id)}
                              aria-label={`Select: ${sentence}`}
                            />
                            <span className="sys-check__box" aria-hidden />
                          </label>

                          <NotificationAvatar actor={d.actor} kind={d.kind} />

                          <div className="note-row__body">
                            {d.href ? (
                              <Link
                                href={d.href}
                                className="note-row__text note__link"
                                onClick={() => openNotification(n)}
                              >
                                <NotificationText description={d} />
                              </Link>
                            ) : (
                              <p className="note-row__text">
                                <NotificationText description={d} />
                              </p>
                            )}
                            {d.detail && <span className="note-row__detail">{d.detail}</span>}
                            <span className="note-row__meta">
                              <span className="note-row__kind">{d.label}</span>
                              <span aria-hidden>·</span>
                              <time dateTime={n.created_at} title={new Date(n.created_at).toLocaleString()}>
                                {timeAgo(n.created_at, now)}
                              </time>
                            </span>
                            <NotificationActions notification={n} />
                          </div>

                          <button
                            type="button"
                            className={`note-row__status ${n.is_read ? "is-read" : "is-unread"}`}
                            onClick={() => toggleRead(n)}
                            title={n.is_read ? "Mark as unread" : "Mark as read"}
                            aria-label={`${n.is_read ? "Read" : "Unread"}. ${
                              n.is_read ? "Mark as unread" : "Mark as read"
                            }: ${sentence}`}
                          >
                            {n.is_read ? "Read" : "Unread"}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>
      </div>

      <ConversationsRail />
    </div>
  );
}
