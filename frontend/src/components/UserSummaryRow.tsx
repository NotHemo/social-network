import Link from "next/link";
import { Avatar } from "@/components/Avatar";
import { displayName } from "@/lib/userDisplay";
import type { UserSummary } from "@/types/social";

// Re-exported so existing call sites (profile page, etc.) don't need to
// change their import.
export { displayName };

// Avatar + name with no wrapper element for contexts that need their own
// wrapper (e.g. a <button>, where a nested <Link>'s <a> would be invalid).
export function UserSummaryContent({ user }: { user: UserSummary }) {
  return (
    <>
      <Avatar user={user} />
      <span>{displayName(user)}</span>
    </>
  );
}

export function UserSummaryRow({ user }: { user: UserSummary }) {
  return (
    <Link href={`/users/${user.id}`} className="user-row">
      <UserSummaryContent user={user} />
    </Link>
  );
}
