"use client";

// One row in the group registry. The join control lives here so a user can
// ask to join straight from the list without opening the group first.

import { useState } from "react";
import Link from "next/link";
import { api, ApiError } from "@/lib/apiClient";
import { displayName } from "@/components/UserSummaryRow";
import type { Group, GroupViewerState } from "@/types/social";
import { CATEGORY_ICON, Icon } from "@/components/Icon";

// One label per viewer_state, so the card says what the viewer's relationship
// to the group is without a second request.
const STATE_LABEL: Record<GroupViewerState, string | null> = {
  none: null,
  requested: "Requested",
  invited: "Invited",
  member: "Member",
  creator: "Owner",
};

export function GroupCard({ group }: { group: Group }) {
  const [state, setState] = useState<GroupViewerState>(group.viewer_state);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const label = STATE_LABEL[state];

  async function join() {
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ viewer_state: GroupViewerState }>(`/api/groups/${group.id}/join`);
      setState(res.viewer_state);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="sys-panel group-card">
      {/* Member count as the big readout, the way the status window leads
          with a level. */}
      <div className="group-card__rank sys-figure">
        <span className="sys-figure__value">{group.member_count}</span>
        <span className="sys-figure__label">
          {group.member_count === 1 ? "Member" : "Members"}
        </span>
      </div>

      <div className="group-card__body">
        <div className="group-card__head">
          <Link href={`/groups/${group.id}`} className="group-card__title">
            {group.title}
          </Link>
          <span className="group-card__tags">
            <span className="sys-tag sys-tag--category">
              <Icon name={CATEGORY_ICON[group.category] ?? "catGeneral"} />
              {group.category}
            </span>
            {label && <span className={`sys-tag sys-tag--${state}`}>{label}</span>}
          </span>
        </div>

        {group.description && <p className="group-card__description">{group.description}</p>}

        <div className="group-card__foot">
          <span className="sys-pair">
            <span className="sys-pair__k">Owner</span>
            <Link href={`/users/${group.creator.id}`} className="sys-pair__v sys-link">
              {displayName(group.creator)}
            </Link>
          </span>

          {state === "none" && (
            <button type="button" className="sys-btn sys-btn--sm" disabled={busy} onClick={join}>
              {busy ? "Sending…" : "Request to join"}
            </button>
          )}
        </div>

        {error && <p className="sys-error">{error}</p>}
      </div>
    </article>
  );
}
