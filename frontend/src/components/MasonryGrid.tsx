"use client";

// Masonry for the feed's column views. Each item goes into whichever column
// is currently shortest, so posts of different heights pack without gaps
// while the newest still read first, left to right.
//
// Kept cheap on purpose: one ResizeObserver measures the real heights, the
// positions are written straight onto the cells as transforms, and nothing
// re-renders React when an image finishes loading or the window resizes.

import { Children, useLayoutEffect, useRef, type ReactNode } from "react";

// Matches .feed-col's gap, so the columns space out like the list does.
export const MASONRY_GAP = 18;
// Narrower than this and a post's header and footer start to crowd.
export const MASONRY_MIN_COLUMN = 280;

// How many columns of at least `min` width fit across `width`. Posts keep
// the default; a page with smaller cards (the group registry) passes its own.
export function columnsThatFit(width: number, min: number = MASONRY_MIN_COLUMN): number {
  return Math.max(1, Math.floor((width + MASONRY_GAP) / (min + MASONRY_GAP)));
}

type Props = {
  // The most columns to use; fewer are used when they would not fit.
  columns: number;
  // The narrowest a column may get before one is dropped.
  minColumn?: number;
  children: ReactNode;
};

export function MasonryGrid({ columns, minColumn = MASONRY_MIN_COLUMN, children }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const items = Children.toArray(children);
  // Re-attach observers only when the set of items changes, not on every
  // render of the page around it.
  const itemKeys = items.map((item) => (item as { key?: unknown }).key).join(",");

  useLayoutEffect(() => {
    const grid = ref.current;
    if (!grid) return;

    let frame = 0;
    let placedWidth = -1;
    const placedHeights = new WeakMap<Element, number>();

    function layout() {
      frame = 0;
      // Fractional sizes, the same units ResizeObserver reports below, so a
      // rounding difference never looks like a change.
      const width = grid!.getBoundingClientRect().width;
      const cols = Math.min(columns, columnsThatFit(width, minColumn));
      const columnWidth = (width - MASONRY_GAP * (cols - 1)) / cols;
      grid!.style.setProperty("--masonry-cols", String(cols));

      const cells = Array.from(grid!.children) as HTMLElement[];
      // Every read before any write, so the browser lays out once per pass.
      const sizes = cells.map((cell) => cell.getBoundingClientRect().height);
      const bottoms = new Array<number>(cols).fill(0);
      cells.forEach((cell, i) => {
        let column = 0;
        for (let c = 1; c < cols; c++) if (bottoms[c] < bottoms[column]) column = c;
        cell.style.transform = `translate(${column * (columnWidth + MASONRY_GAP)}px, ${bottoms[column]}px)`;
        bottoms[column] += sizes[i] + MASONRY_GAP;
        placedHeights.set(cell, sizes[i]);
      });
      grid!.style.height = `${Math.max(0, Math.max(...bottoms) - MASONRY_GAP)}px`;
      placedWidth = width;
    }

    const observer = new ResizeObserver((entries) => {
      // The grid's height is set by layout() itself, and observing starts
      // with a report of every size already placed; neither needs a new pass.
      const changed = entries.some((entry) =>
        entry.target === grid
          ? Math.abs(entry.contentRect.width - placedWidth) > 0.5
          : Math.abs(entry.contentRect.height - (placedHeights.get(entry.target) ?? -1)) > 0.5,
      );
      if (changed && !frame) frame = requestAnimationFrame(layout);
    });

    // Placed before the first paint, so cards never flash stacked at the top.
    layout();
    observer.observe(grid);
    for (const cell of Array.from(grid.children)) observer.observe(cell);
    // Animate later moves (an image loading, a resize), not the first placement.
    const settle = requestAnimationFrame(() => grid.setAttribute("data-placed", ""));

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      cancelAnimationFrame(settle);
    };
  }, [columns, minColumn, itemKeys]);

  return (
    <div ref={ref} className="masonry">
      {items.map((item, i) => (
        <div key={(item as { key?: string }).key ?? i} className="masonry__cell">
          {item}
        </div>
      ))}
    </div>
  );
}
