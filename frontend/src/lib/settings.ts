"use client";

// Site preferences, kept in this browser: the colour theme and whether live
// pop-ups show. The theme is applied as data-theme on <html>; a tiny script
// in the root layout sets it before the first paint from the same key, so a
// dark page never flashes light while React loads.

import { useSyncExternalStore } from "react";

export type ThemeChoice = "system" | "dark" | "light";

export type Settings = {
  theme: ThemeChoice;
  popups: boolean;
};

const THEME_KEY = "theme";
const POPUPS_KEY = "popups";
const DEFAULTS: Settings = { theme: "system", popups: true };

let settings: Settings = DEFAULTS;
let loaded = false;
const listeners = new Set<() => void>();

function isTheme(value: unknown): value is ThemeChoice {
  return value === "system" || value === "dark" || value === "light";
}

// Storage can be unavailable (private window, blocked site data), so every
// read and write is guarded and the defaults stand in.
function read(): Settings {
  try {
    const theme = localStorage.getItem(THEME_KEY);
    return {
      theme: isTheme(theme) ? theme : "system",
      popups: localStorage.getItem(POPUPS_KEY) !== "off",
    };
  } catch {
    return DEFAULTS;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Kept for this page only.
  }
}

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  settings = read();
}

function publish(next: Settings) {
  settings = next;
  listeners.forEach((listener) => listener());
}

export function resolveTheme(choice: ThemeChoice): "dark" | "light" {
  if (choice !== "system") return choice;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyTheme(choice: ThemeChoice) {
  document.documentElement.dataset.theme = resolveTheme(choice);
}

export function setTheme(theme: ThemeChoice) {
  load();
  write(THEME_KEY, theme === "system" ? null : theme);
  applyTheme(theme);
  publish({ ...settings, theme });
}

export function setPopups(popups: boolean) {
  load();
  write(POPUPS_KEY, popups ? null : "off");
  publish({ ...settings, popups });
}

export function getSettings(): Settings {
  load();
  return settings;
}

if (typeof window !== "undefined") {
  // "System" follows the device: when the device switches, so does the page.
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    load();
    if (settings.theme === "system") applyTheme("system");
  });
  // A choice made in another tab reaches this one too (a null key is the
  // whole storage being cleared).
  window.addEventListener("storage", (event) => {
    if (event.key !== null && event.key !== THEME_KEY && event.key !== POPUPS_KEY) return;
    loaded = true;
    const next = read();
    applyTheme(next.theme);
    publish(next);
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSettings(): Settings {
  return useSyncExternalStore(subscribe, getSettings, () => DEFAULTS);
}
