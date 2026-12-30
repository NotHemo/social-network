"use client";

// The plain header of the auth screens (log in, register). Signed-in pages
// have the sidebar shell instead; see AppShell.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/context/AuthContext";

export function NavBar() {
  const { user, loading } = useAuth();
  const pathname = usePathname();

  // The design underlines the current section in the nav.
  function navClass(href: string): string {
    return pathname === href ? "is-active" : "";
  }

  return (
    <header className="nav">
      <Link href="/" className="nav__brand">
        {/* Empty on purpose: the sigil is painted as a CSS mask so it takes
            its colour from the palette rather than from the file. */}
        <span className="nav__mark" aria-hidden />
        Monarch Network
      </Link>

      {/* Someone already signed in is on their way to the feed. */}
      {loading || user ? null : (
        <nav className="nav__links nav__account">
          <Link href="/login" className={navClass("/login")}>
            Log in
          </Link>
          <Link href="/register" className={navClass("/register")}>
            Register
          </Link>
        </nav>
      )}
    </header>
  );
}
