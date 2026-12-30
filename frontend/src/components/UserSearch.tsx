"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/apiClient";
import { wsClient } from "@/lib/wsClient";
import { Avatar } from "@/components/Avatar";
import { UserSummaryContent } from "@/components/UserSummaryRow";
import { FollowButton } from "@/components/FollowButton";
import type { FollowUpdate, UserSearchResult, UserSummary } from "@/types/social";

const DEBOUNCE_MS = 250;

type Props = {
  // "picker" (default) reports the chosen user to the caller — used by the
  // messages page. "panel" is the feed sidebar: rows link to the profile
  // and carry a follow button instead.
  variant?: "picker" | "panel";
  onSelect?: (user: UserSummary) => void;
};

export function UserSearch({ variant = "picker", onSelect }: Props) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<UserSearchResult[]>([]);
  const [loading, setLoading] = useState(false);

  // All setState calls happen inside the setTimeout callback, never in the
  // effect body itself, per the project's react-hooks/set-state-in-effect
  // convention (see AuthContext.tsx for the same pattern explained).
  useEffect(() => {
    const q = query.trim();
    let ignore = false;

    const timer = setTimeout(() => {
      if (ignore) return;
      if (q === "") {
        setResults([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      api
        .get<UserSearchResult[]>(`/api/users?q=${encodeURIComponent(q)}`)
        .then((list) => {
          if (!ignore) setResults(list);
        })
        .catch(() => {
          if (!ignore) setResults([]);
        })
        .finally(() => {
          if (!ignore) setLoading(false);
        });
    }, DEBOUNCE_MS);

    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [query]);

  // A request answered while it is on screen updates that row's button.
  useEffect(
    () =>
      wsClient.subscribe("follow_update", (raw) => {
        const update = raw as FollowUpdate;
        setResults((prev) =>
          prev.map((u) => (u.id === update.user_id ? { ...u, viewer_state: update.viewer_state } : u)),
        );
      }),
    [],
  );

  const idle = query.trim() === "";

  return (
    <div className={variant === "panel" ? "user-search user-search--panel" : "user-search"}>
      <input
        type="text"
        placeholder={variant === "panel" ? "name or nickname…" : "Search by name or nickname…"}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />

      {loading && <p className="finder__stamp">Searching…</p>}
      {!loading && !idle && results.length === 0 && <p className="finder__stamp">No one found.</p>}

      {variant === "panel" ? (
        <ul className="finder__list">
          {results.map((user) => (
            <li key={user.id} className="finder__row">
              <Avatar user={user} className="sys-avatar sys-avatar--quiet" />
              <Link href={`/users/${user.id}`} className="finder__row-name">
                <span className="user-row__name">
                  {user.first_name} {user.last_name}
                </span>
                {user.nickname?.trim() && <span className="user-row__handle">@{user.nickname}</span>}
              </Link>
              {/* Keyed on the state too, so a fresh search result resets the
                  button instead of keeping an outdated label. */}
              <FollowButton
                key={`${user.id}:${user.viewer_state}:${user.follows_you}`}
                userID={user.id}
                viewerState={user.viewer_state}
                followsYou={user.follows_you}
              />
            </li>
          ))}
        </ul>
      ) : (
        <ul className="user-search__results">
          {results.map((user) => (
            <li key={user.id}>
              <button type="button" className="user-row" onClick={() => onSelect?.(user)}>
                <UserSummaryContent user={user} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
