"use client";

// Main page — the feed, in the "system window" shell: the shared left sidebar
// (who you are, your pending follow requests and the user finder), the feed
// column itself, and recent conversations on the right.

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/apiClient";
import { useAuth } from "@/context/AuthContext";
import { Avatar } from "@/components/Avatar";
import { PostComposer } from "@/components/PostComposer";
import { PostCard } from "@/components/PostCard";
import { CommentDrawer } from "@/components/CommentDrawer";
import { ConversationsRail } from "@/components/ConversationsRail";
import { MasonryGrid, columnsThatFit } from "@/components/MasonryGrid";
import { FeedLayoutIcon } from "@/components/FeedLayoutIcon";
import { CATEGORY_ICON, Icon } from "@/components/Icon";
import {
  GROUP_CATEGORIES,
  type GroupCategory,
  type Page,
  type Post,
} from "@/types/social";

// "list" is one post per row; the numbers are masonry columns.
type FeedLayout = "list" | 2 | 3 | 4;

// Shown as icons; the title doubles as the tooltip and the accessible name.
const LAYOUTS: { value: FeedLayout; title: string }[] = [
  { value: "list", title: "List" },
  { value: 2, title: "Two columns" },
  { value: 3, title: "Three columns" },
  { value: 4, title: "Four columns" },
];

const LAYOUT_KEY = "feed-layout";

// Remembered per browser. Safe to read while rendering: the feed only renders
// once the session check has finished, which never happens on the server.
function savedLayout(): FeedLayout {
  try {
    const saved = localStorage.getItem(LAYOUT_KEY);
    const match = LAYOUTS.find((l) => String(l.value) === saved);
    if (match) return match.value;
  } catch {
    // Storage blocked (private window, disabled site data): use the default.
  }
  return "list";
}

export default function Home() {
  const { user, loading } = useAuth();

  const [posts, setPosts] = useState<Post[]>([]);
  const [nextBefore, setNextBefore] = useState<number | null>(null);
  const [feedLoaded, setFeedLoaded] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const [composing, setComposing] = useState(false);
  const [thread, setThread] = useState<Post | null>(null);
  // "" is every category, matching the API.
  const [category, setCategory] = useState<GroupCategory | "">("");
  // The list stays the default.
  const [layout, setLayout] = useState<FeedLayout>(() =>
    typeof window === "undefined" ? "list" : savedLayout(),
  );
  // How many columns fit beside the sidebars right now. Options wider than
  // this are dimmed, and a saved choice shrinks to fit instead of cramming.
  const [capacity, setCapacity] = useState(4);
  const mainRef = useRef<HTMLDivElement>(null);

  const columns = typeof layout === "number" && capacity >= 2 ? Math.min(layout, capacity) : null;

  // A deleted post leaves the feed at once, and its thread closes if open.
  function removePost(post: Post) {
    setPosts((prev) => prev.filter((p) => p.id !== post.id));
    setThread((open) => (open?.id === post.id ? null : open));
  }

  function chooseLayout(next: FeedLayout) {
    setLayout(next);
    try {
      localStorage.setItem(LAYOUT_KEY, String(next));
    } catch {
      // Not remembered, but still applied for this visit.
    }
  }

  // Watches the feed area rather than the column itself, because the column
  // is width-capped in list view and would under-report the room a grid gets.
  useEffect(() => {
    const main = mainRef.current;
    if (!main) return;
    const observer = new ResizeObserver(() => {
      const col = main.querySelector<HTMLElement>(".feed-col");
      const style = col ? getComputedStyle(col) : null;
      const padding = style ? parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) : 0;
      setCapacity(Math.min(4, columnsThatFit(main.clientWidth - padding)));
    });
    observer.observe(main);
    return () => observer.disconnect();
  }, [loading, user]);

  // Initial page, and again whenever the category filter changes. Kept
  // separate from loadMore (below) so this stays a no-args effect the
  // compiler's set-state-in-effect rule is happy with — see AuthContext for
  // why an effect body can't call a helper directly.
  useEffect(() => {
    if (!user) return;
    let ignore = false;
    api
      .get<Page<Post>>(category ? `/api/posts?category=${category}` : "/api/posts")
      .then((page) => {
        if (ignore) return;
        setPosts(page.items);
        setNextBefore(page.next_before);
      })
      .catch(() => {
        // Leaving the page cancels the request; a real failure shows an
        // empty feed rather than an unhandled error.
        if (!ignore) setPosts([]);
      })
      .finally(() => {
        if (!ignore) setFeedLoaded(true);
      });
    return () => {
      ignore = true;
    };
  }, [user, category]);

  async function loadMore() {
    if (nextBefore === null) return;
    setLoadingMore(true);
    try {
      const filter = category ? `&category=${category}` : "";
      const page = await api.get<Page<Post>>(`/api/posts?before=${nextBefore}${filter}`);
      setPosts((prev) => [...prev, ...page.items]);
      setNextBefore(page.next_before);
    } finally {
      setLoadingMore(false);
    }
  }

  if (loading) return null;

  if (!user) {
    return (
      <div className="page">
        <p>Welcome. Log in or register to see your feed.</p>
      </div>
    );
  }

  return (
    <div className="feed-shell feed-shell--rail">
      <div className="feed-main" ref={mainRef}>
        <div
          className={columns ? "feed-col feed-col--grid" : "feed-col"}
        >
          <div className="feed__head">
            <h1>Feed</h1>
            <span className="feed__status">
              System · {String(posts.length).padStart(2, "0")} posts
            </span>
            <div className="feed-mode" role="group" aria-label="Feed layout">
              {LAYOUTS.map((option) => {
                const tooWide = typeof option.value === "number" && option.value > capacity;
                // What is actually on screen: a saved 4 on a narrow window shows as 2.
                const active = option.value === "list" ? columns === null : columns === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    className={active ? "is-on" : ""}
                    aria-pressed={active}
                    disabled={tooWide}
                    aria-label={option.title}
                    title={tooWide ? `${option.title} need a wider window` : option.title}
                    onClick={() => chooseLayout(option.value)}
                  >
                    <FeedLayoutIcon layout={option.value} />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="sys-filter feed__categories" role="group" aria-label="Filter posts by category">
            <button
              type="button"
              className={`sys-chip${category === "" ? " is-active" : ""}`}
              aria-pressed={category === ""}
              onClick={() => setCategory("")}
            >
              <Icon name="catAll" />
              All
            </button>
            {GROUP_CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                className={`sys-chip${category === c ? " is-active" : ""}`}
                aria-pressed={category === c}
                onClick={() => setCategory(c)}
              >
                <Icon name={CATEGORY_ICON[c]} />
                {c}
              </button>
            ))}
          </div>

          <button type="button" className="composer-trigger" onClick={() => setComposing(true)}>
            <Avatar user={user} className="sys-avatar composer-trigger__avatar" />
            <span className="composer-trigger__hint">What&apos;s on your mind?</span>
            <span className="composer-trigger__cue">New post +</span>
          </button>

          {!feedLoaded ? null : posts.length === 0 ? (
            <div className="feed__empty">
              <span className="finder__idle-tag">No posts</span>
              <p>
                {category
                  ? `No posts in ${category} yet. Pick another category, or write the first one.`
                  : "Nothing has come through yet. Follow someone from the finder, or write the first post yourself."}
              </p>
            </div>
          ) : columns ? (
            <MasonryGrid columns={columns}>
              {posts.map((post) => (
                <PostCard key={post.id} post={post} onOpenComments={setThread} onDeleted={removePost} />
              ))}
            </MasonryGrid>
          ) : (
            posts.map((post) => (
              <PostCard key={post.id} post={post} onOpenComments={setThread} onDeleted={removePost} />
            ))
          )}

          {nextBefore !== null && (
            <button type="button" className="feed__more" onClick={loadMore} disabled={loadingMore}>
              {loadingMore ? "Loading…" : "Load earlier posts"}
            </button>
          )}
        </div>

        {thread && (
          <CommentDrawer
            post={thread}
            onClose={() => setThread(null)}
            onCommented={(postID) =>
              setPosts((prev) =>
                prev.map((p) =>
                  p.id === postID ? { ...p, comment_count: p.comment_count + 1 } : p
                )
              )
            }
            onCommentDeleted={(postID) =>
              setPosts((prev) =>
                prev.map((p) =>
                  p.id === postID ? { ...p, comment_count: Math.max(0, p.comment_count - 1) } : p
                )
              )
            }
          />
        )}
      </div>

      <ConversationsRail />

      {composing && (
        <PostComposer
          onCreated={(post) => {
            // Only shown straight away if it belongs in the current filter.
            if (!category || post.category === category) setPosts((prev) => [post, ...prev]);
          }}
          onClose={() => setComposing(false)}
        />
      )}
    </div>
  );
}
