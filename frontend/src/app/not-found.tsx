// Catches both notFound() calls and any URL that matches no route.

import type { Metadata } from "next";

import { StatusScreen } from "@/components/StatusScreen";

export const metadata: Metadata = {
  title: "Not found",
};

export default function NotFound() {
  return <StatusScreen status={404} />;
}
