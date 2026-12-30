// Standalone so both UserSummaryRow and Avatar can import it without one
// depending on the other (a name → component → name cycle otherwise).

import type { UserSummary } from "@/types/social";

export function displayName(u: UserSummary): string {
  return u.nickname?.trim() ? u.nickname : `${u.first_name} ${u.last_name}`;
}
