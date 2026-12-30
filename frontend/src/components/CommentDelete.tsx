"use client";

// Delete control for a comment, shown only to the comment's author. Two steps,
// like posts, so one stray click cannot delete it.

import { useState } from "react";
import { api, ApiError } from "@/lib/apiClient";
import { TrashIcon } from "@/components/TrashIcon";

export function CommentDelete({ commentID, onDeleted }: { commentID: number; onDeleted: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function deleteComment() {
    setDeleting(true);
    setError(null);
    try {
      await api.delete(`/api/comments/${commentID}`);
      onDeleted();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete the comment. Try again.");
      setDeleting(false);
    }
  }

  if (!confirming) {
    return (
      <button
        type="button"
        className="post__trash comment-delete__trash"
        onClick={() => setConfirming(true)}
        aria-label="Delete comment"
        title="Delete comment"
      >
        <TrashIcon />
      </button>
    );
  }

  return (
    <span className="comment-delete__confirm" role="group" aria-label="Confirm deleting this comment">
      <span className="post__delete-ask">Delete?</span>
      <button
        type="button"
        className="post__delete post__delete--yes"
        onClick={deleteComment}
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
      {error && <span className="post__delete-error">{error}</span>}
    </span>
  );
}
