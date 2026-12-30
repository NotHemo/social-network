"use client";

// The left sidebar: the brand, one entry per section with the unread counts
// for Messages and Notifications, and who is signed in with Log out. On a
// tablet it narrows to icons; on a phone it slides in from the edge.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { Avatar } from "@/components/Avatar";
import { Icon, type IconName } from "@/components/Icon";
import { useNotifications } from "@/lib/notifications";
import { useUnreadMessages } from "@/lib/unreadMessages";
import { displayName } from "@/lib/userDisplay";

type Section = {
  href: string;
  label: string;
  icon: IconName;
  active: boolean;
  count?: number;
};

export function Sidebar({ onNavigate }: { onNavigate: () => void }) {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const { items: notifications } = useNotifications();
  const { threads } = useUnreadMessages();

  const unreadNotifications = notifications.filter((n) => !n.is_read).length;
  const unreadMessages = threads.reduce((total, t) => total + t.count, 0);

  const sections: Section[] = user
    ? [
        { href: "/", label: "Home", icon: "navHome", active: pathname === "/" || pathname.startsWith("/posts/") },
        { href: `/users/${user.id}`, label: "Profile", icon: "navProfile", active: pathname === `/users/${user.id}` },
        { href: "/groups", label: "Groups", icon: "navGroups", active: pathname.startsWith("/groups") },
        {
          href: "/messages",
          label: "Messages",
          icon: "navMessages",
          active: pathname.startsWith("/messages"),
          count: unreadMessages,
        },
        {
          href: "/notifications",
          label: "Notifications",
          icon: "navNotifications",
          active: pathname === "/notifications",
          count: unreadNotifications,
        },
        { href: "/settings", label: "Settings", icon: "navSettings", active: pathname === "/settings" },
      ]
    : [];

  return (
    <aside className="side" aria-label="Sections">
      <Link href="/" className="side__brand" onClick={onNavigate}>
        {/* Empty on purpose: the sigil is painted as a CSS mask so it takes
            its colour from the palette rather than from the file. */}
        <span className="nav__mark" aria-hidden />
        <span className="side__wordmark">Monarch Network</span>
      </Link>

      <nav className="side__nav">
        {sections.map((s) => (
          <Link
            key={s.href}
            href={s.href}
            className={s.active ? "side__link is-active" : "side__link"}
            aria-current={s.active ? "page" : undefined}
            title={s.label}
            onClick={onNavigate}
          >
            <Icon name={s.icon} className="side__icon" />
            <span className="side__label">{s.label}</span>
            {s.count ? (
              <span className="side__count" aria-label={`${s.count} unread`}>
                {s.count > 99 ? "99+" : s.count}
              </span>
            ) : null}
          </Link>
        ))}
      </nav>

      {user && (
        <div className="side__me">
          <Link href={`/users/${user.id}`} className="side__me-link" title="Your profile" onClick={onNavigate}>
            <Avatar user={user} className="sys-avatar side__me-avatar" />
            <span className="side__me-id">
              <span className="side__me-name">{displayName(user)}</span>
              {user.nickname?.trim() && <span className="side__me-handle">@{user.nickname}</span>}
            </span>
          </Link>
          <button
            type="button"
            className="side__logout"
            title="Log out"
            onClick={() => {
              onNavigate();
              logout();
            }}
          >
            <Icon name="logout" className="side__icon" />
            <span className="side__label">Log out</span>
          </button>
        </div>
      )}
    </aside>
  );
}
