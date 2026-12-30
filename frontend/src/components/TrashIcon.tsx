// The delete glyph shared by posts and comments. Drawn in currentColor, so it
// takes its button's muted, hover and danger colours.
export function TrashIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M2.5 4h11" />
      <path d="M6 4V2.5h4V4" />
      <path d="M4 4l.75 9.5h6.5L12 4" />
      <path d="M6.75 6.75v4M9.25 6.75v4" />
    </svg>
  );
}
