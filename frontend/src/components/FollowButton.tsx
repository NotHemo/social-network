"use client";

// Follow/unfollow button. One button covers three states because the
// backend's DELETE /follow also withdraws a pending request see
// UserHandlers.Unfollow's comment on the Go side. Unfollowing and removing a
// follower ask first, as the lists on your own profile do: neither is always
// one click to undo (a private profile has to accept you again).

import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/apiClient";
import type { ViewerState } from "@/types/social";
import { Icon, type IconName } from "@/components/Icon";

type Props = {
  userID: number;
  viewerState: ViewerState;
  onChange?: (next: ViewerState) => void;
  // Overrides the "none" label. The profile page uses it to say
  // "Request access" on a sealed profile, where "Follow" undersells
  // what the click actually asks for.
  followLabel?: string;
  // They already follow you, so the offer reads "Follow back".
  followsYou?: boolean;
  // Offer "Remove follower" when you follow each other. Off by default: it
  // needs room for a second button, which the profile page has.
  allowRemoveFollower?: boolean;
  onFollowerRemoved?: () => void;
};

const LABEL: Record<Exclude<ViewerState, "self">, string> = {
  none: "Follow",
  requested: "Requested",
  following: "Following",
};

// A glyph per state: person-plus, a clock for the wait, a tick for done.
const ICON: Record<Exclude<ViewerState, "self">, IconName> = {
  none: "followAdd",
  requested: "followPending",
  following: "followDone",
};

type Ask = "unfollow" | "remove";

const ASK: Record<Ask, { question: string; yes: string }> = {
  unfollow: { question: "Unfollow?", yes: "Unfollow" },
  remove: { question: "Remove follower?", yes: "Remove" },
};

export function FollowButton({
  userID,
  viewerState,
  onChange,
  followLabel,
  followsYou,
  allowRemoveFollower,
  onFollowerRemoved,
}: Props) {
  const [state, setState] = useState<ViewerState>(viewerState);
  const [theyFollowYou, setTheyFollowYou] = useState(Boolean(followsYou));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<Ask | null>(null);
  const followRef = useRef<HTMLButtonElement>(null);
  const removeRef = useRef<HTMLButtonElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const askedRef = useRef<Ask | null>(null);

  // The question takes focus on its safe answer, Keep, and gives it back to
  // the button it came from when it closes.
  useEffect(() => {
    if (asking) keepRef.current?.focus();
    else if (askedRef.current === "unfollow") followRef.current?.focus();
    else if (askedRef.current === "remove") removeRef.current?.focus();
    askedRef.current = asking;
  }, [asking]);

  if (state === "self") return null;

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      if (state === "none") {
        const res = await api.post<{ viewer_state: "following" | "requested" }>(
          `/api/users/${userID}/follow`
        );
        setState(res.viewer_state);
        onChange?.(res.viewer_state);
      } else {
        await api.delete(`/api/users/${userID}/follow`);
        setState("none");
        onChange?.("none");
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  async function removeFollower() {
    setBusy(true);
    setError(null);
    try {
      await api.delete(`/api/users/${userID}/follower`);
      setTheyFollowYou(false);
      onFollowerRemoved?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  async function answer() {
    if (asking === "unfollow") await toggle();
    else if (asking === "remove") await removeFollower();
    setAsking(null);
  }

  const mutual = state === "following" && theyFollowYou;

  if (asking) {
    return (
      <div className="follow-button">
        <div
          className="follow-button__confirm"
          role="group"
          aria-label={ASK[asking].question}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !busy) setAsking(null);
          }}
        >
          <span className="post__delete-ask">{ASK[asking].question}</span>
          <span className="follow-button__confirm-actions">
            <button type="button" className="post__delete post__delete--yes" onClick={answer} disabled={busy}>
              {busy ? "…" : ASK[asking].yes}
            </button>
            <button
              ref={keepRef}
              type="button"
              className="post__delete post__delete--keep"
              onClick={() => setAsking(null)}
              disabled={busy}
            >
              Keep
            </button>
          </span>
        </div>
      </div>
    );
  }

  const face: { icon: IconName; text: string } =
    state === "none" && theyFollowYou
      ? { icon: "followBack", text: "Follow back" }
      : state === "none" && followLabel
        ? { icon: "followAdd", text: followLabel }
        : { icon: ICON[state], text: LABEL[state] };

  return (
    <div className="follow-button">
      <button
        ref={followRef}
        type="button"
        className={`follow-button__btn follow-button__btn--${state}`}
        onClick={state === "following" ? () => setAsking("unfollow") : toggle}
        disabled={busy}
      >
        {busy ? (
          "…"
        ) : (
          <>
            <Icon name={face.icon} />
            {face.text}
          </>
        )}
      </button>
      {/* "Following" already stops you following them; this is the other
          direction, for when you follow each other. */}
      {allowRemoveFollower && mutual && (
        <button
          ref={removeRef}
          type="button"
          className="follow-button__btn follow-button__btn--remove"
          onClick={() => setAsking("remove")}
          disabled={busy}
        >
          <Icon name="followRemove" />
          Remove follower
        </button>
      )}
      {error && <span className="follow-button__error">{error}</span>}
    </div>
  );
}
