"use client";

// Auth/session context (Phase 1 shared infra — work distribution.md).
// Wraps the app, resolves the current user via GET /api/auth/me on load,
// and connects/disconnects the shared WebSocket client accordingly.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import { api } from "@/lib/apiClient";
import { wsClient } from "@/lib/wsClient";
// Side effect only: start listening for online status before the socket opens,
// so the snapshot the hub sends at connect is never missed.
import "@/lib/presence";

// Matches the locked "Current User Payload" contract exactly.
export type CurrentUser = {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
  nickname: string | null;
  avatar_path: string | null;
  is_public: boolean;
};

type AuthContextValue = {
  user: CurrentUser | null;
  loading: boolean;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
  // Login/register already get the CurrentUser back in their response body —
  // this lets those pages sync context from that directly instead of
  // firing a redundant GET /api/auth/me right after.
  setUser: (user: CurrentUser) => void;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);

  // Exposed for callers that need to re-sync after an action (e.g. the
  // login/register pages refreshing context after a successful submit).
  // Not called from the mount effect below — see its own inline fetch.
  const refresh = useCallback(async () => {
    try {
      const me = await api.get<CurrentUser>("/api/auth/me");
      setUser(me);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  // Resolve the current user on mount. Inlined (rather than calling
  // `refresh`) with an `ignore` guard per the React docs' data-fetching
  // pattern, so a fast unmount can't land a setState after the fact.
  useEffect(() => {
    let ignore = false;

    api
      .get<CurrentUser>("/api/auth/me")
      .then((me) => {
        if (!ignore) setUser(me);
      })
      .catch(() => {
        if (!ignore) setUser(null);
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });

    return () => {
      ignore = true;
    };
  }, []);

  // Keep the shared WS connection's lifetime tied to being logged in.
  useEffect(() => {
    if (user) {
      // The hub closes with 4401 when the session is gone (expired, or logged
      // out in another tab). Retrying cannot help, so re-check who we are and
      // let the app fall back to the logged-out state.
      wsClient.onAuthFailure(() => {
        void refresh();
      });
      wsClient.connect();
    } else {
      wsClient.disconnect();
    }
  }, [user, refresh]);

  const logout = useCallback(async () => {
    await api.post("/api/auth/logout");
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, refresh, logout, setUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
