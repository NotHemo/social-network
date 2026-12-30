"use client";

// One post on its own page: where the top bar's search and shared links land.
// The post on the left, its comments beside it, in the same system-window
// look as the rest of the site.

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/apiClient";
import { PostCard } from "@/components/PostCard";
import { CommentForm, CommentRows } from "@/components/CommentThread";
import { StatusScreen } from "@/components/StatusScreen";
import type { Comment, Post } from "@/types/social";

export default function PostDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();

  const [post, setPost] = useState<Post | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [notFound, setNotFound] = useState(false);
  const [loadedForID, setLoadedForID] = useState<string | null>(null);
  const loading = loadedForID !== id;

  useEffect(() => {
    let ignore = false;
    Promise.all([
      api.get<Post>(`/api/posts/${id}`),
      api.get<Comment[]>(`/api/posts/${id}/comments`),
    ])
      .then(([p, cs]) => {
        if (ignore) return;
        setPost(p);
        setComments(cs);
        setNotFound(false);
      })
      .catch((err) => {
        if (ignore) return;
        if (err instanceof ApiError && err.status === 404) setNotFound(true);
      })
      .finally(() => {
        if (!ignore) setLoadedForID(id);
      });
    return () => {
      ignore = true;
    };
  }, [id]);

  if (loading) return null;

  if (notFound || !post) {
    return (
      <StatusScreen
        status={404}
        title="Post not found"
        detail="It may have been deleted, or it is not shared with you."
      />
    );
  }

  const count = comments.length;

  return (
    <div className="post-page">
      <div className="feed__head">
        <h1>Post</h1>
        <span className="feed__status">
          System · {count} {count === 1 ? "comment" : "comments"}
        </span>
      </div>

      <div className="post-page__grid">
        <div className="post-page__post">
          {/* Nothing left to show here once it is deleted, so go back to the feed. */}
          <PostCard post={post} hideComments onDeleted={() => router.replace("/")} />
        </div>

        <section className="panel post-page__thread" aria-label="Comments">
          <h2 className="panel__head">
            Comments
            <span className="panel__count">{String(count).padStart(2, "0")}</span>
          </h2>

          {count === 0 ? (
            <p className="composer-sys__note">No comments yet. Write the first one.</p>
          ) : (
            <CommentRows
              comments={comments}
              postAuthorID={post.author.id}
              onDeleted={(commentID) => setComments((prev) => prev.filter((x) => x.id !== commentID))}
            />
          )}

          <CommentForm postID={post.id} onCreated={(c) => setComments((prev) => [...prev, c])} />
        </section>
      </div>
    </div>
  );
}
