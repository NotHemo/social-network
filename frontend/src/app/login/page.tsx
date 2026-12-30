"use client";

import { useEffect, useState, type FormEvent, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

import { api, ApiError } from "@/lib/apiClient";
import { useAuth, type CurrentUser } from "@/context/AuthContext";
import { AuthAside } from "@/components/AuthAside";

export default function LoginPage() {
  const router = useRouter();
  const { user, loading, setUser } = useAuth();

  useEffect(() => {
    if (!loading && user) router.replace("/");
  }, [loading, user, router]);

  // One field for either; the server works out which one was typed.
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Enter submits from either field. Browsers do this on their own, but only
  // at the keypress step, which extensions such as Grammarly and password
  // managers can cancel, leaving Enter doing nothing. Keydown comes first, so
  // submitting here always works, and preventDefault stops the browser's own
  // submit from running as well, so it still fires once.
  function submitOnEnter(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (!e.repeat) e.currentTarget.form?.requestSubmit();
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const user = await api.post<CurrentUser>("/api/auth/login", { login, password });
      setUser(user);
      router.push("/");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-split">
      <AuthAside />

      <form className="auth-form" onSubmit={handleSubmit}>
        <span className="auth-form__corners" aria-hidden="true" />

        <div className="auth-form__inner">
          <div className="auth-form__head">
            <div className="auth-form__banner">
              <h1>Login</h1>
            </div>
            <p className="auth-form__status">
              <span className="auth-form__status-dot" />
              System &middot; session start
            </p>
          </div>

          {error && <p className="auth-form__error">{error}</p>}

          <div className="auth-form__panel">
            <label>
              <span>
                <span className="auth-form__tick" />
                Email or nickname
              </span>
              <input
                className="auth-form__ident"
                type="text"
                required
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={254}
                placeholder="you@example.com or nickname"
                value={login}
                onChange={(e) => setLogin(e.target.value)}
                onKeyDown={submitOnEnter}
              />
            </label>

            <label>
              <span>
                <span className="auth-form__tick" />
                Password
                <button
                  type="button"
                  className="auth-form__reveal"
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </span>
              <input
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={submitOnEnter}
              />
            </label>
          </div>

          <button type="submit" disabled={submitting}>
            {submitting ? "Connecting…" : "Enter"}
          </button>

          <p className="auth-form__switch">
            New here? <Link href="/register">Register</Link>
          </p>
        </div>
      </form>
    </div>
  );
}
