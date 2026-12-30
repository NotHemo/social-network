"use client";

// Last resort: this replaces the root layout, so it has to bring its own
// <html>/<body> and re-import the stylesheets.
//
// It repeats the layout's theme script on purpose. The night palette hangs off
// data-theme on <html>, with no prefers-color-scheme fallback, so without this
// a dark-theme reader would get a white page at the worst possible moment.
// next/font still runs in the layout that is no longer rendering, so the
// display faces fall back to the stacks declared beside them in CSS.

import "./globals.css";
import "./system.css";

import { StatusScreen } from "@/components/StatusScreen";

const THEME_SCRIPT = `(function(){var t;try{t=localStorage.getItem("theme")}catch(e){}if(t!=="dark"&&t!=="light"){t=window.matchMedia&&matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}document.documentElement.setAttribute("data-theme",t)})();`;

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <main className="main main--sys">
          <StatusScreen
            status={500}
            title="The app failed to start"
            detail="Something broke before the page could render. Reloading is the best next step."
            actions={
              <button type="button" className="sys-btn" onClick={reset}>
                Reload
              </button>
            }
          />
        </main>
      </body>
    </html>
  );
}
