"use client";

import { useState } from "react";

// A curated grid rather than a library — this project's chat only needs a
// quick pick, not full skin-tone/search/recent support.
const EMOJI = [
  "😀", "😂", "🥰", "😎", "🤔", "😢", "😡", "👍", "👎", "🙏",
  "🎉", "🔥", "❤️", "💯", "😴", "😱", "🥳", "😅", "🤝", "👀",
  "🙌", "👋", "😬", "🤷", "😇", "🤦", "😭", "🫡", "🤩", "🥲",
  "😏", "🤗", "😆", "🙄", "😷", "👏", "💪", "✨", "☕", "🍕",
] as const;

export function EmojiPicker({ onSelect }: { onSelect: (emoji: string) => void }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="emoji-picker">
      <button
        type="button"
        className="emoji-picker__toggle"
        aria-label="Add emoji"
        onClick={() => setOpen((o) => !o)}
      >
        🙂
      </button>
      {open && (
        <div className="emoji-picker__grid">
          {EMOJI.map((emoji) => (
            <button
              key={emoji}
              type="button"
              className="emoji-picker__option"
              onClick={() => {
                onSelect(emoji);
                setOpen(false);
              }}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
