// What a notification says, in one place, so the bell, the live banners and
// the notifications page all word it the same way: who did it, what they
// did, and where clicking it goes.

import { displayName } from "@/lib/userDisplay";
import type {
  AppNotification,
  FollowAcceptedPayload,
  FollowRequestPayload,
  GroupEventCreatedPayload,
  GroupInvitationPayload,
  GroupJoinRequestPayload,
  NewFollowerPayload,
  PostCommentPayload,
  PostVotePayload,
  UserSummary,
} from "@/types/social";

export type NotificationKind =
  | "follow"
  | "accepted"
  | "invite"
  | "join"
  | "event"
  | "like"
  | "dislike"
  | "comment"
  | "other";

// Plain text, or a name to emphasise (a group, an event).
export type Segment = string | { strong: string };

export type NotificationDescription = {
  kind: NotificationKind;
  // Short tag, e.g. "Follow request".
  label: string;
  actor: UserSummary | null;
  // Follows the actor's name: "wants to join", { strong: "Ahjin Guild" }.
  segments: Segment[];
  // A second line when there is more to say, e.g. when an event happens.
  detail: string | null;
  href: string | null;
};

// Payloads come from the server as untyped JSON, and an old or unexpected
// row must not break the list, so every field is read defensively.
function user(value: unknown): UserSummary | null {
  const u = value as UserSummary | null | undefined;
  return u && typeof u.id === "number" ? u : null;
}

function text(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() !== "" ? value : fallback;
}

function eventTime(iso: unknown): string | null {
  if (typeof iso !== "string") return null;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  return at.toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function describeNotification(n: AppNotification): NotificationDescription {
  const p = (n.payload ?? {}) as Record<string, unknown>;

  switch (n.type) {
    case "follow_request": {
      const actor = user((p as FollowRequestPayload).requester);
      return {
        kind: "follow",
        label: "Follow request",
        actor,
        segments: ["wants to follow you"],
        detail: null,
        href: actor ? `/users/${actor.id}` : null,
      };
    }
    case "new_follower": {
      const actor = user((p as NewFollowerPayload).follower);
      return {
        kind: "follow",
        label: "New follower",
        actor,
        segments: ["started following you"],
        detail: null,
        href: actor ? `/users/${actor.id}` : null,
      };
    }
    case "post_liked":
    case "post_disliked": {
      const payload = p as PostVotePayload;
      const liked = n.type === "post_liked";
      return {
        kind: liked ? "like" : "dislike",
        label: liked ? "Post liked" : "Post disliked",
        actor: user(payload.voter),
        // Posts written before titles existed have none.
        segments: [liked ? "liked " : "disliked ", { strong: text(payload.post_title, "your post") }],
        detail: null,
        href: typeof payload.post_id === "number" ? `/posts/${payload.post_id}` : null,
      };
    }
    case "post_commented": {
      const payload = p as PostCommentPayload;
      return {
        kind: "comment",
        label: "New comment",
        actor: user(payload.commenter),
        segments: ["commented on ", { strong: text(payload.post_title, "your post") }],
        detail: null,
        href: typeof payload.post_id === "number" ? `/posts/${payload.post_id}` : null,
      };
    }
    case "follow_accepted": {
      const actor = user((p as FollowAcceptedPayload).user);
      return {
        kind: "accepted",
        label: "Follow accepted",
        actor,
        segments: ["accepted your follow request"],
        detail: null,
        href: actor ? `/users/${actor.id}` : null,
      };
    }
    case "group_invitation": {
      const payload = p as GroupInvitationPayload;
      return {
        kind: "invite",
        label: "Group invitation",
        actor: user(payload.inviter),
        segments: ["invited you to join ", { strong: text(payload.group_title, "a group") }],
        detail: null,
        // Invitations are answered on the groups page.
        href: "/groups",
      };
    }
    case "group_join_request": {
      const payload = p as GroupJoinRequestPayload;
      return {
        kind: "join",
        label: "Join request",
        actor: user(payload.requester),
        segments: ["wants to join ", { strong: text(payload.group_title, "your group") }],
        detail: null,
        href: typeof payload.group_id === "number" ? `/groups/${payload.group_id}` : null,
      };
    }
    case "group_event_created": {
      const payload = p as GroupEventCreatedPayload;
      const when = eventTime(payload.event_at);
      return {
        kind: "event",
        label: "New event",
        actor: user(payload.creator),
        segments: [
          "created ",
          { strong: text(payload.event_title, "an event") },
          " in ",
          { strong: text(payload.group_title, "your group") },
        ],
        detail: when ? `Happens ${when}` : null,
        href: typeof payload.group_id === "number" ? `/groups/${payload.group_id}` : null,
      };
    }
    default:
      return {
        kind: "other",
        label: n.type.replace(/_/g, " "),
        actor: null,
        segments: ["You have a new notification"],
        detail: null,
        href: null,
      };
  }
}

// The whole sentence as text, for screen readers and titles.
export function notificationSentence(d: NotificationDescription): string {
  const rest = d.segments.map((s) => (typeof s === "string" ? s : s.strong)).join("");
  return d.actor ? `${displayName(d.actor)} ${rest}` : rest;
}

// The requester a follow_request notification is about; null for any other type.
export function followRequesterOf(n: AppNotification): number | null {
  if (n.type !== "follow_request") return null;
  return user((n.payload as FollowRequestPayload | null)?.requester)?.id ?? null;
}
