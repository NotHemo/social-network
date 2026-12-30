"use client";

// Route-level error boundary. Covers anything thrown while rendering a page;
// a failure in the shell itself falls through to global-error.tsx.

import { useEffect } from "react";
import Link from "next/link";

import { ApiError } from "@/lib/apiClient";
import { StatusScreen } from "@/components/StatusScreen";

export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  // An ApiError carries the status the backend actually returned, so a failed
  // fetch reports its real cause (403, 429, ...) rather than a blanket 500.
  const api = error instanceof ApiError ? error : null;

  return (
    <StatusScreen
      status={api?.status ?? 500}
      code={api?.code}
      detail={api?.message}
      actions={
        <>
          <button type="button" className="sys-btn" onClick={reset}>
            Try again
          </button>
          <Link href="/" className="sys-btn sys-btn--ghost">
            Return to feed
          </Link>
        </>
      }
    />
  );
}
