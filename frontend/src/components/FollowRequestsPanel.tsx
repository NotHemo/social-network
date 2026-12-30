"use client";

// Your pending follow requests, in the right rail: live, and kept in step
// with the notification bell (answering one in either place clears it in
// both). Shown only when there is something to answer, or when the profile
// is private and requests can arrive at all.

import { useEffect, useState } from "react";
import { api } from "@/lib/apiClient";
import { wsClient } from "@/lib/wsClient";
import { announceFollowRequestHandled, onFollowRequestHandled } from "@/lib/followRequests";
import { useAuth } from "@/context/AuthContext";
import { Avatar } from "@/components/Avatar";
import { displayName } from "@/lib/userDisplay";
import type { AppNotification, FollowRequest, FollowRequestPayload } from "@/types/social";

export function FollowRequestsPanel() {
  const { user } = useAuth();
  const userID = user?.id;

  const [requests, setRequests] = useState<FollowRequest[]>([]);
  // Requests that arrived live, so their cards play the arrival animation.
  const [freshRequests, setFreshRequests] = useState<Set<number>>(new Set());

  useEffect(() => {
    if (!userID) return;
    let ignore = false;
    api
      .get<FollowRequest[]>("/api/me/follow-requests")
      .then((list) => {
        if (!ignore) setRequests(list);
      })
      .catch(() => {
        // The next load shows them; the live push still adds new ones.
      });
    return () => {
      ignore = true;
    };
  }, [userID]);

  // A follow request arrives through the same live push that feeds the
  // notification bell, and joins this panel straight away. One card per
  // requester, as the backend keeps it. Answering one in the bell removes it
  // here as well.
  useEffect(() => {
    if (!userID) return;
    const stopPush = wsClient.subscribe("notification", (raw) => {
      const notification = raw as AppNotification;
      if (notification.type !== "follow_request") return;
      const { request_id, requester } = notification.payload as FollowRequestPayload;
      setRequests((prev) => [
        { id: request_id, requester, status: "pending", created_at: notification.created_at },
        ...prev.filter((r) => r.requester.id !== requester.id),
      ]);
      setFreshRequests((ids) => new Set(ids).add(request_id));
    });
    const stopHandled = onFollowRequestHandled((requesterID) =>
      setRequests((prev) => prev.filter((r) => r.requester.id !== requesterID)),
    );
    return () => {
      stopPush();
      stopHandled();
    };
  }, [userID]);

  async function respondToRequest(req: FollowRequest, accept: boolean) {
    setRequests((prev) => prev.filter((r) => r.id !== req.id));
    try {
      await api.post(`/api/follow-requests/${req.id}/${accept ? "accept" : "decline"}`);
      announceFollowRequestHandled(req.requester.id);
    } catch {
      // Put it back; the next load shows the truth either way.
      setRequests((prev) => [req, ...prev]);
    }
  }

  if (!user || (requests.length === 0 && user.is_public)) return null;

  return (
    <section className="panel">
      <h2 className="panel__head">
        Follow requests
        <span className="panel__count">{String(requests.length).padStart(2, "0")}</span>
      </h2>

      {requests.length === 0 ? (
        <p className="composer-sys__note">No pending requests.</p>
      ) : (
        requests.map((req) => (
          <div key={req.id} className={freshRequests.has(req.id) ? "req is-fresh" : "req"}>
            <div className="req__id">
              <Avatar user={req.requester} className="sys-avatar sys-avatar--quiet req__avatar" />
              <span>
                <span className="req__name">{displayName(req.requester)}</span>
                <br />
                <span className="req__stamp">
                  {req.requester.nickname ? `@${req.requester.nickname}` : "wants to follow you"}
                </span>
              </span>
            </div>
            <div className="req__actions">
              <button type="button" className="btn-ice" onClick={() => respondToRequest(req, true)}>
                Accept
              </button>
              <button type="button" className="btn-ghost" onClick={() => respondToRequest(req, false)}>
                Decline
              </button>
            </div>
          </div>
        ))
      )}
    </section>
  );
}
