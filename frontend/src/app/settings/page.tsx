"use client";

// Site settings: how Monarch Network behaves for you. The theme and the live
// pop-ups are kept in this browser; who may message you is kept by the
// server, because the server is what enforces it.
//
// Your profile itself (name, avatar, public or private) is edited on your
// profile page.

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, ApiError } from "@/lib/apiClient";
import { useAuth } from "@/context/AuthContext";
import { Icon, type IconName } from "@/components/Icon";
import { setPopups, setTheme, useSettings, type ThemeChoice } from "@/lib/settings";

const THEMES: { value: ThemeChoice; label: string; note: string; icon: IconName }[] = [
  { value: "system", label: "System", note: "Follows your device's setting.", icon: "themeSystem" },
  { value: "dark", label: "Dark", note: "The night palette, always.", icon: "themeDark" },
  { value: "light", label: "Light", note: "The day palette, always.", icon: "themeLight" },
];

// Mirrors services.MessagePrivacy* on the Go side.
type MessagePrivacy = "open" | "connected" | "followers" | "friends";

// /api/me/settings — the preferences the server has to enforce.
type ServerSettings = {
  message_privacy: MessagePrivacy;
  read_receipts: boolean;
};

const WHO_MAY_WRITE: { value: MessagePrivacy; label: string; note: string; icon: IconName }[] = [
  { value: "open", label: "Anyone", note: "Any member can write to you.", icon: "privPublic" },
  {
    value: "connected",
    // One direction is enough here; Friends below needs both, which is the
    // difference the wording has to carry.
    label: "Followers or following",
    note: "Either of you follows the other — the site's own rule.",
    icon: "followBack",
  },
  {
    value: "followers",
    label: "Your followers",
    note: "They have to follow you before they can write.",
    icon: "tabFollowers",
  },
  { value: "friends", label: "Friends", note: "You follow each other, both ways.", icon: "privFriends" },
];

export default function SettingsPage() {
  const { user } = useAuth();
  const settings = useSettings();

  // What the server keeps for this account: who may write, and whether the
  // green ticks are shared.
  const [server, setServer] = useState<ServerSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const privacy = server?.message_privacy ?? null;

  // Loaded once; every setState happens in the promise callback, per the
  // project's set-state-in-effect convention.
  useEffect(() => {
    let ignore = false;
    api
      .get<ServerSettings>("/api/me/settings")
      .then((saved) => {
        if (!ignore) setServer(saved);
      })
      .catch(() => {
        if (!ignore) setError("Could not load your message settings. Reload the page to try again.");
      });
    return () => {
      ignore = true;
    };
  }, []);

  // Shown at once, then saved; if the server refuses, the old answer comes
  // back with the reason.
  async function save(change: Partial<ServerSettings>) {
    if (!server) return;
    const previous = server;
    setServer({ ...server, ...change });
    setSaving(true);
    setError(null);
    try {
      setServer(await api.patch<ServerSettings>("/api/me/settings", change));
    } catch (err) {
      setServer(previous);
      setError(err instanceof ApiError ? err.message : "Could not save that. Try again.");
    } finally {
      setSaving(false);
    }
  }

  if (!user) return null;

  return (
    <div className="settings">
      <div className="feed__head">
        <h1>Settings</h1>
        <span className="feed__status">System · your preferences</span>
      </div>

      <section className="panel settings__panel">
        <h2 className="panel__head">Appearance</h2>
        <p className="settings__hint">Choose the palette. System follows your device, and switches when it does.</p>
        {/* Real radios, invisible over the cards: one tab stop, and the arrow
            keys move the choice. */}
        <div className="settings__choices" role="radiogroup" aria-label="Theme">
          {THEMES.map((t) => (
            <label
              key={t.value}
              className={settings.theme === t.value ? "settings__choice is-active" : "settings__choice"}
            >
              <input
                type="radio"
                name="theme"
                value={t.value}
                checked={settings.theme === t.value}
                onChange={() => setTheme(t.value)}
              />
              <Icon name={t.icon} />
              <strong>{t.label}</strong>
              <small>{t.note}</small>
            </label>
          ))}
        </div>
      </section>

      <section className="panel settings__panel">
        <h2 className="panel__head">Messages</h2>
        <p className="settings__hint">
          Who may start writing to you. Conversations you already have stay readable whatever you pick.
        </p>
        <div className="settings__choices settings__choices--wide" role="radiogroup" aria-label="Who can message you">
          {WHO_MAY_WRITE.map((option) => (
            <label
              key={option.value}
              className={privacy === option.value ? "settings__choice is-active" : "settings__choice"}
            >
              <input
                type="radio"
                name="message-privacy"
                value={option.value}
                checked={privacy === option.value}
                onChange={() => save({ message_privacy: option.value })}
                disabled={server === null || saving}
              />
              <Icon name={option.icon} />
              <strong>{option.label}</strong>
              <small>{option.note}</small>
            </label>
          ))}
        </div>
        <label className="settings__switch">
          <span className="settings__switch-text">
            <strong>Read receipts</strong>
            <small>
              Let the other person see when you have read their message, and see when they have read
              yours. Two grey ticks mean delivered; green means read.
            </small>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={server?.read_receipts ?? false}
            onChange={(event) => save({ read_receipts: event.target.checked })}
            disabled={server === null || saving}
          />
          <span className="settings__toggle" aria-hidden />
        </label>
        <p className="settings__hint">
          It takes both of you: if either one turns this off, neither sees the green ticks.
        </p>

        {error ? (
          <p className="sys-error settings__hint">{error}</p>
        ) : (
          <p className="settings__hint">{server === null ? "Loading…" : saving ? "Saving…" : "Saved for your account."}</p>
        )}
      </section>

      <section className="panel settings__panel">
        <h2 className="panel__head">Notifications</h2>
        <label className="settings__switch">
          <span className="settings__switch-text">
            <strong>Notifications</strong>
            <small>Be told as things happen: a new message, a follow request, an invitation.</small>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={settings.popups}
            onChange={(event) => setPopups(event.target.checked)}
          />
          <span className="settings__toggle" aria-hidden />
        </label>
        <p className="settings__hint">
          Turned off, nothing interrupts you. The bell still collects everything that arrives, so
          nothing is lost — you read it when you want to.
        </p>
      </section>

      <section className="panel settings__panel">
        <h2 className="panel__head">Account</h2>
        <dl className="settings__facts">
          <dt>Signed in as</dt>
          <dd>{user.email}</dd>
          <dt>Name</dt>
          <dd>
            {user.first_name} {user.last_name}
            {user.nickname?.trim() && <span className="settings__handle"> · @{user.nickname}</span>}
          </dd>
          <dt>Profile</dt>
          <dd>{user.is_public ? "Public" : "Private"}</dd>
        </dl>
        <p className="settings__hint">
          Your name, nickname, avatar, about text and whether the profile is public are edited on your
          profile. <Link href={`/users/${user.id}`}>Open your profile</Link>
        </p>
      </section>
    </div>
  );
}
