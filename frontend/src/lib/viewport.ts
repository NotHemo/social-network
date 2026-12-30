"use client";

// The window's height as a store, so a component can lay itself out to the
// screen it is actually on — phone, tablet, desktop — and follow a resize, a
// rotation or a zoom without setState in an effect body.

import { useSyncExternalStore } from "react";

function subscribe(listener: () => void): () => void {
  window.addEventListener("resize", listener);
  window.addEventListener("orientationchange", listener);
  return () => {
    window.removeEventListener("resize", listener);
    window.removeEventListener("orientationchange", listener);
  };
}

// Rounded, so a fractional change (zoom, a scrollbar appearing) does not
// wake every subscriber.
function height(): number {
  return Math.round(window.innerHeight);
}

export function useViewportHeight(): number {
  // 0 on the server; nothing that uses this draws before hydration.
  return useSyncExternalStore(subscribe, height, () => 0);
}
