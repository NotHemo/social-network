"use client";

// One guard for the whole app: anything that is not an auth screen requires
// a session. Doing it here rather than per page means a new route is
// protected by default instead of by remembering to add a redirect.

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";

const PUBLIC_ROUTES = new Set(["/login", "/register"]);

// The auth screens: no session needed, and no app shell around them.
export function isPublicRoute(pathname: string): boolean {
  return PUBLIC_ROUTES.has(pathname);
}

export function AuthGate({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  const isPublic = isPublicRoute(pathname);

  useEffect(() => {
    // replace(), not push(), so Back does not bounce off the guard.
    if (!loading && !user && !isPublic) router.replace("/login");
  }, [loading, user, isPublic, router]);

  // Render nothing while the session is still resolving, and nothing for a
  // signed-out visitor on a private route — the effect is redirecting them.
  if (loading) return null;
  if (!user && !isPublic) return null;

  return <>{children}</>;
}
