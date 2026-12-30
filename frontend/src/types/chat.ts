// Mirrors backend/models/community.go's chat types exactly, plus the
// WS wire shapes from backend/handlers/chat.go's inbound/ack structs.

import type { UserSummary } from "@/types/social";

export type ChatMessage = {
  id: number;
  sender: UserSummary;
  recipient_id?: number;
  group_id?: number;
  content: string;
  created_at: string;
  // Private messages only: set once the recipient has read it. Absent when
  // either side keeps read receipts off, so the ticks never turn green.
  read_at?: string | null;
  // Private messages only: set once it reached the recipient's browser —
  // the second tick.
  delivered_at?: string | null;
};

export type LastMessage = {
  id: number;
  content: string;
  created_at: string;
  from_me: boolean;
};

export type ConversationSummary = {
  user: UserSummary;
  last_message: LastMessage | null;
  unread_count: number;
};

// Outbound over the socket — see backend/handlers/chat.go's inboundPrivate.
export type OutgoingPrivateMessage = {
  recipient_id: number;
  content: string;
  temp_id: string;
};

// See backend/handlers/chat.go's inboundTyping.
export type OutgoingTyping = {
  scope: "private";
  recipient_id: number;
};

// See backend/handlers/chat.go's onPrivateMessage ack payload.
export type MessageAck = {
  temp_id: string;
  id: number;
  created_at: string;
  scope: "private" | "group";
  recipient_id?: number;
  group_id?: number;
  // Set when the recipient already had a tab open.
  delivered_at?: string | null;
};

// See backend/handlers/chat.go's DeliverPending: these messages have just
// reached the person they were written to.
export type MessagesDelivered = {
  to: number;
  ids: number[];
  delivered_at: string;
};

// See backend/handlers/chat.go's onTyping payload.
export type TypingEvent = {
  scope: "private" | "group";
  group_id?: number;
  from: UserSummary;
};

// GET /api/chat/contacts — everyone the viewer may message.
// can_message is false for an old conversation with someone you may no longer
// message: its history can still be read.
export type ChatContact = ConversationSummary & { can_message: boolean };

// Sent to a sender when the peer reads their messages.
export type MessagesSeen = { by: number; ids: number[]; read_at: string };

export type PresenceEvent = { user_id: number; online: boolean };
export type PresenceSnapshot = { online: number[] };
