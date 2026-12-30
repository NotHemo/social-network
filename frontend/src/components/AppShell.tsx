"use client";

// The frame around every signed-in page: the sidebar on the left, the top
// bar with search and the bell, and the page under it. The auth screens keep
// their own plain header instead. Everything that must run for as long as
// someone is signed in, whichever page they are on, starts here.

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { AuthGate, isPublicRoute } from "@/components/AuthGate";
import { NavBar } from "@/components/NavBar";
import { Sidebar } from "@/components/Sidebar";
import { TopBar } from "@/components/TopBar";
import { NotificationToasts } from "@/components/NotificationToasts";
import { startNotifications, stopNotifications } from "@/lib/notifications";
import { startUnreadMessages, stopUnreadMessages } from "@/lib/unreadMessages";

export function AppShell({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const pathname = usePathname();
  const userID = user?.id;

  // The notification and unread-message stores live for the whole session:
  // the sidebar counts, the bell and the live banners all read them.
  useEffect(() => {
    if (!userID) return;
    startNotifications(userID);
    startUnreadMessages(userID);
    return () => {
      stopNotifications();
      stopUnreadMessages();
    };
  }, [userID]);

  // On a phone the sidebar slides in over the page. It remembers which page
  // it was opened on, so moving to another page closes it without an effect.
  const [menu, setMenu] = useState({ path: pathname, open: false });
  // A page change closes it for good: otherwise coming back to the page it
  // was opened on (Back, or signing in again) would find it open.
  if (menu.open && menu.path !== pathname) setMenu({ path: pathname, open: false });
  const menuOpen = menu.open && menu.path === pathname;
  const closeMenu = () => setMenu({ path: pathname, open: false });

  useEffect(() => {
    if (!menuOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setMenu({ path: pathname, open: false });
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen, pathname]);

  if (isPublicRoute(pathname)) {
    return (
      <>
        <NavBar />
        <main className="main main--sys">
          <AuthGate>{children}</AuthGate>
        </main>
      </>
    );
  }

  return (
    <div className={menuOpen ? "shell is-menu-open" : "shell"}>
      <Sidebar onNavigate={closeMenu} />
      <button type="button" className="shell__scrim" aria-label="Close the menu" onClick={closeMenu} />

      <div className="shell__body">
        <TopBar onMenu={() => setMenu({ path: pathname, open: true })} />
        {/* main--sys paints the cracked-ice aura behind the content area
            (see globals.css). It sits on <main>, so it backs every page. */}
        <main className="main main--sys shell__main">
          <AuthGate>{children}</AuthGate>
        </main>
      </div>

      {/* Live banners for new notifications and messages. */}
      <NotificationToasts />
    </div>
  );
}
