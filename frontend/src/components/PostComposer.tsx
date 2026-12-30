"use client";

// Post creation, as the design's "New post" system panel. A post has a title
// (required) and a description under it (optional), Reddit style. Privacy has
// four states: public, followers, friends, and private (pick your readers).

import { useState, type FormEvent } from "react";
import { api, ApiError } from "@/lib/apiClient";
import { useAuth } from "@/context/AuthContext";
import { Avatar } from "@/components/Avatar";
import { GROUP_CATEGORIES, type GroupCategory, type Post, type PostPrivacy, type UserSummary } from "@/types/social";

// Match maxPostRunes and maxTitleRunes in backend/handlers/posts.go, so the
// gauges and the server agree on the limits.
const MAX_CONTENT = 500;
const MAX_TITLE = 150;

const VISIBILITY: { value: PostPrivacy; label: string; note: string }[] = [
  { value: "public", label: "Public", note: "Public · anyone on the network can read this" },
  { value: "almost_private", label: "Followers", note: "Followers · only people who follow you" },
  {
    value: "friends",
    label: "Friends",
    note: "Friends · only people you follow who also follow you back",
  },
  { value: "private", label: "Private", note: "Private · only the people you pick below" },
];

type Props = {
  groupID?: number;
  onCreated: (post: Post) => void;
  // Given by the feed, which opens this as a modal over the page. The group
  // page renders the same panel inline instead, so there is nothing to
  // close and no overlay.
  onClose?: () => void;
};

export function PostComposer({ groupID, onCreated, onClose }: Props) {
  const { user } = useAuth();

  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [image, setImage] = useState<File | null>(null);
  const [privacy, setPrivacy] = useState<PostPrivacy>("public");
  const [category, setCategory] = useState<GroupCategory>("general");
  const [followers, setFollowers] = useState<UserSummary[] | null>(null);
  const [allowedIDs, setAllowedIDs] = useState<Set<number>>(new Set());
  const [readerQuery, setReaderQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handlePrivacyChange(next: PostPrivacy) {
    setPrivacy(next);
    if (next === "private" && followers === null && user) {
      try {
        const list = await api.get<UserSummary[]>(`/api/users/${user.id}/followers`);
        setFollowers(list);
      } catch {
        setFollowers([]);
      }
    }
  }

  function toggleAllowed(id: number) {
    setAllowedIDs((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (title.trim() === "") return;
    setSubmitting(true);
    setError(null);
    try {
      const imagePath = image ? (await api.upload("post", image)).path : undefined;

      const post = await api.post<Post>("/api/posts", {
        title,
        content,
        image_path: imagePath,
        privacy: groupID ? undefined : privacy,
        category,
        group_id: groupID,
        allowed_user_ids: privacy === "private" ? Array.from(allowedIDs) : undefined,
      });
      onCreated(post);
      // Inline (group page) keeps the panel open and just clears it.
      if (onClose) onClose();
      else {
        setTitle("");
        setContent("");
        setImage(null);
        setPrivacy("public");
        setCategory("general");
        setAllowedIDs(new Set());
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong.");
    } finally {
      setSubmitting(false);
    }
  }

  const used = [...content].length;
  const pct = Math.min(100, Math.round((used / MAX_CONTENT) * 100));
  const note = VISIBILITY.find((v) => v.value === privacy)?.note ?? "";
  const picked = allowedIDs.size;

  // Filters the follower list that is already loaded for the picker, so a
  // search costs no requests. A leading "@" is ignored, and picked readers
  // stay picked while a search hides them.
  const readerNeedle = readerQuery.trim().toLowerCase().replace(/^@/, "");
  const shownFollowers =
    followers && readerNeedle
      ? followers.filter(
          (f) =>
            `${f.first_name} ${f.last_name}`.toLowerCase().includes(readerNeedle) ||
            (f.nickname ?? "").toLowerCase().includes(readerNeedle),
        )
      : followers;
  const hiddenPicks =
    followers && shownFollowers
      ? followers.filter((f) => allowedIDs.has(f.id) && !shownFollowers.includes(f)).length
      : 0;

  const panel = (
    <form className="composer-sys" onSubmit={handleSubmit}>
        <span className="composer-sys__corner composer-sys__corner--tl" aria-hidden />
        <span className="composer-sys__corner composer-sys__corner--tr" aria-hidden />
        <span className="composer-sys__corner composer-sys__corner--bl" aria-hidden />
        <span className="composer-sys__corner composer-sys__corner--br" aria-hidden />

        <div className="composer-sys__inner">

          <div className="composer-sys__head">
            <div className="composer-sys__banner">
              <h2>New post</h2>
              {onClose && (
                <button
                  type="button"
                  className="composer-sys__cancel"
                  onClick={onClose}
                  aria-label="Cancel"
                  title="Cancel"
                >
                  ✕
                </button>
              )}
            </div>
            <p className="composer-sys__status">System · compose</p>
          </div>

          {error && <p className="auth-form__error">{error}</p>}

          <div className="composer-sys__section">
            <label className="composer-sys__legend" htmlFor="post-title">
              01 · Title
              <span>
                {[...title].length} / {MAX_TITLE}
              </span>
            </label>
            <input
              id="post-title"
              type="text"
              className="composer-sys__title"
              placeholder="An interesting title"
              required
              autoFocus
              value={title}
              maxLength={MAX_TITLE}
              onChange={(e) => setTitle(e.target.value)}
              // Enter here would otherwise post before the description is written.
              onKeyDown={(e) => {
                if (e.key === "Enter") e.preventDefault();
              }}
            />
          </div>

          <div className="composer-sys__section">
            <label className="composer-sys__legend" htmlFor="post-description">
              02 · Description
              <span>optional</span>
            </label>
            <textarea
              id="post-description"
              rows={4}
              placeholder="Say more about it…"
              value={content}
              maxLength={MAX_CONTENT}
              onChange={(e) => setContent(e.target.value)}
            />
            <div className={`composer-sys__meter${used >= MAX_CONTENT ? " composer-sys__meter--full" : ""}`}>
              <i>Len</i>
              <span>
                <span style={{ width: `${pct}%` }} />
              </span>
              <em>
                {used} / {MAX_CONTENT}
              </em>
            </div>
          </div>

          <label className="composer-sys__file">
            <span className="composer-sys__file-mark">+</span>
            <span className="composer-sys__file-copy">
              <span className="composer-sys__file-name">{image ? image.name : "Attach image"}</span>
              <span className="composer-sys__file-types">jpeg · png · gif · optional</span>
            </span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/gif"
              onChange={(e) => setImage(e.target.files?.[0] ?? null)}
            />
          </label>

          <div className="composer-sys__section">
            <span className="composer-sys__legend">03 · Category</span>
            <div className="sys-filter" role="group" aria-label="Post category">
              {GROUP_CATEGORIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`sys-chip${category === c ? " is-active" : ""}`}
                  aria-pressed={category === c}
                  onClick={() => setCategory(c)}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          {!groupID && (
            <div className="composer-sys__section">
              <span className="composer-sys__legend">04 · Visibility</span>
              <div className="composer-sys__vis">
                {VISIBILITY.map((v) => (
                  <button
                    key={v.value}
                    type="button"
                    className={privacy === v.value ? "is-on" : ""}
                    onClick={() => handlePrivacyChange(v.value)}
                  >
                    {v.label}
                  </button>
                ))}
              </div>
              <span className="composer-sys__note">{note}</span>
            </div>
          )}

          {privacy === "private" && !groupID && (
            <div className="composer-sys__section">
              <span className="composer-sys__legend">
                05 · Share with
                <span>
                  {String(picked).padStart(2, "0")} /{" "}
                  {String(followers?.length ?? 0).padStart(2, "0")}
                </span>
              </span>

              {followers === null ? (
                <p className="composer-sys__note">Loading your followers…</p>
              ) : followers.length === 0 ? (
                <p className="composer-sys__note">
                  No followers yet — a private post would reach nobody.
                </p>
              ) : (
                <>
                <input
                  type="search"
                  className="composer-sys__find"
                  placeholder="Search name or nickname"
                  aria-label="Search your followers"
                  value={readerQuery}
                  onChange={(e) => setReaderQuery(e.target.value)}
                  // Enter here would otherwise send the post.
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.preventDefault();
                  }}
                />
                {shownFollowers?.length === 0 ? (
                  <p className="composer-sys__note">No follower matches that search.</p>
                ) : (
                <ul className="composer-sys__readers">
                  {shownFollowers?.map((f) => (
                    <li key={f.id}>
                      <label
                        className={`composer-sys__reader${allowedIDs.has(f.id) ? " is-picked" : ""}`}
                      >
                        <input
                          type="checkbox"
                          checked={allowedIDs.has(f.id)}
                          onChange={() => toggleAllowed(f.id)}
                        />
                        <Avatar user={f} className="sys-avatar sys-avatar--quiet" />
                        <span className="composer-sys__reader-name">
                          <span className="user-row__name">
                            {f.first_name} {f.last_name}
                          </span>
                          {f.nickname?.trim() && <span className="user-row__handle">@{f.nickname}</span>}
                        </span>
                        <span className="composer-sys__tick" aria-hidden>
                          {allowedIDs.has(f.id) ? "✕" : ""}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
                )}
                {hiddenPicks > 0 && (
                  <p className="composer-sys__note">
                    {hiddenPicks} picked {hiddenPicks === 1 ? "person is" : "people are"} hidden by this search
                  </p>
                )}
                </>
              )}
              <span className="composer-sys__note">
                You can only share with your followers
              </span>
            </div>
          )}

          <button
            type="submit"
            className="composer-sys__submit"
            disabled={submitting || title.trim() === ""}
          >
            {submitting
              ? "Posting…"
              : privacy === "private" && !groupID
                ? `Share with ${picked} ${picked === 1 ? "person" : "people"}`
                : "Post"}
          </button>
        </div>
      </form>
  );

  if (!onClose) return panel;

  return (
    <div className="composer-modal" role="dialog" aria-modal="true" aria-label="New post">
      {panel}
    </div>
  );
}
