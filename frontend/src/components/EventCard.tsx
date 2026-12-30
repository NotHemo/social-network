"use client";

// One event with its RSVP control. The counts and the viewer's own answer
// come down with the event itself, so responding needs no extra fetch.

import { useState } from "react";
import { api, ApiError } from "@/lib/apiClient";
import { displayName } from "@/components/UserSummaryRow";
import type { GroupEvent, RSVP } from "@/types/social";

export function EventCard({ event }: { event: GroupEvent }) {
  const [current, setCurrent] = useState<GroupEvent>(event);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function respond(response: RSVP) {
    setBusy(true);
    setError(null);
    try {
      // PUT, not POST: a user has exactly one response, so answering twice
      // updates the row rather than adding a second one.
      const updated = await api.put<GroupEvent>(`/api/events/${current.id}/rsvp`, { response });
      setCurrent(updated);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  const when = new Date(current.event_at);
  const total = current.going_count + current.not_going_count;
  const goingPct = total === 0 ? 0 : Math.round((current.going_count / total) * 100);

  return (
    <article className="sys-panel event-card">
      <div className="event-card__head">
        <h3 className="event-card__title">{current.title}</h3>
        <time className="event-card__when" dateTime={current.event_at}>
          {when.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
        </time>
      </div>

      {current.description && <p className="event-card__description">{current.description}</p>}

      <div className="sys-pair">
        <span className="sys-pair__k">Host</span>
        <span className="sys-pair__v">{displayName(current.creator)}</span>
      </div>

      <div className="sys-grid">
        <div className="sys-grid__row">
          <span className="sys-grid__k">Going</span>
          <span className="sys-grid__v">{current.going_count}</span>
        </div>
        <div className="sys-grid__row">
          <span className="sys-grid__k">Not going</span>
          <span className="sys-grid__v">{current.not_going_count}</span>
        </div>
      </div>

      {/* Real ratio, not decoration: the bar is empty until someone answers. */}
      <div className="event-card__meter">
        <div className="sys-bar">
          <div className="sys-bar__fill" style={{ width: `${goingPct}%` }} />
        </div>
        <span className="event-card__ratio">{goingPct}% going</span>
      </div>

      <div className="event-card__rsvp">
        <button
          type="button"
          className={`sys-btn${current.viewer_response === "going" ? " is-chosen" : ""}`}
          onClick={() => respond("going")}
          disabled={busy}
        >
          Going
        </button>
        <button
          type="button"
          className={`sys-btn sys-btn--ghost${current.viewer_response === "not_going" ? " is-chosen" : ""}`}
          onClick={() => respond("not_going")}
          disabled={busy}
        >
          Not going
        </button>
      </div>

      {error && <p className="sys-error">{error}</p>}
    </article>
  );
}
