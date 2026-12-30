"use client";

// One search box for the whole site, in the top bar: people, groups and
// posts, each in its own group of results. Enter opens the first match.

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/apiClient";
import { Avatar } from "@/components/Avatar";
import { CATEGORY_ICON, Icon, type IconName } from "@/components/Icon";
import { displayName } from "@/lib/userDisplay";
import type { GroupViewerState, SearchResults } from "@/types/social";

const DEBOUNCE_MS = 250;
const EMPTY: SearchResults = { users: [], groups: [], posts: [] };

const GROUP_STATE: Record<GroupViewerState, string | null> = {
  none: null,
  requested: "requested",
  invited: "invited",
  member: "member",
  creator: "yours",
};

// The part of a post around the first match, with the match marked.
function excerpt(content: string, query: string) {
  const text = content.replace(/\s+/g, " ").trim();
  const at = text.toLowerCase().indexOf(query.toLowerCase());
  if (at === -1) return <>{text.slice(0, 90)}</>;
  const start = Math.max(0, at - 32);
  const end = Math.min(text.length, at + query.length + 58);
  return (
    <>
      {start > 0 && "…"}
      {text.slice(start, at)}
      <mark>{text.slice(at, at + query.length)}</mark>
      {text.slice(at + query.length, end)}
      {end < text.length && "…"}
    </>
  );
}

export function GlobalSearch() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  // The results and the query they answer, kept together: while a newer
  // query is still debouncing or in flight, the old results are not shown
  // (or opened) for it.
  const [found, setFound] = useState<{ q: string; results: SearchResults }>({ q: "", results: EMPTY });
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const q = query.trim();

  // Debounced; every setState happens inside the timeout callback, per the
  // project's set-state-in-effect convention (see UserSearch).
  useEffect(() => {
    let ignore = false;
    const timer = setTimeout(() => {
      if (ignore) return;
      if (q === "") {
        setFound({ q: "", results: EMPTY });
        return;
      }
      api
        .get<SearchResults>(`/api/search?q=${encodeURIComponent(q)}`)
        .then((results) => {
          if (!ignore) setFound({ q, results });
        })
        .catch(() => {
          if (!ignore) setFound({ q, results: EMPTY });
        });
    }, DEBOUNCE_MS);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [q]);

  // The results close on a click outside or on Escape, like a menu.
  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        inputRef.current?.blur();
      }
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const results = found.q === q ? found.results : EMPTY;
  const pending = q !== "" && found.q !== q;
  const hrefs = [
    ...results.users.map((u) => `/users/${u.id}`),
    ...results.groups.map((g) => `/groups/${g.id}`),
    ...results.posts.map((p) => `/posts/${p.id}`),
  ];
  const showPanel = open && q !== "";

  function choose() {
    setOpen(false);
    setQuery("");
  }

  return (
    <form
      ref={rootRef}
      className="search"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending && hrefs.length > 0) {
          choose();
          router.push(hrefs[0]);
        }
      }}
      // Tabbing away closes the results too, not only a click elsewhere.
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      {/* The glyph and the clear button are placed against this box, not the
          form: on phones the form lets go of its position so the results can
          span the whole top bar. */}
      <span className="search__field">
        <Icon name="search" className="search__glyph" />
        <input
          ref={inputRef}
          type="search"
          className="search__input"
          placeholder="Search people, groups and posts…"
          aria-label="Search people, groups and posts"
          autoComplete="off"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
        />
        {query !== "" && (
          <button
            type="button"
            className="search__clear"
            aria-label="Clear the search"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
          >
            <Icon name="close" />
          </button>
        )}
      </span>

      {showPanel && (
        <div className="search__panel">
          {hrefs.length === 0 ? (
            <p className="search__note">{pending ? "Searching…" : `Nothing matches “${q}”.`}</p>
          ) : (
            <>
              {results.users.length > 0 && (
                <Group title="People" icon="tabFollowers">
                  {results.users.map((u) => (
                    <li key={u.id}>
                      <Link href={`/users/${u.id}`} className="search__row" onClick={choose}>
                        <Avatar user={u} className="sys-avatar sys-avatar--quiet search__avatar" />
                        <span className="search__body">
                          <span className="search__name">
                            {u.first_name} {u.last_name}
                          </span>
                          <span className="search__meta">
                            {u.nickname?.trim() ? `@${u.nickname}` : "no nickname"}
                            {u.viewer_state === "following" && " · following"}
                            {u.follows_you && " · follows you"}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </Group>
              )}
              {results.groups.length > 0 && (
                <Group title="Groups" icon="navGroups">
                  {results.groups.map((g) => (
                    <li key={g.id}>
                      <Link href={`/groups/${g.id}`} className="search__row" onClick={choose}>
                        <span className="search__kind" aria-hidden>
                          <Icon name={CATEGORY_ICON[g.category]} />
                        </span>
                        <span className="search__body">
                          <span className="search__name">{g.title}</span>
                          <span className="search__meta">
                            {g.category} · {g.member_count} {g.member_count === 1 ? "member" : "members"}
                            {GROUP_STATE[g.viewer_state] && ` · ${GROUP_STATE[g.viewer_state]}`}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </Group>
              )}
              {results.posts.length > 0 && (
                <Group title="Posts" icon="tabPosts">
                  {results.posts.map((p) => (
                    <li key={p.id}>
                      <Link href={`/posts/${p.id}`} className="search__row" onClick={choose}>
                        <Avatar user={p.author} className="sys-avatar sys-avatar--quiet search__avatar" />
                        <span className="search__body">
                          <span className="search__name">{p.title || displayName(p.author)}</span>
                          <span className="search__excerpt">
                            {p.title && `${displayName(p.author)} · `}
                            {excerpt(p.content || p.title, q)}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </Group>
              )}
            </>
          )}
        </div>
      )}
    </form>
  );
}

function Group({ title, icon, children }: { title: string; icon: IconName; children: React.ReactNode }) {
  return (
    <section className="search__section">
      <h3 className="search__head">
        <Icon name={icon} />
        {title}
      </h3>
      <ul className="search__list">{children}</ul>
    </section>
  );
}
