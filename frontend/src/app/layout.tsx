import type { Metadata } from "next";
import { Geist, Geist_Mono, Rajdhani } from "next/font/google";
import "./globals.css";
import "./system.css";

import { AuthProvider } from "@/context/AuthContext";
import { AppShell } from "@/components/AppShell";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Display face for the auth screens' headings/labels. Loaded here rather
// than via an @import in globals.css so it goes through next/font like the
// others (self-hosted, no render-blocking request to Google).
const rajdhani = Rajdhani({
  variable: "--font-rajdhani",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Monarch Network",
  description: "A Facebook-like social network.",
};

// Sets data-theme on <html> before the first paint, from the saved choice
// or, failing that, the device setting, so a dark page never flashes light
// while React loads. lib/settings.ts keeps it up to date afterwards.
const THEME_SCRIPT = `(function(){var t;try{t=localStorage.getItem("theme")}catch(e){}if(t!=="dark"&&t!=="light"){t=window.matchMedia&&matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}document.documentElement.setAttribute("data-theme",t)})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable} ${rajdhani.variable}`}>
      {/* Browser extensions (Grammarly, Dark Reader) write attributes onto
          <html>/<body> before React hydrates. This ignores attribute
          mismatches on these two tags only; children are still checked. */}
      <body suppressHydrationWarning>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <AuthProvider>
          <AppShell>{children}</AppShell>
        </AuthProvider>
      </body>
    </html>
  );
}
