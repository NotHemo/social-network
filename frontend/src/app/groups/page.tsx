"use client";

// Browse all groups, create one, and answer invitations addressed to you.
// Titles are public by spec  a user has to be able to find a group before
// they can ask to join it, so this list is not gated on membership.

import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "@/lib/apiClient";
import { GroupCard } from "@/components/GroupCard";
import { MasonryGrid, columnsThatFit } from "@/components/MasonryGrid";
import { FeedLayoutIcon } from "@/components/FeedLayoutIcon";
import { CATEGORY_ICON, Icon } from "@/components/Icon";
import { ConversationsRail } from "@/components/ConversationsRail";
import { displayName } from "@/components/UserSummaryRow";
import {
  GROUP_CATEGORIES,
  type Group,
  type GroupCategory,
  type GroupInvitation,
  type Page,
} from "@/types/social";

// The registry reads like the feed: one group per row, or 2-4 columns.
type GroupLayout = "list" | 2 | 3 | 4;

const LAYOUTS: { value: GroupLayout; title: string }[] = [
  { value: "list", title: "List" },
  { value: 2, title: "Two columns" },
  { value: 3, title: "Three columns" },
  { value: 4, title: "Four columns" },
];

// Remembered per browser, and apart from the feed's own choice.
const LAYOUT_KEY = "groups-layout";

function savedLayout(): GroupLayout {
  try {
    const saved = localStorage.getItem(LAYOUT_KEY);
    const match = LAYOUTS.find((l) => String(l.value) === saved);
    if (match) return match.value;
  } catch {
    // Storage blocked (private window, disabled site data): use the default.
  }
  return "list";
}

export default function GroupsPage() {
  const [groups, setGroups] = useState<Group[]>([]);
  const [invitations, setInvitations] = useState<GroupInvitation[]>([]);
  const [loaded, setLoaded] = useState(false);

  // "" means every category  the filter is optional, matching the API.
  const [filter, setFilter] = useState<GroupCategory | "">("");
  const [layout, setLayout] = useState<GroupLayout>(() =>
    typeof window === "undefined" ? "list" : savedLayout(),
  );
  // How many columns fit in the middle column right now; wider choices are
  // dimmed, and a saved choice shrinks to fit rather than cramming.
  const [capacity, setCapacity] = useState(4);
  const mainRef = useRef<HTMLDivElement>(null);
  const columns = typeof layout === "number" && capacity >= 2 ? Math.min(layout, capacity) : null;

  function chooseLayout(next: GroupLayout) {
    setLayout(next);
    try {
      localStorage.setItem(LAYOUT_KEY, String(next));
    } catch {
      // Not remembered, but still applied for this visit.
    }
  }

  // Measured on the pane, not the column: the column is width-capped in list
  // view and would under-report the room a grid would get.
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
  }, []);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<GroupCategory>("general");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Inlined with an `ignore` guard rather than a named helper  same pattern
  // the profile page and AuthContext use.
  useEffect(() => {
    let ignore = false;
    const query = filter ? `?category=${filter}` : "";

    Promise.all([
      api.get<Page<Group>>(`/api/groups${query}`),
      api.get<GroupInvitation[]>("/api/me/group-invitations"),
    ])
      .then(([page, invites]) => {
        if (ignore) return;
        setGroups(page.items);
        setInvitations(invites);
      })
      .catch(() => {
        if (!ignore) setGroups([]);
      })
      .finally(() => {
        if (!ignore) setLoaded(true);
      });

    return () => {
      ignore = true;
    };
  }, [filter]);

  async function createGroup(e: FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const created = await api.post<Group>("/api/groups", { title, description, category });
      // Only prepend it if the active filter would include it.
      if (!filter || filter === created.category) {
        setGroups((prev) => [created, ...prev]);
      }
      setTitle("");
      setDescription("");
      setCategory("general");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong.");
    } finally {
      setCreating(false);
    }
  }

  async function answerInvite(invite: GroupInvitation, accept: boolean) {
    const path = `/api/group-invitations/${invite.id}/${accept ? "accept" : "decline"}`;
    let joined = accept;
    try {
      await api.post(path);
    } catch (err) {
      // 409: already in, by a join request the creator accepted. The
      // invitation is stale either way, so it goes and the card catches up.
      if (!(err instanceof ApiError && err.status === 409)) return;
      joined = true;
    }
    setInvitations((prev) => prev.filter((i) => i.id !== invite.id));
    if (joined) {
      // The card's viewer_state and member count are both stale now.
      api
        .get<Group>(`/api/groups/${invite.group_id}`)
        .then((fresh) => setGroups((prev) => prev.map((g) => (g.id === fresh.id ? fresh : g))))
        .catch(() => {});
    }
  }


  const joined = groups.filter(
    (g) => g.viewer_state === "member" || g.viewer_state === "creator",
  ).length;

  // Same shell as the feed: the registry, with the live rail on the right.
  return (
    <div className="feed-shell feed-shell--rail">
      <div className="feed-main" ref={mainRef}>
        <div className={columns ? "feed-col feed-col--grid" : "feed-col"}>
          {loaded && (
            <div className="groups">
              <div className="sys-frame">
                <h1 className="sys-title">Groups</h1>
                <p className="sys-subtitle">System &middot; Guild Registry</p>

                <div className="sys-readout">
                  <div className="sys-figure">
                    <span className="sys-figure__value">{joined}</span>
                    <span className="sys-figure__label">Joined</span>
                  </div>
                  <div className="sys-pairs">
                    <div className="sys-pair">
                      <span className="sys-pair__k">Listed</span>
                      <span className="sys-pair__v">{groups.length}</span>
                    </div>
                    <div className="sys-pair">
                      <span className="sys-pair__k">Invitations</span>
                      <span className="sys-pair__v">{invitations.length}</span>
                    </div>
                  </div>
                </div>
              </div>

              {invitations.length > 0 && (
                <section className="groups__section">
                  <h2 className="sys-heading">Incoming invitations</h2>
                  <ul className="sys-list">
                    {invitations.map((invite) => (
                      <li key={invite.id} className="sys-row">
                        <span>
                          <strong>{displayName(invite.inviter)}</strong> invited you to{" "}
                          <strong>{invite.group_title}</strong>
                        </span>
                        <span className="sys-actions">
                          <button
                            type="button"
                            className="sys-btn sys-btn--sm"
                            onClick={() => answerInvite(invite, true)}
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            className="sys-btn sys-btn--sm sys-btn--ghost sys-btn--danger"
                            onClick={() => answerInvite(invite, false)}
                          >
                            Decline
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section className="groups__section">
                <h2 className="sys-heading">Create a group</h2>
                <form className="sys-panel sys-form" onSubmit={createGroup}>
                  <div>
                    <label className="sys-label" htmlFor="group-title">
                      Title
                    </label>
                    <input
                      id="group-title"
                      className="sys-input"
                      type="text"
                      placeholder="name your guild"
                      value={title}
                      maxLength={100}
                      required
                      onChange={(e) => setTitle(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="sys-label" htmlFor="group-description">
                      Description
                    </label>
                    <textarea
                      id="group-description"
                      className="sys-textarea"
                      placeholder="what is it for"
                      value={description}
                      maxLength={1000}
                      rows={2}
                      onChange={(e) => setDescription(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="sys-label" htmlFor="group-category">
                      Category
                    </label>
                    <select
                      id="group-category"
                      className="sys-select"
                      value={category}
                      onChange={(e) => setCategory(e.target.value as GroupCategory)}
                    >
                      {GROUP_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="submit"
                    className="sys-btn sys-btn--block"
                    disabled={creating || !title.trim()}
                  >
                    {creating ? "Creating\u2026" : "Create"}
                  </button>
                  {error && <p className="sys-error">{error}</p>}
                </form>
              </section>

              <section className="groups__section">
                <h2 className="sys-heading">
                  All groups
                  <span className="groups__modes">
                    <span className="feed-mode" role="group" aria-label="Group layout">
                      {LAYOUTS.map((option) => {
                        const tooWide = typeof option.value === "number" && option.value > capacity;
                        // What is on screen, not what is saved: a saved 4 in a
                        // narrow window shows as 2.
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
                    </span>
                  </span>
                </h2>

                <div className="sys-filter">
                  <button
                    type="button"
                    className={`sys-chip${filter === "" ? " is-active" : ""}`}
                    onClick={() => setFilter("")}
                  >
                    <Icon name="catAll" />
                    All
                  </button>
                  {GROUP_CATEGORIES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={`sys-chip${filter === c ? " is-active" : ""}`}
                      onClick={() => setFilter(c)}
                    >
                      <Icon name={CATEGORY_ICON[c]} />
                      {c}
                    </button>
                  ))}
                </div>

                {groups.length === 0 ? (
                  <p className="sys-empty">{filter ? `No groups in ${filter}` : "No groups registered yet"}</p>
                ) : columns ? (
                  <MasonryGrid columns={columns}>
                    {groups.map((group) => (
                      <GroupCard key={group.id} group={group} />
                    ))}
                  </MasonryGrid>
                ) : (
                  groups.map((group) => <GroupCard key={group.id} group={group} />)
                )}
              </section>
            </div>
          )}
        </div>
      </div>

      <ConversationsRail />
    </div>
  );
}
