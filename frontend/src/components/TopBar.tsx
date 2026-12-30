"use client";

// The bar above every signed-in page: search on the left, the notification
// bell and who is signed in on the right. On a phone it also holds the menu
// button that opens the sidebar.

import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { Avatar } from "@/components/Avatar";
import { GlobalSearch } from "@/components/GlobalSearch";
import { Icon } from "@/components/Icon";
import { NotificationBell } from "@/components/NotificationBell";

export function TopBar({ onMenu }: { onMenu: () => void }) {
  const { user } = useAuth();

  return (
    <header className="top">
      <button type="button" className="top__menu" aria-label="Open the menu" onClick={onMenu}>
        <Icon name="menu" />
      </button>
      {/* Only on a phone, where the sidebar (and its brand) is off screen. */}
      <Link href="/" className="top__brand" aria-label="Home">
        <span className="nav__mark" aria-hidden />
      </Link>

      <GlobalSearch />

      {user && (
        <div className="nav__links top__actions">
          <NotificationBell />
          <Link href={`/users/${user.id}`} className="nav__me top__me">
            <Avatar user={user} className="sys-avatar nav__me-avatar" />
            <span className="nav__me-id">
              <span className="nav__me-name">
                {user.nickname?.trim() ? user.nickname : `${user.first_name} ${user.last_name}`}
              </span>
              {user.nickname?.trim() && <span className="nav__me-handle">@{user.nickname}</span>}
            </span>
          </Link>
        </div>
      )}
    </header>
  );
}
