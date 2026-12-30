// Small line icons that tell kinds of notification apart at a glance. They
// sit on the corner of the sender's avatar in the bell, the live banners and
// the notifications page.

import type { NotificationKind } from "@/lib/describeNotification";

export type GlyphKind = NotificationKind | "message" | "bell";

const PATHS: Record<GlyphKind, string[]> = {
  // Person with a plus.
  follow: ["M6 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z", "M1.75 13.5c.4-2.4 2.1-3.75 4.25-3.75s3.85 1.35 4.25 3.75", "M12.5 5v4M10.5 7h4"],
  // Tick.
  accepted: ["M3 8.5 6.5 12 13 4.5"],
  // Envelope.
  invite: ["M2 4h12v8.5H2Z", "m2 4.5 6 4.5 6-4.5"],
  // Door with an arrow going in.
  join: ["M9.5 2.5h4v11h-4", "M2 8h8", "M7.5 5.5 10 8l-2.5 2.5"],
  // Calendar.
  event: ["M2.5 3.5h11v10h-11Z", "M2.5 6.5h11", "M5.5 2v3M10.5 2v3"],
  // The post card's own up and down vote arrows.
  like: ["M8 3.1 13.2 8.8H10.3V12.9H5.7V8.8H2.8Z"],
  dislike: ["M8 12.9 2.8 7.2H5.7V3.1H10.3V7.2H13.2Z"],
  // Speech bubble.
  message: ["M2 3h12v8H7l-3 2.5V11H2Z"],
  // Speech bubble with lines of text in it.
  comment: ["M2 3h12v8H7l-3 2.5V11H2Z", "M5 6h6M5 8.5h4"],
  bell: ["M8 1.75V3", "M4 11.5V7a4 4 0 0 1 8 0v4.5L13.25 13H2.75Z", "M6.5 13.5a1.5 1.5 0 0 0 3 0"],
  other: ["M8 1.75V3", "M4 11.5V7a4 4 0 0 1 8 0v4.5L13.25 13H2.75Z", "M6.5 13.5a1.5 1.5 0 0 0 3 0"],
};

export function NotificationGlyph({ kind, className = "" }: { kind: GlyphKind; className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[kind].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
