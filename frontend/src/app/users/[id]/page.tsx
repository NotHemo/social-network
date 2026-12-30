"use client";

import { use, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { api, ApiError, resolveUploadUrl } from "@/lib/apiClient";
import { wsClient } from "@/lib/wsClient";
import { useAuth } from "@/context/AuthContext";
import type { FollowUpdate, Profile, Post, UserSummary, ViewerState } from "@/types/social";
import { FollowButton } from "@/components/FollowButton";
import { Avatar } from "@/components/Avatar";
import { displayName } from "@/lib/userDisplay";
import { PostCard } from "@/components/PostCard";
import { Icon, type IconName } from "@/components/Icon";
import { CommentDrawer } from "@/components/CommentDrawer";
import { StatusScreen } from "@/components/StatusScreen";

type Tab = "posts" | "followers" | "following";

// Matches the server's default page size for a profile's posts. The profile
// used to ask for one page and stop there, so an author with more than this
// many posts had the rest quietly unreachable.
const PROFILE_PAGE = 50;

// "?tab=followers" / "?tab=following" open that list; anything else is posts.
function tabFrom(value: string | string[] | undefined): Tab {
  return value === "followers" || value === "following" ? value : "posts";
}

// Counts pad to a floor width but never truncate past it.
function pad(n: number, width: number): string {
  return String(n).padStart(width, "0");
}

// The API sends a plain YYYY-MM-DD; the dossier prints dotted like every
// other stamp in this theme.
function dotted(date: string): string {
  return date.slice(0, 10).replaceAll("-", ".");
}

export default function ProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const { id } = use(params);
  const requestedTab = tabFrom(use(searchParams).tab);
  const { setUser: setSessionUser } = useAuth();

  const [profile, setProfile] = useState<Profile | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  // True once a short page comes back: there is nothing older to ask for.
  const [allPostsLoaded, setAllPostsLoaded] = useState(false);
  const [notFound, setNotFound] = useState(false);
  // Derived rather than a separate setState the effect would have to reset
  // synchronously on every id change (which is exactly what the "no direct
  // setState in an effect body" rule flags  see AuthContext for the same
  // pattern applied to the mount fetch).
  const [loadedForID, setLoadedForID] = useState<string | null>(null);
  const loading = loadedForID !== id;

  const [tab, setTab] = useState<Tab>(requestedTab);
  // Opening a profile, or moving to a different one, starts on the tab its
  // address asks for. Adjusted while rendering (React's pattern for state that
  // follows props) so there is no flash of the posts tab first.
  const [tabFor, setTabFor] = useState(`${id}:${requestedTab}`);
  if (tabFor !== `${id}:${requestedTab}`) {
    setTabFor(`${id}:${requestedTab}`);
    setTab(requestedTab);
  }

  // Keeps the address in step with the open tab, so a refresh or the back
  // button returns to the same list.
  function openTab(next: Tab) {
    setTab(next);
    const url = new URL(window.location.href);
    if (next === "posts") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    window.history.replaceState(window.history.state, "", url);
  }
  const [followers, setFollowers] = useState<UserSummary[] | null>(null);
  const [following, setFollowing] = useState<UserSummary[] | null>(null);

  const [editing, setEditing] = useState(false);
  // The post whose comments are open, in the same drawer the feed uses.
  const [thread, setThread] = useState<Post | null>(null);

  // Bumped when this person answers our follow request, to load the profile
  // again: an accepted request unlocks it on the spot.
  const [reloads, setReloads] = useState(0);
  useEffect(
    () =>
      wsClient.subscribe("follow_update", (raw) => {
        if ((raw as FollowUpdate).user_id === Number(id)) setReloads((n) => n + 1);
      }),
    [id],
  );

  // Load the profile + activity for this route's id. Inlined with an
  // `ignore` guard (React's documented data-fetching pattern) rather than a
  // named helper  see AuthContext for why: a named helper reachable from an
  // effect trips the compiler's set-state-in-effect rule.
  useEffect(() => {
    let ignore = false;

    Promise.all([
      api.get<Profile>(`/api/users/${id}`),
      api.get<Post[]>(`/api/users/${id}/posts`),
    ])
      .then(([p, ps]) => {
        if (ignore) return;
        setProfile(p);
        setPosts(ps);
        setAllPostsLoaded(ps.length < PROFILE_PAGE);
        setNotFound(false);
        setFollowers(null);
        setFollowing(null);
        setEditing(false);
        setThread(null);
      })
      .catch((err) => {
        if (ignore) return;
        if (err instanceof ApiError && err.status === 404) {
          setNotFound(true);
        }
      })
      .finally(() => {
        if (!ignore) setLoadedForID(id);
      });

    return () => {
      ignore = true;
    };
  }, [id, reloads]);

  // Lazy-load followers/following the first time their tab is opened. A
  // sealed profile never gets here  its tabs are locked, and the endpoints
  // 404 for that viewer anyway.
  useEffect(() => {
    let ignore = false;
    if (tab === "followers" && followers === null) {
      api
        .get<UserSummary[]>(`/api/users/${id}/followers`)
        .then((list) => !ignore && setFollowers(list))
        .catch(() => !ignore && setFollowers([]));
    }
    if (tab === "following" && following === null) {
      api
        .get<UserSummary[]>(`/api/users/${id}/following`)
        .then((list) => !ignore && setFollowing(list))
        .catch(() => !ignore && setFollowing([]));
    }
    return () => {
      ignore = true;
    };
  }, [tab, id, followers, following]);

  if (loading) return null;
  if (notFound || !profile) {
    return (
      <StatusScreen
        status={404}
        title="No such profile"
        detail="Nobody on this network has that ID. The account may have been removed."
      />
    );
  }

  const isSelf = profile.viewer_state === "self";
  const isEditing = editing && profile.viewer_state === "self";
  // The one visibility predicate, mirroring the backend's rule in
  // UserHandlers.Profile: owner, public profile, or accepted follower.
  const canSee = isSelf || profile.is_public || profile.viewer_state === "following";
  const sealed = !canSee;
  const name = displayName(profile);
  const legalName = `${profile.first_name} ${profile.last_name}`;

  async function loadOlderPosts() {
    const oldest = posts[posts.length - 1];
    if (!oldest || loadingMore) return;
    setLoadingMore(true);
    try {
      // Ids fall as posts get older, so the last one on screen is the cursor.
      const older = await api.get<Post[]>(
        `/api/users/${id}/posts?before=${oldest.id}&limit=${PROFILE_PAGE}`
      );
      setPosts((prev) => [...prev, ...older]);
      if (older.length < PROFILE_PAGE) setAllPostsLoaded(true);
    } catch {
      // Leave the button in place; a retry is the whole recovery.
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <div className="profile">
      <aside className="profile__dossier">
        <div className="profile__card">
          {/* Account ids are kept off the page on purpose. */}
          <div className="profile__card-head">Subject file</div>

          <div className="profile__id">
            <span className="profile__avatar sys-avatar" aria-hidden>
              {profile.avatar_path ? (
                // eslint-disable-next-line @next/next/no-img-element -- backend-served /uploads path.
                <img src={resolveUploadUrl(profile.avatar_path)} alt="" />
              ) : (
                name.charAt(0).toUpperCase()
              )}
            </span>
            <div className="profile__id-text">
              <h1 className="profile__name">{name}</h1>
              {profile.nickname && <p className="profile__fullname">{legalName}</p>}
              {profile.nickname && <p className="profile__handle">@{profile.nickname}</p>}
            </div>
          </div>

          <span
            className={sealed ? "profile__visibility profile__visibility--sealed" : "profile__visibility"}
          >
            <Icon name={sealed ? "profSealed" : profile.is_public ? "privPublic" : "privPrivate"} />
            {sealed ? "Private profile · sealed" : profile.is_public ? "Public profile" : "Private profile"}
          </span>

          <div className="profile__stats">
            <StatCell
              label="Followers"
              value={profile.follower_count}
              sealed={sealed}
              active={tab === "followers"}
              onClick={() => openTab("followers")}
            />
            <span className="profile__stat-divider" />
            <StatCell
              label="Following"
              value={profile.following_count}
              sealed={sealed}
              active={tab === "following"}
              onClick={() => openTab("following")}
            />
          </div>

          <div className="profile__actions">
            {isSelf ? (
              <button
                type="button"
                className={editing ? "profile__action profile__action--quiet profile__action--cancel" : "profile__action"}
                onClick={() => setEditing((e) => !e)}
              >
                {editing ? "Cancel edit" : "Edit profile"}
              </button>
            ) : (
              <>
                <FollowButton
                  // Remounts per profile, so moving between profiles never
                  // carries one person's button state over to the next.
                  key={`${profile.id}:${profile.viewer_state}:${profile.follows_you}`}
                  userID={profile.id}
                  viewerState={profile.viewer_state}
                  followsYou={profile.follows_you}
                  allowRemoveFollower
                  onFollowerRemoved={() =>
                    setProfile((p) =>
                      p ? { ...p, follows_you: false, following_count: Math.max(0, p.following_count - 1) } : p
                    )
                  }
                  followLabel={sealed ? "Request access" : undefined}
                  onChange={(next) =>
                    setProfile((p) =>
                      p
                        ? {
                            ...p,
                            viewer_state: next,
                            follower_count: p.follower_count + deltaFor(p.viewer_state, next),
                          }
                        : p
                    )
                  }
                />
                {/* The backend allows a conversation when at least one side follows
                    the other (chatEligibleSQL). The profile reports both halves, so
                    the link shows for either instead of opening a thread that 403s. */}
                {(profile.viewer_state === "following" || profile.follows_you) && (
                  <Link href={`/messages/${profile.id}`} className="profile__action profile__action--quiet">
                    <Icon name="navMessages" />
                    Message
                  </Link>
                )}
              </>
            )}
          </div>
        </div>

        {sealed ? (
          <div className="profile__section profile__section--sealed">
            <div className="profile__section-head">
              <span className="profile__section-num">01</span>
              Identity
              <span className="profile__section-rule" />
              <span className="profile__section-flag">Sealed</span>
            </div>
            <span className="profile__redacted-line" style={{ width: "72%" }} />
            <span className="profile__redacted-line" style={{ width: "54%" }} />
            <span className="profile__note">
              Date of birth is withheld by the server for this viewer
            </span>
          </div>
        ) : (
          (profile.email || profile.date_of_birth) && (
            <div className="profile__section">
              <div className="profile__section-head">
                <span className="profile__section-num">01</span>
                Identity
                <span className="profile__section-rule" />
              </div>
              {profile.email && (
                <div className="profile__field">
                  <span className="profile__field-label">Email</span>
                  <span className="profile__field-value">{profile.email}</span>
                </div>
              )}
              {profile.date_of_birth && (
                <div className="profile__field">
                  <span className="profile__field-label">Date of birth</span>
                  <span className="profile__field-value">{dotted(profile.date_of_birth)}</span>
                </div>
              )}
            </div>
          )
        )}

        {canSee && profile.about_me && (
          <div className="profile__section">
            <div className="profile__section-head">
              <span className="profile__section-num">02</span>
              About
              <span className="profile__section-rule" />
            </div>
            <p className="profile__about">{profile.about_me}</p>
          </div>
        )}

        <span className="profile__sig">
          Viewer state · {profile.viewer_state}
          {sealed && (
            <>
              <br />
              Clearance 00 · acceptance required
            </>
          )}
        </span>
      </aside>

      <div className="profile__main">
        <nav className={isEditing ? "profile__tabs profile__tabs--muted" : "profile__tabs"}>
          <button
            type="button"
            className={tab === "posts" ? "profile__tab is-active" : "profile__tab"}
            onClick={() => openTab("posts")}
          >
            <Icon name="tabPosts" />
            Posts
          </button>
          <TabButton
            label="Followers"
            icon="tabFollowers"
            count={profile.follower_count}
            sealed={sealed}
            active={tab === "followers"}
            onClick={() => openTab("followers")}
          />
          <TabButton
            label="Following"
            icon="tabFollowing"
            count={profile.following_count}
            sealed={sealed}
            active={tab === "following"}
            onClick={() => openTab("following")}
          />
        </nav>

        {sealed ? (
          <SealedPanel profile={profile} name={name} />
        ) : (
          <>
            {isEditing && (
              <EditProfileForm
                profile={profile}
                onCancel={() => setEditing(false)}
                onSaved={(updated) => {
                  setProfile((p) => (p ? { ...p, ...updated } : p));
                  setSessionUser({
                    id: profile.id,
                    email: profile.email ?? "",
                    first_name: profile.first_name,
                    last_name: profile.last_name,
                    nickname: updated.nickname,
                    avatar_path: updated.avatar_path,
                    is_public: updated.is_public,
                  });
                  setEditing(false);
                }}
              />
            )}

            {tab === "posts" && !isEditing && (
              <>
                <LogHead title="Activity log" aside={`${pad(posts.length, 2)} entries`} />
                {posts.length === 0 ? (
                  <EmptyLog isSelf={isSelf} name={name} />
                ) : (
                  <div className="profile__posts">
                    {posts.map((p) => (
                      <PostCard
                        key={p.id}
                        post={p}
                        onOpenComments={setThread}
                        onDeleted={(gone) => {
                          setPosts((prev) => prev.filter((x) => x.id !== gone.id));
                          setThread((open) => (open?.id === gone.id ? null : open));
                        }}
                      />
                    ))}
                  </div>
                )}
                {!allPostsLoaded && posts.length > 0 && (
                  <button
                    type="button"
                    className="feed__more"
                    onClick={loadOlderPosts}
                    disabled={loadingMore}
                  >
                    {loadingMore ? "Loading…" : "Load earlier posts"}
                  </button>
                )}
                {thread && (
                  <CommentDrawer
                    fixed
                    post={thread}
                    onClose={() => setThread(null)}
                    onCommented={(postID) =>
                      setPosts((prev) =>
                        prev.map((x) => (x.id === postID ? { ...x, comment_count: x.comment_count + 1 } : x))
                      )
                    }
                    onCommentDeleted={(postID) =>
                      setPosts((prev) =>
                        prev.map((x) =>
                          x.id === postID ? { ...x, comment_count: Math.max(0, x.comment_count - 1) } : x
                        )
                      )
                    }
                  />
                )}
              </>
            )}

            {tab === "followers" && !isEditing && (
              <ConnectionList
                title="Followers"
                users={followers}
                empty={isSelf ? "No one follows you yet." : `No one follows ${name} yet.`}
                action={
                  isSelf
                    ? {
                        label: "Remove",
                        ask: "Remove follower?",
                        run: async (u) => {
                          await api.delete(`/api/users/${u.id}/follower`);
                          setFollowers((prev) => prev && prev.filter((x) => x.id !== u.id));
                          setProfile((p) => (p ? { ...p, follower_count: Math.max(0, p.follower_count - 1) } : p));
                        },
                      }
                    : undefined
                }
              />
            )}

            {tab === "following" && !isEditing && (
              <ConnectionList
                title="Following"
                users={following}
                empty={isSelf ? "You are not following anyone yet." : `${name} is not following anyone yet.`}
                action={
                  isSelf
                    ? {
                        label: "Unfollow",
                        ask: "Unfollow?",
                        run: async (u) => {
                          await api.delete(`/api/users/${u.id}/follow`);
                          setFollowing((prev) => prev && prev.filter((x) => x.id !== u.id));
                          setProfile((p) => (p ? { ...p, following_count: Math.max(0, p.following_count - 1) } : p));
                        },
                      }
                    : undefined
                }
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}

function StatCell({
  label,
  value,
  sealed,
  active,
  onClick,
}: {
  label: string;
  value: number;
  sealed: boolean;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={active && !sealed ? "profile__stat is-active" : "profile__stat"}
      onClick={onClick}
      disabled={sealed}
    >
      {sealed ? (
        <span className="profile__stat-value profile__stat-value--redacted" aria-hidden />
      ) : (
        <span className="profile__stat-value">{value}</span>
      )}
      <span className="profile__stat-label">
        {label}
        {active && !sealed ? " ◂" : ""}
      </span>
    </button>
  );
}

function TabButton({
  label,
  icon,
  count,
  sealed,
  active,
  onClick,
}: {
  label: string;
  icon: IconName;
  count: number;
  sealed: boolean;
  active: boolean;
  onClick: () => void;
}) {
  const cls = ["profile__tab", active && !sealed ? "is-active" : "", sealed ? "is-locked" : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <button type="button" className={cls} onClick={onClick} disabled={sealed}>
      <Icon name={icon} />
      {label}
      <span className="profile__tab-count">
        {sealed ? <Icon name="profSealed" /> : count}
      </span>
    </button>
  );
}

function LogHead({ title, aside }: { title: string; aside: string }) {
  return (
    <div className="profile__log-head">
      {title}
      <span className="profile__log-rule" />
      <span className="profile__log-count">{aside}</span>
    </div>
  );
}

function EmptyLog({ isSelf, name }: { isSelf: boolean; name: string }) {
  return (
    <div className="profile__empty">
      <span className="profile__empty-mark" aria-hidden>
        <Icon name="empty" />
      </span>
      <span className="profile__empty-title">Log is empty</span>
      <p>
        {isSelf
          ? "No entries recorded on this file yet. Anything you post, public, followers-only, or private, lands here in order."
          : `${name} hasn't posted anything you can see yet.`}
      </p>
      {isSelf && (
        <Link href="/" className="profile__action">
          Create your first post
        </Link>
      )}
    </div>
  );
}

// A per-row action for your own lists: Unfollow on Following, Remove on
// Followers. run() does the request and updates the page; the row confirms
// first so one stray click can't drop a connection.
type ConnectionActionSpec = {
  label: string;
  ask: string;
  run: (user: UserSummary) => Promise<void>;
};

function ConnectionList({
  title,
  users,
  empty,
  action,
}: {
  title: string;
  users: UserSummary[] | null;
  empty: string;
  action?: ConnectionActionSpec;
}) {
  // null = still loading; [] = loaded and genuinely empty.
  if (users === null) {
    return <LogHead title={title} aside="loading…" />;
  }
  return (
    <>
      <LogHead title={title} aside={`${users.length} record${users.length === 1 ? "" : "s"}`} />
      {users.length === 0 ? (
        <div className="profile__empty">
          <span className="profile__empty-mark" aria-hidden>
            <Icon name="empty" />
          </span>
          <span className="profile__empty-title">No records</span>
          <p>{empty}</p>
        </div>
      ) : (
        <ul className="profile__list">
          {users.map((u) =>
            action ? (
              // The button can't live inside the link, so the row itself is the
              // card: link (avatar + name), then the action.
              <li key={u.id} className="profile__conn">
                <Link href={`/users/${u.id}`} className="profile__conn-link">
                  <Avatar user={u} className="sys-avatar" />
                  <span className="user-row__text">
                    <span className="user-row__name">{displayName(u)}</span>
                    <span className="user-row__handle">
                      {u.nickname ? `@${u.nickname}` : `${u.first_name} ${u.last_name}`}
                    </span>
                  </span>
                </Link>
                <ConnectionAction user={u} spec={action} />
              </li>
            ) : (
              <li key={u.id}>
                <Link href={`/users/${u.id}`} className="user-row">
                  <Avatar user={u} className="sys-avatar" />
                  <span className="user-row__text">
                    <span className="user-row__name">{displayName(u)}</span>
                    <span className="user-row__handle">
                      {u.nickname ? `@${u.nickname}` : `${u.first_name} ${u.last_name}`}
                    </span>
                  </span>
                </Link>
              </li>
            )
          )}
        </ul>
      )}
    </>
  );
}

function ConnectionAction({ user, spec }: { user: UserSummary; spec: ConnectionActionSpec }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      // On success the row is removed, so there is no state to reset here.
      await spec.run(user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong.");
      setBusy(false);
    }
  }

  if (!confirming) {
    return (
      <button type="button" className="profile__conn-action" onClick={() => setConfirming(true)}>
        {spec.label}
      </button>
    );
  }
  return (
    <span className="profile__conn-confirm" role="group" aria-label={spec.ask}>
      <span className="post__delete-ask">{spec.ask}</span>
      <button type="button" className="post__delete post__delete--yes" onClick={confirm} disabled={busy}>
        {busy ? "…" : spec.label}
      </button>
      <button type="button" className="post__delete post__delete--keep" onClick={() => setConfirming(false)} disabled={busy}>
        Keep
      </button>
      {error && <span className="post__delete-error">{error}</span>}
    </span>
  );
}

function SealedPanel({ profile, name }: { profile: Profile; name: string }) {
  return (
    <div className="profile__sealed-stage">
      <div className="profile__sealed-ghosts" aria-hidden>
        <div className="profile__ghost">
          <div className="profile__ghost-head">
            <span className="profile__ghost-avatar" />
            <span className="profile__ghost-bar" style={{ width: 130 }} />
          </div>
          <span className="profile__ghost-bar" />
          <span className="profile__ghost-bar" style={{ width: "82%" }} />
          <span className="profile__ghost-bar" style={{ width: "46%" }} />
        </div>
        <div className="profile__ghost">
          <div className="profile__ghost-head">
            <span className="profile__ghost-avatar" />
            <span className="profile__ghost-bar" style={{ width: 130 }} />
          </div>
          <span className="profile__ghost-block" />
          <span className="profile__ghost-bar" style={{ width: "60%" }} />
        </div>
      </div>

      <div className="profile__sealed">
        <div className="profile__sealed-inner">
          <span className="profile__sealed-mark" aria-hidden>
            <Icon name="profSealed" />
          </span>
          <span className="profile__sealed-title">Access restricted</span>
          <span className="profile__sealed-code">Clearance 00 · subject file sealed</span>
          <p className="profile__sealed-note">
            {profile.viewer_state === "requested"
              ? `Your follow request is waiting on ${name}. Once it's accepted, their posts, about and connections open here.`
              : `${name} keeps this profile private. Send a follow request  once it's accepted, their posts, about and connections open here.`}
          </p>

          <div className="profile__sealed-keys">
            <span className="profile__sealed-key">
              Posts
              <span className="profile__sealed-key-rule" />
            </span>
            <span className="profile__sealed-key">
              About · contact
              <span className="profile__sealed-key-rule" />
            </span>
            <span className="profile__sealed-key">
              Followers · following
              <span className="profile__sealed-key-rule" />
            </span>
          </div>

          <span className="profile__note">
            {profile.viewer_state === "requested"
              ? "Request sent · awaiting acceptance"
              : "Use the request button in the subject file"}
          </span>
        </div>
      </div>
    </div>
  );
}

function deltaFor(prev: ViewerState, next: ViewerState): number {
  const wasFollowing = prev === "following";
  const isFollowing = next === "following";
  if (wasFollowing === isFollowing) return 0;
  return isFollowing ? 1 : -1;
}

type UpdateResult = {
  nickname: string | null;
  is_public: boolean;
  avatar_path: string | null;
  about_me: string | null;
};

function EditProfileForm({
  profile,
  onSaved,
  onCancel,
}: {
  profile: Profile;
  onSaved: (result: UpdateResult) => void;
  onCancel: () => void;
}) {
  const [isPublic, setIsPublic] = useState(profile.is_public);
  const [nickname, setNickname] = useState(profile.nickname ?? "");
  const [aboutMe, setAboutMe] = useState(profile.about_me ?? "");
  const [avatar, setAvatar] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [askVisibility, setAskVisibility] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Visibility is the one field on this form whose change cannot be quietly
    // taken back: going public republishes every followers-only post to
    // everyone signed in, and it sits one click away from Save. Deleting a
    // post, a comment, a group, or unfollowing all ask first; so does this.
    if (isPublic !== profile.is_public && !askVisibility) {
      setAskVisibility(true);
      return;
    }
    setAskVisibility(false);
    setSaving(true);
    setError(null);
    try {
      const avatarPath = avatar ? (await api.upload("avatar", avatar)).path : undefined;

      const result = await api.patch<UpdateResult>(`/api/users/${profile.id}`, {
        is_public: isPublic,
        nickname: nickname.trim() === "" ? null : nickname,
        about_me: aboutMe.trim() === "" ? null : aboutMe,
        avatar_path: avatarPath,
      });
      onSaved(result);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="profile-edit" onSubmit={handleSubmit}>
      <div className="profile-edit__inner">
        <div className="profile-edit__head">
          <div className="profile-edit__banner">Edit profile</div>
          <span className="profile-edit__status">Awaiting commit</span>
        </div>

        {error && (
          <p className="profile-edit__error">
            <span aria-hidden>!</span>
            {error}
          </p>
        )}

        <div className="profile-edit__section">
          <span className="profile-edit__legend">
            <span className="profile-edit__legend-num">01</span> Visibility
            <span className="profile-edit__legend-aside">public or private</span>
          </span>
          <div className="profile-edit__toggle">
            <button
              type="button"
              className={isPublic ? "profile-edit__toggle-opt is-on" : "profile-edit__toggle-opt"}
              onClick={() => setIsPublic(true)}
              aria-pressed={isPublic}
            >
              {isPublic ? "◆ Public" : "◇ Public"}
            </button>
            <button
              type="button"
              className={!isPublic ? "profile-edit__toggle-opt is-on" : "profile-edit__toggle-opt"}
              onClick={() => setIsPublic(false)}
              aria-pressed={!isPublic}
            >
              {!isPublic ? "◆ Private" : "◇ Private"}
            </button>
          </div>
          <span className="profile-edit__note">
            Private profile hides posts, about and connections from non-followers
          </span>
          {askVisibility && isPublic !== profile.is_public && (
            <div className="post__confirm" role="group" aria-label="Confirm the visibility change">
              <span className="post__delete-ask">
                {isPublic
                  ? "Make your profile public? Everyone signed in will see your posts, about and connections."
                  : "Make your profile private? Only your followers will see your posts, about and connections."}
              </span>
              <span className="alerts__confirm-actions">
                <button type="submit" className="post__delete post__delete--yes" disabled={saving}>
                  {saving ? "Saving…" : isPublic ? "Make public" : "Make private"}
                </button>
                <button
                  type="button"
                  className="post__delete post__delete--keep"
                  autoFocus
                  onClick={() => {
                    setIsPublic(profile.is_public);
                    setAskVisibility(false);
                  }}
                >
                  Keep {profile.is_public ? "public" : "private"}
                </button>
              </span>
            </div>
          )}
        </div>

        <div className="profile-edit__section">
          <label className="profile-edit__legend" htmlFor="profile-nickname">
            <span className="profile-edit__legend-num">02</span> Nickname
            <span className="profile-edit__legend-aside">optional</span>
          </label>
          <input
            id="profile-nickname"
            type="text"
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
          />
        </div>

        <div className="profile-edit__section">
          <label className="profile-edit__legend" htmlFor="profile-about">
            <span className="profile-edit__legend-num">03</span> About me
            <span className="profile-edit__legend-aside">{aboutMe.length} / 1000</span>
          </label>
          <textarea
            id="profile-about"
            rows={4}
            maxLength={1000}
            value={aboutMe}
            onChange={(e) => setAboutMe(e.target.value)}
          />
        </div>

        <div className="profile-edit__section">
          <span className="profile-edit__legend">
            <span className="profile-edit__legend-num">04</span> Avatar
            <span className="profile-edit__legend-aside">optional</span>
          </span>
          <label className="profile-edit__file">
            <span className="profile-edit__file-mark sys-avatar" aria-hidden>
              {displayName(profile).charAt(0).toUpperCase()}
            </span>
            <span className="profile-edit__file-copy">
              <span className="profile-edit__file-name">
                {avatar ? avatar.name : "No file selected  keep current avatar"}
              </span>
              <span className="profile-edit__file-types">JPEG | PNG | GIF</span>
            </span>
            <span className="profile-edit__browse">Browse</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/gif"
              onChange={(e) => setAvatar(e.target.files?.[0] ?? null)}
            />
          </label>
        </div>

        <div className="profile-edit__commit">
          <button type="submit" className="profile-edit__submit" disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </button>
          <button type="button" className="profile-edit__cancel" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </form>
  );
}
