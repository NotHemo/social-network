  "use client";

// Group detail. The group header is visible to anyone signed in that is how
// a non-member finds a group to ask to join. Everything below it (members,
// events, posts) returns 404 to a non-member, so those sections only render
// once viewer_state says we are in.

import { use, useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/apiClient";
import { useNow } from "@/lib/clock";
import { dateFromDMYTime, maskDMYTime } from "@/lib/dateFormat";
import { useAuth } from "@/context/AuthContext";
import { PostCard } from "@/components/PostCard";
import { CommentDrawer } from "@/components/CommentDrawer";
import { PostComposer } from "@/components/PostComposer";
import { StatusScreen } from "@/components/StatusScreen";
import { EventCard } from "@/components/EventCard";
import { UserSummaryRow, displayName } from "@/components/UserSummaryRow";
import { Icon, type IconName } from "@/components/Icon";
import {
  GROUP_CATEGORIES,
  type Group,
  type GroupCategory,
  type GroupEvent,
  type GroupRequest,
  type Page,
  type Post,
  type UserSummary,
} from "@/types/social";

type Tab = "posts" | "events" | "members";

const TAB_ICON: Record<Tab, IconName> = {
  posts: "groupPosts",
  events: "groupEvents",
  members: "groupMembers",
};

export default function GroupPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { user } = useAuth();

  const [group, setGroup] = useState<Group | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loadedForID, setLoadedForID] = useState<string | null>(null);
  const loading = loadedForID !== id;

  const [tab, setTab] = useState<Tab>("posts");
  const [posts, setPosts] = useState<Post[] | null>(null);
  // The post whose comments are open, in the same drawer the feed uses.
  const [thread, setThread] = useState<Post | null>(null);
  const [events, setEvents] = useState<GroupEvent[] | null>(null);
  const [members, setMembers] = useState<UserSummary[] | null>(null);
  const [requests, setRequests] = useState<GroupRequest[] | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);

  const isMember = group?.viewer_state === "member" || group?.viewer_state === "creator";
  const isCreator = group?.viewer_state === "creator";

  const reloadGroup = useCallback(async () => {
    const fresh = await api.get<Group>(`/api/groups/${id}`);
    setGroup(fresh);
    // Membership may have just changed, so make the gated sections refetch.
    setPosts(null);
    setEvents(null);
    setMembers(null);
  }, [id]);

  useEffect(() => {
    let ignore = false;

    api
      .get<Group>(`/api/groups/${id}`)
      .then((g) => {
        if (ignore) return;
        setGroup(g);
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

  // Members-only sections, loaded the first time their tab is opened.
  useEffect(() => {
    if (!isMember) return;
    let ignore = false;

    if (tab === "posts" && posts === null) {
      api
        .get<Page<Post>>(`/api/groups/${id}/posts`)
        .then((p) => !ignore && setPosts(p.items))
        .catch(() => !ignore && setPosts([]));
    }
    if (tab === "events" && events === null) {
      api
        .get<GroupEvent[]>(`/api/groups/${id}/events`)
        .then((list) => !ignore && setEvents(list))
        .catch(() => !ignore && setEvents([]));
    }
    if (tab === "members" && members === null) {
      api
        .get<UserSummary[]>(`/api/groups/${id}/members`)
        .then((list) => !ignore && setMembers(list))
        .catch(() => !ignore && setMembers([]));
    }

    return () => {
      ignore = true;
    };
  }, [tab, id, isMember, posts, events, members]);

  // Pending join requests, creator only.
  useEffect(() => {
    if (!isCreator || requests !== null) return;
    let ignore = false;
    api
      .get<GroupRequest[]>(`/api/groups/${id}/requests`)
      .then((list) => !ignore && setRequests(list))
      .catch(() => !ignore && setRequests([]));
    return () => {
      ignore = true;
    };
  }, [isCreator, id, requests]);

  // A 409 means they already joined by accepting an invitation; a 404 that
  // it was answered elsewhere. Either way the row is stale and goes, but the
  // 409 is said out loud rather than passing for a successful answer.
  async function answerRequest(req: GroupRequest, accept: boolean) {
    setRequestError(null);
    try {
      await api.post(`/api/group-requests/${req.id}/${accept ? "accept" : "reject"}`);
    } catch (err) {
      if (!(err instanceof ApiError) || (err.status !== 404 && err.status !== 409)) {
        setRequestError(err instanceof ApiError ? err.message : "Something went wrong.");
        return;
      }
      if (err.status === 409) setRequestError(`${displayName(req.requester)} is already in the group.`);
    }
    setRequests((prev) => prev?.filter((r) => r.id !== req.id) ?? null);
    await reloadGroup().catch(() => {});
  }

  if (loading) return null;
  if (notFound || !group) {
    return (
      <StatusScreen
        status={404}
        title="Group not found"
        detail="This group does not exist, or it was disbanded."
      />
    );
  }

  return (
    <div className="group">
      <GroupHeader group={group} onChanged={reloadGroup} />

      {isCreator && requests && requests.length > 0 && (
        <section className="group__section">
          <h2 className="sys-heading">Join requests</h2>
          <ul className="sys-list">
            {requests.map((req) => (
              <li key={req.id} className="sys-row">
                <UserSummaryRow user={req.requester} />
                <span className="sys-actions">
                  <button type="button" className="sys-btn" onClick={() => answerRequest(req, true)}>
                    Accept
                  </button>
                  <button
                    type="button"
                    className="sys-btn sys-btn--ghost sys-btn--danger"
                    onClick={() => answerRequest(req, false)}
                  >
                    Reject
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {isCreator && requestError && <p className="sys-error">{requestError}</p>}

      {!isMember ? (
        <p className="group__gated">
          Join this group to see its posts, events and members.
        </p>
      ) : (
        <>
          <nav className="sys-tabs">
            {(["posts", "events", "members"] as Tab[]).map((t) => (
              <button
                key={t}
                type="button"
                className={tab === t ? "is-active" : ""}
                onClick={() => setTab(t)}
              >
                <Icon name={TAB_ICON[t]} />
                {t}
              </button>
            ))}
          </nav>

          {tab === "posts" && (
            <section className="group__section">
              <PostComposer
                groupID={group.id}
                onCreated={(post) => setPosts((prev) => [post, ...(prev ?? [])])}
              />
              {posts?.length === 0 && <p className="sys-empty">No posts in this group yet</p>}
              {posts?.map((post) => (
                <PostCard
                  key={post.id}
                  post={post}
                  onOpenComments={setThread}
                  onDeleted={(gone) => {
                    setPosts((prev) => prev && prev.filter((x) => x.id !== gone.id));
                    setThread((open) => (open?.id === gone.id ? null : open));
                  }}
                />
              ))}
              {thread && (
                <CommentDrawer
                  fixed
                  post={thread}
                  onClose={() => setThread(null)}
                  onCommented={(postID) =>
                    setPosts(
                      (prev) =>
                        prev &&
                        prev.map((x) => (x.id === postID ? { ...x, comment_count: x.comment_count + 1 } : x)),
                    )
                  }
                  onCommentDeleted={(postID) =>
                    setPosts(
                      (prev) =>
                        prev &&
                        prev.map((x) =>
                          x.id === postID ? { ...x, comment_count: Math.max(0, x.comment_count - 1) } : x,
                        ),
                    )
                  }
                />
              )}
            </section>
          )}

          {tab === "events" && (
            <section className="group__section">
              <EventComposer
                groupID={group.id}
                onCreated={(event) => setEvents((prev) => [...(prev ?? []), event])}
              />
              {events?.length === 0 && <p className="sys-empty">No events scheduled</p>}
              {/* The key carries the tallies on purpose: EventCard keeps the
                  answer in local state so the buttons respond instantly, and
                  without this a card re-rendered after a refetch would keep
                  showing the counts it was first given. */}
              {events?.map((event) => (
                <EventCard
                  key={`${event.id}:${event.going_count}:${event.not_going_count}:${event.viewer_response ?? ""}`}
                  event={event}
                />
              ))}
            </section>
          )}

          {tab === "members" && (
            <section className="group__section">
              <h2 className="sys-heading">Roster</h2>
              {/* Two columns, the way the status window lays out its stats. */}
              <div className="sys-grid">
                {members?.map((member) => (
                  <div key={member.id} className="sys-row">
                    <UserSummaryRow user={member} />
                  </div>
                ))}
              </div>
              {user && <InviteBox groupID={group.id} meID={user.id} members={members ?? []} />}
            </section>
          )}
        </>
      )}
    </div>
  );
}

// GroupHeader carries the one action button, chosen from viewer_state alone,
// and doubles as the creator's edit surface.
function GroupHeader({ group, onChanged }: { group: Group; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  async function act(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  const created = new Date(group.created_at);
  const STATUS: Record<string, string> = {
    none: "Guest",
    requested: "Request pending",
    invited: "Invited",
    member: "Member",
    creator: "Owner",
  };

  if (editing) {
    return (
      <GroupEditor
        group={group}
        onDone={async (changed) => {
          if (changed) await onChanged();
          setEditing(false);
        }}
      />
    );
  }

  return (
    <header className="sys-frame group__header">
      <h1 className="sys-title">{group.title}</h1>
      <p className="sys-subtitle">System &middot; Guild Record</p>

      {group.description && <p className="group__description">{group.description}</p>}

      <div className="sys-readout">
        <div className="sys-figure">
          <span className="sys-figure__value">{group.member_count}</span>
          <span className="sys-figure__label">
            {group.member_count === 1 ? "Member" : "Members"}
          </span>
        </div>
        <div className="sys-pairs">
          <div className="sys-pair">
            <span className="sys-pair__k">Owner</span>
            <Link href={`/users/${group.creator.id}`} className="sys-pair__v sys-link">
              {displayName(group.creator)}
            </Link>
          </div>
          <div className="sys-pair">
            <span className="sys-pair__k">Category</span>
            <span className="sys-pair__v">{group.category}</span>
          </div>
          <div className="sys-pair">
            <span className="sys-pair__k">Status</span>
            <span className="sys-pair__v">{STATUS[group.viewer_state]}</span>
          </div>
          <div className="sys-pair">
            <span className="sys-pair__k">Formed</span>
            <span className="sys-pair__v">{created.toLocaleDateString()}</span>
          </div>
        </div>
      </div>

      <div className="group__action">
        {group.viewer_state === "none" && (
          <button
            type="button"
            className="sys-btn sys-btn--block"
            disabled={busy}
            onClick={() => act(() => api.post(`/api/groups/${group.id}/join`))}
          >
            Request to join
          </button>
        )}
        {group.viewer_state === "requested" && <p className="group__note">Request pending</p>}
        {group.viewer_state === "invited" && (
          <p className="group__note">
            You have been invited &mdash; answer it on the <Link href="/groups">groups page</Link>.
          </p>
        )}
        {group.viewer_state === "member" && (
          <button
            type="button"
            className="sys-btn sys-btn--ghost sys-btn--danger"
            disabled={busy}
            onClick={() => act(() => api.delete(`/api/groups/${group.id}/members/me`))}
          >
            Leave group
          </button>
        )}
        {/* The creator has no leave button on purpose: the backend answers 409,
            because a group with no creator has nobody to accept join requests. */}
        {group.viewer_state === "creator" && (
          <button type="button" className="sys-btn" onClick={() => setEditing(true)}>
            Edit group
          </button>
        )}
        {error && <p className="sys-error">{error}</p>}
      </div>
    </header>
  );
}

// GroupEditor is the creator-only edit form. It replaces the header in place
// rather than opening a dialog, so the fields sit where the values were.
function GroupEditor({
  group,
  onDone,
}: {
  group: Group;
  onDone: (changed: boolean) => Promise<void>;
}) {
  const [title, setTitle] = useState(group.title);
  const [description, setDescription] = useState(group.description);
  const [category, setCategory] = useState<GroupCategory>(group.category);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Two-step rather than a browser confirm(): deleting cascades to the
  // group's posts, events and messages, so it should take a deliberate
  // second click that names what is about to happen.
  const [confirming, setConfirming] = useState(false);
  const router = useRouter();

  async function destroy() {
    setBusy(true);
    setError(null);
    try {
      await api.delete(`/api/groups/${group.id}`);
      router.replace("/groups");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong.");
      setBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.patch(`/api/groups/${group.id}`, { title, description, category });
      await onDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong.");
      setBusy(false);
    }
  }

  return (
    <form className="sys-frame group__header sys-form" onSubmit={submit}>
      <h1 className="sys-title">Edit group</h1>
      <p className="sys-subtitle">System &middot; Guild Record</p>

      <div>
        <label className="sys-label" htmlFor="edit-title">
          Title
        </label>
        <input
          id="edit-title"
          className="sys-input"
          type="text"
          value={title}
          maxLength={100}
          required
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
      <div>
        <label className="sys-label" htmlFor="edit-description">
          Description
        </label>
        <textarea
          id="edit-description"
          className="sys-textarea"
          value={description}
          maxLength={1000}
          rows={3}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
      <div>
        <label className="sys-label" htmlFor="edit-category">
          Category
        </label>
        <select
          id="edit-category"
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

      <div className="sys-actions">
        <button type="submit" className="sys-btn" disabled={busy || !title.trim()}>
          {busy ? "Saving\u2026" : "Save"}
        </button>
        <button
          type="button"
          className="sys-btn sys-btn--ghost"
          disabled={busy}
          onClick={() => onDone(false)}
        >
          Cancel
        </button>
      </div>

      <div className="group__danger">
        {!confirming ? (
          <button
            type="button"
            className="sys-btn sys-btn--ghost sys-btn--danger sys-btn--sm"
            disabled={busy}
            onClick={() => setConfirming(true)}
          >
            Delete group
          </button>
        ) : (
          <>
            <p className="sys-error">
              Deleting removes this group and every post, event and message in
              it. This cannot be undone.
            </p>
            <div className="sys-actions">
              <button
                type="button"
                className="sys-btn sys-btn--danger sys-btn--sm"
                disabled={busy}
                onClick={destroy}
              >
                {busy ? "Deleting…" : "Yes, delete it"}
              </button>
              <button
                type="button"
                className="sys-btn sys-btn--ghost sys-btn--sm"
                disabled={busy}
                onClick={() => setConfirming(false)}
              >
                Keep it
              </button>
            </div>
          </>
        )}
      </div>
      {error && <p className="sys-error">{error}</p>}
    </form>
  );
}

// EventComposer creates an event. The when field is a dd/mm/yyyy hh:mm mask
// rather than datetime-local, which renders in the browser's locale; the
// typed local time is converted to a real instant before being sent.
function EventComposer({ groupID, onCreated }: { groupID: number; onCreated: (e: GroupEvent) => void }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [when, setWhen] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The shared clock rather than Date.now(): reading the wall clock straight
  // from render is impure, and this ticks the message off by itself once a
  // date the user picked slips into the past while the form is still open.
  const now = useNow();
  const eventAt = useMemo(() => dateFromDMYTime(when), [when]);
  // Only complain once the field is full, so it stays quiet mid-typing. A
  // date in the past is refused for the same reason the server refuses it:
  // the RSVP buttons would be live on something nobody can attend.
  const whenProblem =
    when.length !== 16
      ? ""
      : !eventAt
        ? "Enter a real date and time"
        : eventAt.getTime() <= now
          ? "Pick a date and time in the future"
          : "";

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await api.post<GroupEvent>(`/api/groups/${groupID}/events`, {
        title,
        description,
        event_at: eventAt!.toISOString(),
      });
      onCreated(created);
      setTitle("");
      setDescription("");
      setWhen("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="sys-panel sys-form" onSubmit={submit}>
      <h3 className="sys-heading">New event</h3>
      <div>
        <label className="sys-label" htmlFor="event-title">
          Title
        </label>
        <input
          id="event-title"
          className="sys-input"
          type="text"
          placeholder="name the event"
          value={title}
          maxLength={100}
          required
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
      <div>
        <label className="sys-label" htmlFor="event-description">
          Description
        </label>
        <textarea
          id="event-description"
          className="sys-textarea"
          placeholder="what is happening"
          value={description}
          maxLength={1000}
          rows={2}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
      <div>
        <label className="sys-label" htmlFor="event-when">
          When
        </label>
        <input
          id="event-when"
          className="sys-input"
          type="text"
          inputMode="numeric"
          placeholder="dd/mm/yyyy hh:mm"
          maxLength={16}
          value={when}
          required
          onChange={(e) => setWhen(maskDMYTime(e.target.value))}
        />
        {whenProblem && <span className="sys-field-error">{whenProblem}</span>}
      </div>
      {/* The two answers are fixed, so the form states them rather than
          asking for them: members get exactly these options. */}
      <p className="sys-empty">
        Members will answer <strong>Going</strong> or <strong>Not going</strong>
      </p>
      <button
        type="submit"
        className="sys-btn sys-btn--block"
        disabled={busy || !title.trim() || !eventAt || whenProblem !== ""}
      >
        {busy ? "Creating…" : "Create event"}
      </button>
      {error && <p className="sys-error">{error}</p>}
    </form>
  );
}

function InviteBox({ groupID, meID, members }: { groupID: number; meID: number; members: UserSummary[] }) {
  const [candidates, setCandidates] = useState<UserSummary[] | null>(null);
  const [invited, setInvited] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    // Both directions belong here. The subject's wording is "invite one of
    // your followers", and listing only the people I follow hid every
    // follower I had not followed back -- with no other invite surface in the
    // app, those people simply could not be invited. The server asks for no
    // follow relationship at all, so this list is the narrower rule.
    Promise.all([
      api.get<UserSummary[]>(`/api/users/${meID}/followers`),
      api.get<UserSummary[]>(`/api/users/${meID}/following`),
    ])
      .then(([followers, following]) => {
        if (ignore) return;
        const byID = new Map<number, UserSummary>();
        [...followers, ...following].forEach((u) => byID.set(u.id, u));
        setCandidates([...byID.values()]);
      })
      .catch(() => !ignore && setCandidates([]));
    return () => {
      ignore = true;
    };
  }, [meID]);

  const memberIDs = new Set(members.map((m) => m.id));
  const invitable = (candidates ?? []).filter((c) => !memberIDs.has(c.id));

  async function invite(userID: number) {
    setError(null);
    try {
      await api.post(`/api/groups/${groupID}/invite`, { user_id: userID });
      setInvited((prev) => new Set(prev).add(userID));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong.");
    }
  }

  if (candidates === null) return null;

  return (
    <div className="group__section group__invite">
      <h3 className="sys-heading">Invite a follower or someone you follow</h3>
      {invitable.length === 0 ? (
        <p className="sys-empty">Everyone you are connected with is already in this group</p>
      ) : (
        <ul className="sys-list">
          {invitable.map((candidate) => (
            <li key={candidate.id} className="sys-row">
              <UserSummaryRow user={candidate} />
              <button
                type="button"
                className="sys-btn"
                disabled={invited.has(candidate.id)}
                onClick={() => invite(candidate.id)}
              >
                {invited.has(candidate.id) ? "Invited" : "Invite"}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="sys-error">{error}</p>}
    </div>
  );
}
