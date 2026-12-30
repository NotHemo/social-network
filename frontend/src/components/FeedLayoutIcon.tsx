// Glyphs for the feed's layout switch. Drawn in currentColor, so each one
// takes the button's muted, hover and selected colours without extra CSS.

type Layout = "list" | 2 | 3 | 4;

const SIZE = 16;
const INSET = 1.5;
const GAP = 1.5;

// n equal columns across the icon, the same shape as the grid they pick.
function columns(n: number) {
  const width = (SIZE - INSET * 2 - GAP * (n - 1)) / n;
  return Array.from({ length: n }, (_, i) => (
    <rect
      key={i}
      x={INSET + i * (width + GAP)}
      y={INSET}
      width={width}
      height={SIZE - INSET * 2}
      rx={0.5}
    />
  ));
}

export function FeedLayoutIcon({ layout }: { layout: Layout }) {
  return (
    <svg
      className="feed-mode__icon"
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      {layout === "list" && (
        // Full-width rows: one post per row.
        <>
          <rect x={INSET} y={2} width={SIZE - INSET * 2} height={3} rx={0.5} />
          <rect x={INSET} y={6.5} width={SIZE - INSET * 2} height={3} rx={0.5} />
          <rect x={INSET} y={11} width={SIZE - INSET * 2} height={3} rx={0.5} />
        </>
      )}
      {typeof layout === "number" && columns(layout)}
    </svg>
  );
}
