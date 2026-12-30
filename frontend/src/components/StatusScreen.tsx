// The shared failure screen: one look for 404, for a thrown route error, and
// for the "this record is gone" states the detail pages fall into.
//
// Built from the page furniture the rest of ui-v2 uses -- a feed__head strip
// over a panel -- so it reads as a page of this app rather than a browser
// error. Kept free of hooks so a server component (app/not-found.tsx) can
// render it directly.

import Link from "next/link";
import type { ReactNode } from "react";

import { statusCopy } from "@/lib/statusCopy";

type StatusScreenProps = {
  status: number;
  /** Override the registry copy when the caller knows something more specific. */
  title?: string;
  detail?: string;
  code?: string;
  /** Replaces the default "return to feed" button. */
  actions?: ReactNode;
};

export function StatusScreen({ status, title, detail, code, actions }: StatusScreenProps) {
  const copy = statusCopy(status);

  return (
    <div className="fault">
      <div className="feed__head">
        <h1>{title ?? copy.title}</h1>
        <span className="feed__status">System &middot; {code ?? copy.code}</span>
      </div>

      <section className="panel fault__panel">
        <div className="fault__stage">
          {/* Same mask file as the sidebar mark, so the sigil has one source
              of truth for its shape. */}
          <span className="fault__sigil" aria-hidden />
          <p className="fault__status">{status}</p>
        </div>

        <p className="fault__detail">{detail ?? copy.detail}</p>

        <div className="fault__actions">
          {actions ?? (
            <Link href="/" className="sys-btn">
              Return to feed
            </Link>
          )}
        </div>
      </section>
    </div>
  );
}
