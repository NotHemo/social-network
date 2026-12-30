"use client";

// Right rail of the feed, groups and notifications pages: your follow
// requests, who is online, and people you have messaged before, newest
// first, kept live by the same "private_message" socket event the messages
// page listens to. Finding people is the top bar's search.

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/apiClient";
import { wsClient } from "@/lib/wsClient";
import { useAuth } from "@/context/AuthContext";
import { Avatar } from "@/components/Avatar";
import { Icon } from "@/components/Icon";
import { FollowRequestsPanel } from "@/components/FollowRequestsPanel";
import { OnlineUsers } from "@/components/OnlineUsers";
import { displayName } from "@/lib/userDisplay";
import { onConversationsRead } from "@/lib/unreadMessages";
import type { ConversationSummary } from "@/types/chat";
import type { UserSummary } from "@/types/social";

// The rail keeps to the newest few conversations; every conversation, however
// old, is on the Messages page.
const RECENT = 5;

export function ConversationsRail() {
  const { user } = useAuth();
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  // The row a message just arrived in, so it can flash. The message id goes
  // into that row's key, which replays the animation for every new message.
  const [fresh, setFresh] = useState<{ userID: number; messageID: number } | null>(null);

  useEffect(() => {
    let ignore = false;
    api
      .get<ConversationSummary[]>("/api/conversations")
      .then((list) => {
        if (!ignore) setConversations(list);
      })
      .catch(() => {
        if (!ignore) setConversations([]);
      })
      .finally(() => {
        if (!ignore) setLoaded(true);
      });
    return () => {
      ignore = true;
    };
  }, []);

  // "Mark all as read" in the notification bell clears these counts too.
  useEffect(
    () =>
      onConversationsRead((userIDs) =>
        setConversations((prev) =>
          prev.map((c) => (userIDs.includes(c.user.id) ? { ...c, unread_count: 0 } : c)),
        ),
      ),
    [],
  );

  // Same reconciliation the messages list uses: reorder on a new message,
  // and only build a brand-new row for an incoming one, since an outgoing
  // message to a stranger carries no summary for the other party.
  useEffect(() => {
    if (!user) return;
    return wsClient.subscribe("private_message", (raw) => {
      const msg = raw as {
        id: number;
        sender: UserSummary;
        recipient_id?: number;
        content: string;
        created_at: string;
      };
      const fromMe = msg.sender.id === user.id;
      const otherID = fromMe ? msg.recipient_id : msg.sender.id;
      if (otherID == null) return;

      setConversations((prev) => {
        const idx = prev.findIndex((c) => c.user.id === otherID);
        const last = {
          id: msg.id,
          content: msg.content,
          created_at: msg.created_at,
          from_me: fromMe,
        };

        if (idx === -1) {
          if (fromMe) return prev;
          return [{ user: msg.sender, last_message: last, unread_count: 1 }, ...prev];
        }

        const next = [...prev];
        const existing = next[idx];
        next.splice(idx, 1);
        next.unshift({
          ...existing,
          last_message: last,
          unread_count: fromMe ? existing.unread_count : existing.unread_count + 1,
        });
        return next;
      });
      if (!fromMe) setFresh({ userID: otherID, messageID: msg.id });
    });
  }, [user]);

  const recent = conversations.slice(0, RECENT);
  const older = conversations.length - recent.length;

  return (
    <aside className="feed-rail">
      <FollowRequestsPanel />

      <OnlineUsers />

      <section className="panel">
        <h2 className="panel__head">
          Recent messages
          <span className="panel__count">
            {String(recent.length).padStart(2, "0")}
          </span>
        </h2>

        {!loaded ? (
          <p className="composer-sys__note">Syncing…</p>
        ) : conversations.length === 0 ? (
          <div className="finder__idle">
            <span className="finder__idle-tag">No messages</span>
            <p>People you have messaged show up here. Follow someone to start one.</p>
          </div>
        ) : (
          <ul className="rail__list">
            {recent.map((c) => {
              const isFresh = fresh?.userID === c.user.id;
              return (
              <li key={isFresh ? `${c.user.id}:${fresh.messageID}` : c.user.id}>
                <Link
                  href={`/messages/${c.user.id}`}
                  className={isFresh ? "rail__row rail__row--fresh" : "rail__row"}
                >
                  <Avatar user={c.user} className="sys-avatar sys-avatar--quiet" />
                  <span className="rail__body">
                    <span className="rail__name">{displayName(c.user)}</span>
                    {c.last_message && (
                      <span className="rail__preview">
                        {c.last_message.from_me ? "You: " : ""}
                        {c.last_message.content}
                      </span>
                    )}
                  </span>
                  {c.unread_count > 0 && (
                    <span className="rail__badge">
                      {String(c.unread_count).padStart(2, "0")}
                    </span>
                  )}
                </Link>
              </li>
              );
            })}
          </ul>
        )}

        {older > 0 && (
          <p className="composer-sys__note">
            {older} older {older === 1 ? "conversation" : "conversations"} in Messages
          </p>
        )}

        <Link href="/messages" className="rail__all">
          Open messages
          <Icon name="open" />
        </Link>
      </section>
    </aside>
  );
}
