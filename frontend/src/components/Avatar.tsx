import { resolveUploadUrl } from "@/lib/apiClient";
import { displayName } from "@/lib/userDisplay";
import type { UserSummary } from "@/types/social";

// Bare avatar circle, no link wrapper — reused by UserSummaryRow, UserSearch
// results, and the conversation list (which needs its own row markup around
// it, not UserSummaryRow's <Link>).
export function Avatar({ user, className = "" }: { user: UserSummary; className?: string }) {
  return (
    <span className={`user-row__avatar ${className}`.trim()} aria-hidden>
      {user.avatar_path ? (
        // eslint-disable-next-line @next/next/no-img-element -- backend-served /uploads path.
        <img src={resolveUploadUrl(user.avatar_path)} alt="" />
      ) : (
        displayName(user).charAt(0).toUpperCase()
      )}
    </span>
  );
}
