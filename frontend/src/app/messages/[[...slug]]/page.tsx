"use client";

// /messages, /messages/{userId} and /messages/g/{groupId} all render the same
// split view; the path only decides which conversation opens first.

import { use } from "react";
import MessagesView, { type ChatTarget } from "@/components/MessagesView";

function parse(slug: string[] | undefined): ChatTarget | null {
  if (!slug || slug.length === 0) return null;
  const toId = (raw: string) => {
    const id = Number(raw);
    return Number.isInteger(id) && id > 0 ? id : null;
  };
  if (slug.length === 2 && slug[0] === "g") {
    const id = toId(slug[1]);
    return id ? { type: "group", id } : null;
  }
  if (slug.length === 1) {
    const id = toId(slug[0]);
    return id ? { type: "user", id } : null;
  }
  return null;
}

export default function MessagesPage({ params }: { params: Promise<{ slug?: string[] }> }) {
  const { slug } = use(params);
  return <MessagesView initial={parse(slug)} />;
}
