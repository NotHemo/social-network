"use client";

// Thread drawer over the feed. Opened by a post's comment count; the
// standalone /posts/{id} page is still the source of truth for deep links
// and refreshes, so nothing here changes the URL.

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/apiClient";
import { Icon } from "@/components/Icon";
import { CommentForm, CommentRows } from "@/components/CommentThread";
import { displayName } from "@/lib/userDisplay";
import type { Comment, Post } from "@/types/social";

function time(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

type Props = {
  post: Post;
  onClose: () => void;
  // Lets the feed keep the card's comment count in step with the thread.
  onCommented: (postID: number) => void;
  onCommentDeleted: (postID: number) => void;
  // On the feed the drawer covers the feed pane it sits in. Pages without such
  // a pane (profile, group) pin it to the window below the nav instead.
  fixed?: boolean;
};

export function CommentDrawer({ post, onClose, onCommented, onCommentDeleted, fixed }: Props) {
  const [comments, setComments] = useState<Comment[] | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let ignore = false;
    api
      .get<Comment[]>(`/api/posts/${post.id}/comments`)
      .then((list) => {
        if (!ignore) setComments(list);
      })
      .catch(() => {
        if (!ignore) setComments([]);
      });
    return () => {
      ignore = true;
    };
  }, [post.id]);

  // Always the latest onClose, without re-running the effect below: parents
  // pass a fresh arrow each render, and re-running it pulled focus back to
  // the close button every time the page re-rendered (e.g. after commenting).
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Escape closes, and focus starts on the close button so the drawer is
  // reachable without a mouse.
  useEffect(() => {
    closeRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onCloseRef.current();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const total = comments?.length ?? post.comment_count;

  return (
    <>
      <button
        type="button"
        className={fixed ? "drawer__scrim drawer__scrim--fixed" : "drawer__scrim"}
        aria-label="Close thread"
        onClick={onClose}
      />
      <aside className={fixed ? "drawer drawer--fixed" : "drawer"} aria-label="Comment thread">
        <div className="drawer__inner">

          <div className="drawer__head">
            <h2>Thread</h2>
            <span className="drawer__route">/posts/{post.id}</span>
            <button
              ref={closeRef}
              type="button"
              className="drawer__close"
              aria-label="Close thread"
              onClick={onClose}
            >
              <Icon name="close" />
            </button>
          </div>

          <div className="drawer__source">
            <span className="drawer__source-meta">
              {displayName(post.author)} · {time(post.created_at)}
            </span>
            {post.title && <span className="drawer__source-title">{post.title}</span>}
            {post.content && <span className="drawer__source-text">{post.content}</span>}
          </div>

          <div className="drawer__list">
            <div className="drawer__list-head">
              {total} {total === 1 ? "comment" : "comments"}
            </div>

            {comments === null ? (
              <p className="composer-sys__note">Loading thread…</p>
            ) : comments.length === 0 ? (
              <p className="composer-sys__note">No replies yet. Open the thread.</p>
            ) : (
              <CommentRows
                comments={comments}
                postAuthorID={post.author.id}
                onDeleted={(commentID) => {
                  setComments((prev) => (prev ?? []).filter((x) => x.id !== commentID));
                  onCommentDeleted(post.id);
                }}
              />
            )}
          </div>

          <CommentForm
            postID={post.id}
            onCreated={(created) => {
              setComments((prev) => [...(prev ?? []), created]);
              onCommented(post.id);
            }}
          />
        </div>
      </aside>
    </>
  );
}
