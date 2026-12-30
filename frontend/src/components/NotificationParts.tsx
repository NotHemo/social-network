"use client";

// Pieces every notification view is built from: the sender's avatar with a
// kind icon on its corner, the sentence, and Accept/Decline for the kinds
// that ask you something (follow requests, group invitations and join
// requests). The bell, the live banners and the notifications page arrange
// them differently but never word or wire them differently.

import { useState } from "react";
import { api, ApiError } from "@/lib/apiClient";
import { announceFollowRequestHandled } from "@/lib/followRequests";
import { changeNotifications } from "@/lib/notifications";
import { displayName } from "@/lib/userDisplay";
import { Avatar } from "@/components/Avatar";
import { NotificationGlyph, type GlyphKind } from "@/components/NotificationGlyph";
import { followRequesterOf, type NotificationDescription } from "@/lib/describeNotification";
import type {
  AppNotification,
  FollowRequestPayload,
  GroupInvitationPayload,
  GroupJoinRequestPayload,
  UserSummary,
} from "@/types/social";

export function NotificationAvatar({ actor, kind }: { actor: UserSummary | null; kind: GlyphKind }) {
  return (
    <span className={`note-avatar note-avatar--${kind}`}>
      {actor ? (
        <Avatar user={actor} className="sys-avatar note-avatar__img" />
      ) : (
        <span className="user-row__avatar sys-avatar note-avatar__img note-avatar__img--system" aria-hidden>
          <NotificationGlyph kind="bell" className="note-avatar__bell" />
        </span>
      )}
      <span className="note-avatar__kind" aria-hidden>
        <NotificationGlyph kind={kind} />
      </span>
    </span>
  );
}

export function NotificationText({ description }: { description: NotificationDescription }) {
  return (
    <>
      {description.actor && <strong className="note-text__actor">{displayName(description.actor)}</strong>}
      {description.actor && " "}
      {description.segments.map((segment, i) =>
        typeof segment === "string" ? (
          <span key={i}>{segment}</span>
        ) : (
          <strong key={i} className="note-text__target">
            {segment.strong}
          </strong>
        ),
      )}
    </>
  );
}

type Endpoint = { path: string; accept: string; decline: string };

function endpointFor(n: AppNotification): Endpoint | null {
  const p = n.payload as Record<string, unknown> | null;
  switch (n.type) {
    case "follow_request": {
      const id = (p as FollowRequestPayload | null)?.request_id;
      return typeof id === "number" ? { path: `/api/follow-requests/${id}`, accept: "accept", decline: "decline" } : null;
    }
    case "group_invitation": {
      const id = (p as GroupInvitationPayload | null)?.invitation_id;
      return typeof id === "number"
        ? { path: `/api/group-invitations/${id}`, accept: "accept", decline: "decline" }
        : null;
    }
    case "group_join_request": {
      const id = (p as GroupJoinRequestPayload | null)?.request_id;
      return typeof id === "number" ? { path: `/api/group-requests/${id}`, accept: "accept", decline: "reject" } : null;
    }
    default:
      return null;
  }
}

export function hasNotificationActions(n: AppNotification): boolean {
  return endpointFor(n) !== null;
}

// Answering removes the notification: it has done its job. A 404 means it
// was already answered somewhere else, so it is cleared the same way instead
// of getting stuck.
export function NotificationActions({ notification }: { notification: AppNotification }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [settled, setSettled] = useState(false);
  const endpoint = endpointFor(notification);
  if (!endpoint) return null;

  function finish() {
    const requester = followRequesterOf(notification);
    if (requester !== null) announceFollowRequestHandled(requester);
    changeNotifications([notification.id], "delete").catch(() => {
      // Already reloaded by the store; nothing more to do here.
    });
  }

  async function respond(accept: boolean) {
    if (!endpoint) return;
    setBusy(true);
    setError(null);
    try {
      await api.post(`${endpoint.path}/${accept ? endpoint.accept : endpoint.decline}`);
      finish();
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        finish();
        return;
      }
      setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
      // 409: they already joined the other way. Nothing is left to answer,
      // so the buttons go and the reason stays (the server has cleared it).
      if (err instanceof ApiError && err.status === 409) {
        setSettled(true);
        return;
      }
      setBusy(false);
    }
  }

  return (
    <span className="alert__actions note-actions">
      {!settled && (
        <>
          <button type="button" className="btn-ice" onClick={() => respond(true)} disabled={busy}>
            Accept
          </button>
          <button type="button" className="btn-ghost" onClick={() => respond(false)} disabled={busy}>
            Decline
          </button>
        </>
      )}
      {error && <span className="note-actions__error">{error}</span>}
    </span>
  );
}
