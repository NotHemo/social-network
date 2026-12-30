"use client";

// A post's comments and the box for writing one, shared by the comment drawer
// over the feed and the post's own page, so both look and behave the same.

import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { api, ApiError, resolveUploadUrl } from "@/lib/apiClient";
import { Avatar } from "@/components/Avatar";
import { CommentDelete } from "@/components/CommentDelete";
import { useAuth } from "@/context/AuthContext";
import { displayName } from "@/lib/userDisplay";
import type { Comment } from "@/types/social";

function time(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function CommentRows({
  comments,
  postAuthorID,
  onDeleted,
}: {
  comments: Comment[];
  postAuthorID: number;
  onDeleted: (commentID: number) => void;
}) {
  const { user } = useAuth();

  return (
    <ul className="drawer__comments">
      {comments.map((c) => (
        <li key={c.id} className="comment-row">
          <Avatar user={c.author} className="sys-avatar sys-avatar--quiet" />
          <span className="comment-row__body">
            <span className="comment-row__meta">
              <Link href={`/users/${c.author.id}`} className="comment-row__author">
                {displayName(c.author)}
              </Link>{" "}
              · {time(c.created_at)}
              {c.author.id === postAuthorID ? " · author" : ""}
            </span>
            <span className="comment-row__text">{c.content}</span>
            {c.image_path && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={resolveUploadUrl(c.image_path)} alt="" className="comment-row__image" />
            )}
          </span>
          {user?.id === c.author.id && <CommentDelete commentID={c.id} onDeleted={() => onDeleted(c.id)} />}
        </li>
      ))}
    </ul>
  );
}

export function CommentForm({
  postID,
  onCreated,
}: {
  postID: number;
  onCreated: (comment: Comment) => void;
}) {
  const [content, setContent] = useState("");
  const [image, setImage] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (content.trim() === "") return;
    setSending(true);
    setError(null);
    try {
      const imagePath = image ? (await api.upload("comment", image)).path : undefined;
      const created = await api.post<Comment>(`/api/posts/${postID}/comments`, {
        content,
        image_path: imagePath,
      });
      setContent("");
      setImage(null);
      onCreated(created);
      // Clicking Send moves focus to the button, and the button is disabled
      // while sending, so the browser drops focus to the page. Hand it back
      // to the box so the next comment can be typed straight away.
      inputRef.current?.focus();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong.");
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      {error && <p className="auth-form__error">{error}</p>}
      <form className="drawer__form" onSubmit={submit}>
        <textarea
          ref={inputRef}
          rows={2}
          placeholder="Write a comment…"
          aria-label="Write a comment"
          value={content}
          maxLength={2000}
          onChange={(e) => setContent(e.target.value)}
        />
        <div className="drawer__form-row">
          <label className="drawer__attach">
            {image ? "image attached" : "+ image"}
            <input
              type="file"
              accept="image/jpeg,image/png,image/gif"
              onChange={(e) => setImage(e.target.files?.[0] ?? null)}
            />
          </label>
          <button type="submit" className="drawer__send" disabled={sending || content.trim() === ""}>
            {sending ? "Sending…" : "Send"}
          </button>
        </div>
      </form>
    </>
  );
}
