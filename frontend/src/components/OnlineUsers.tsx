"use client";

// Who is online right now, for the right rail. Presence only ever covers
// people you may message (you follow them or they follow you), which is
// exactly the contacts list, so names and avatars come from there and the
// shared presence store says who is on. Clicking someone opens the chat.

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/apiClient";
import { wsClient } from "@/lib/wsClient";
import { useOnline } from "@/lib/presence";
import { displayName } from "@/lib/userDisplay";
import { Avatar } from "@/components/Avatar";
import { NotificationGlyph } from "@/components/NotificationGlyph";
import type { ChatContact, PresenceEvent } from "@/types/chat";
import type { UserSummary } from "@/types/social";

export function OnlineUsers() {
  const online = useOnline();
  const [contacts, setContacts] = useState<Map<number, UserSummary>>(() => new Map());
  const [loaded, setLoaded] = useState(false);
  // The person who just came online, so their row plays the arrival flash.
  const [arrived, setArrived] = useState<{ userID: number; seq: number } | null>(null);

  // Someone online who is not in the list yet became a contact after it was
  // loaded (a new follow), so the list is fetched again. Keyed on exactly who
  // is missing, so it asks once per change and never loops.
  const missing = [...online].filter((id) => !contacts.has(id)).sort((a, b) => a - b).join(",");
  useEffect(() => {
    let ignore = false;
    api
      .get<ChatContact[]>("/api/chat/contacts")
      .then((list) => {
        if (!ignore) setContacts(new Map(list.map((c) => [c.user.id, c.user])));
      })
      .catch(() => {
        // Keep what we have; presence still updates the rows we know.
      })
      .finally(() => {
        if (!ignore) setLoaded(true);
      });
    return () => {
      ignore = true;
    };
  }, [missing]);

  useEffect(
    () =>
      wsClient.subscribe("presence", (raw) => {
        const event = raw as PresenceEvent;
        if (event.online) setArrived((prev) => ({ userID: event.user_id, seq: (prev?.seq ?? 0) + 1 }));
      }),
    [],
  );

  const people = [...online]
    .map((id) => contacts.get(id))
    .filter((u): u is UserSummary => u !== undefined)
    .sort((a, b) => displayName(a).localeCompare(displayName(b), undefined, { sensitivity: "base" }));

  return (
    <section className="panel">
      <h2 className="panel__head">
        Online
        <span className="panel__count rail__online-count">{String(people.length).padStart(2, "0")}</span>
      </h2>

      {!loaded ? (
        <p className="composer-sys__note">Syncing…</p>
      ) : people.length === 0 ? (
        <p className="composer-sys__note">No one you follow is online right now.</p>
      ) : (
        <ul className="rail__list">
          {people.map((person) => {
            const isFresh = arrived?.userID === person.id;
            return (
              <li key={isFresh ? `${person.id}:${arrived.seq}` : person.id}>
                <Link
                  href={`/messages/${person.id}`}
                  className={isFresh ? "rail__row rail__row--fresh" : "rail__row"}
                  title={`Message ${displayName(person)}`}
                >
                  <span className="rail__avatar">
                    <Avatar user={person} className="sys-avatar sys-avatar--quiet" />
                    <span className="rail__dot" aria-hidden />
                  </span>
                  <span className="rail__body">
                    <span className="rail__name">{displayName(person)}</span>
                    <span className="rail__preview">
                      {person.nickname?.trim() ? `${person.first_name} ${person.last_name} · ` : ""}online
                    </span>
                  </span>
                  <NotificationGlyph kind="message" className="rail__go" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
