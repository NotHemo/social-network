"use client";

import { useState } from "react";
import Link from "next/link";
import { api, ApiError, resolveUploadUrl } from "@/lib/apiClient";
import { useAuth } from "@/context/AuthContext";
import { TrashIcon } from "@/components/TrashIcon";
import { CATEGORY_ICON, Icon, type IconName } from "@/components/Icon";
import type { Post } from "@/types/social";
import { Avatar } from "@/components/Avatar";
import { displayName } from "@/lib/userDisplay";

const PRIVACY_LABEL: Record<Post["privacy"], string> = {
  public: "Public",
  almost_private: "Followers",
  friends: "Friends",
  private: "Private",
};

const PRIVACY_ICON: Record<Post["privacy"], IconName> = {
  public: "privPublic",
  almost_private: "privFollowers",
  friends: "privFriends",
  private: "privPrivate",
};

const PRIVACY_CLASS: Record<Post["privacy"], string> = {
  public: "",
  almost_private: "post__privacy--followers",
  friends: "post__privacy--friends",
  private: "post__privacy--private",
};

// dd/mm/yyyy · hh:mm, on its own line under the name.
function stamp(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  return `${date} · ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// One post's up/down control, Reddit style: the arrows sit either side of the
// score, clicking the arrow you already chose takes the vote back, and the
// other arrow flips it.
//
// It keeps the count locally so a click answers immediately rather than after
// the round trip, and PostCard re-keys it on the server's numbers, so a page
// that refetches replaces this copy instead of leaving a stale one on screen.
function VoteControl({ post }: { post: Post }) {
  const [score, setScore] = useState(post.score);
  const [mine, setMine] = useState(post.viewer_vote);
  const [busy, setBusy] = useState(false);

  async function cast(value: 1 | -1) {
    if (busy) return;
    const next = mine === value ? 0 : value;
    const previous = { score, mine };

    // Applied first, reconciled after: the arrow reacts to the click, and the
    // server's answer is what stays.
    setMine(next);
    setScore(score - mine + next);
    setBusy(true);
    try {
      const updated = await api.post<Post>(`/api/posts/${post.id}/vote`, { value: next });
      setScore(updated.score);
      setMine(updated.viewer_vote);
    } catch {
      // Put the numbers back rather than leaving a vote that never landed.
      setScore(previous.score);
      setMine(previous.mine);
    } finally {
      setBusy(false);
    }
  }

  const tone = mine === 1 ? " is-up" : mine === -1 ? " is-down" : "";
  return (
    <span className="vote" role="group" aria-label="Vote on this post">
      <button
        type="button"
        className={`vote__btn${mine === 1 ? " is-on" : ""}`}
        onClick={() => cast(1)}
        aria-pressed={mine === 1}
        aria-label={mine === 1 ? "Remove your upvote" : "Upvote"}
        title={mine === 1 ? "Remove your upvote" : "Upvote"}
      >
        <Icon name="voteUp" />
      </button>
      <span className={`vote__score${tone}`} aria-live="polite">
        {score}
      </span>
      <button
        type="button"
        className={`vote__btn${mine === -1 ? " is-on" : ""}`}
        onClick={() => cast(-1)}
        aria-pressed={mine === -1}
        aria-label={mine === -1 ? "Remove your downvote" : "Downvote"}
        title={mine === -1 ? "Remove your downvote" : "Downvote"}
      >
        <Icon name="voteDown" />
      </button>
    </span>
  );
}

type Props = {
  post: Post;
  // When given, the comment count opens the thread drawer in place. Without
  // it (e.g. on the profile page) it stays a plain link to the post's page.
  onOpenComments?: (post: Post) => void;
  // Given by pages that can drop the post from their list. The author then
  // sees a Delete button; nobody else ever does.
  onDeleted?: (post: Post) => void;
  // The post's own page lists the comments beside the card, so the count
  // would only link back to the same page.
  hideComments?: boolean;
};

export function PostCard({ post, onOpenComments, onDeleted, hideComments }: Props) {
  const { user } = useAuth();
  const canDelete = Boolean(onDeleted) && user?.id === post.author.id;
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function deletePost() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.delete(`/api/posts/${post.id}`);
      onDeleted?.(post);
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : "Could not delete the post. Try again.");
      setDeleting(false);
    }
  }

  const label = `${post.comment_count} comment${post.comment_count === 1 ? "" : "s"}`;
  const hasImage = Boolean(post.image_path);

  return (
    <article className="post">
      <div className="post__head">
        <Avatar user={post.author} className="sys-avatar post__avatar" />
        <span className="post__who">
          <Link href={`/users/${post.author.id}`} className="post__author">
            {displayName(post.author)}
          </Link>
          <span className="post__stamp">{stamp(post.created_at)}</span>
        </span>
        {/* Badge and delete share a corner, so the button takes the badge's height. */}
        <span className="post__corner">
        {!post.group_id && (
          <span className={`post__privacy ${PRIVACY_CLASS[post.privacy]}`.trim()}>
            <Icon name={PRIVACY_ICON[post.privacy]} />
            {PRIVACY_LABEL[post.privacy]}
          </span>
        )}
        {canDelete && (
          <button
            type="button"
            className={confirming ? "post__trash is-armed" : "post__trash"}
            onClick={() => setConfirming((open) => !open)}
            disabled={deleting}
            aria-label="Delete post"
            aria-expanded={confirming}
            title="Delete post"
          >
            <TrashIcon />
          </button>
        )}
        </span>
      </div>

      {/* A second step, so one stray click cannot delete a post. */}
      {confirming && (
        <div className="post__confirm" role="group" aria-label="Confirm deleting this post">
          <span className="post__delete-ask">Delete this post?</span>
          <button
            type="button"
            className="post__delete post__delete--yes"
            onClick={deletePost}
            disabled={deleting}
          >
            {deleting ? "Deleting…" : "Delete"}
          </button>
          <button
            type="button"
            className="post__delete post__delete--keep"
            onClick={() => setConfirming(false)}
            disabled={deleting}
          >
            Keep
          </button>
          {deleteError && <p className="post__delete-error">{deleteError}</p>}
        </div>
      )}

      {/* A titled post leads with the title and keeps its description as body
          copy. An older post without a title keeps the old look: text with an
          image stays quiet, text-only gets the framed, larger treatment so the
          card has a subject instead of a caption floating in empty space. */}
      {post.title ? (
        <>
          <h3 className="post__title">
            <Link href={`/posts/${post.id}`}>{post.title}</Link>
          </h3>
          {post.content && <p className="post__text post__text--desc">{post.content}</p>}
        </>
      ) : (
        <p className={hasImage ? "post__text" : "post__text post__text--solo"}>{post.content}</p>
      )}

      {post.image_path && (
        // backend-served /uploads path, not something next/image should optimize.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={resolveUploadUrl(post.image_path)} alt="" className="post__image" />
      )}

      <div className={hasImage || post.title ? "post__foot" : "post__foot post__foot--tight"}>
        {/* Keyed on the server's numbers: the control owns its copy while you
            click, and a refetched post hands it a fresh one. */}
        <VoteControl key={`${post.id}:${post.score}:${post.viewer_vote}`} post={post} />
        {hideComments ? null : onOpenComments ? (
          <button type="button" className="post__comments" onClick={() => onOpenComments(post)}>
            <Icon name="comment" />
            {label}
          </button>
        ) : (
          <Link href={`/posts/${post.id}`} className="post__comments">
            <Icon name="comment" />
            {label}
          </Link>
        )}
        <span className="sys-tag sys-tag--category post__category">
          <Icon name={CATEGORY_ICON[post.category] ?? "catGeneral"} />
          {post.category}
        </span>
      </div>
    </article>
  );
}
