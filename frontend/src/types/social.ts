// Mirrors backend/models/social.go exactly  one source of truth per field.

export type UserSummary = {
  id: number;
  first_name: string;
  last_name: string;
  nickname: string | null;
  avatar_path: string | null;
};

export type ViewerState = "self" | "none" | "requested" | "following";

export type Profile = UserSummary & {
  is_public: boolean;
  viewer_state: ViewerState;
  follower_count: number;
  following_count: number;
  // They follow you; drives the "Follow back" label.
  follows_you: boolean;
  // Null unless the viewer is allowed to see the private block (owner,
  // public profile, or an accepted follower)  see GET /api/users/{id}.
  email: string | null;
  date_of_birth: string | null;
  about_me: string | null;
};

// One match from GET /api/users?q=, with the viewer's follow state.
export type UserSearchResult = UserSummary & {
  viewer_state: ViewerState;
  follows_you: boolean;
};

// friends: only people who follow the author and whom the author follows back.
export type PostPrivacy = "public" | "almost_private" | "friends" | "private";

export type Post = {
  id: number;
  author: UserSummary;
  group_id: number | null;
  // The headline; content is its description. "" for posts written before
  // titles existed.
  title: string;
  content: string;
  image_path: string | null;
  privacy: PostPrivacy;
  // Posts share the groups' categories.
  category: GroupCategory;
  comment_count: number;
  // Upvotes minus downvotes, and this reader's own vote: 1, -1, or 0 when
  // they have not voted. Both come down with the post, per viewer.
  score: number;
  viewer_vote: number;
  created_at: string;
};

export type FollowRequest = {
  id: number;
  requester: UserSummary;
  status: string;
  created_at: string;
};

export type Comment = {
  id: number;
  post_id: number;
  author: UserSummary;
  content: string;
  image_path: string | null;
  created_at: string;
};

export type Page<T> = {
  items: T[];
  next_before: number | null;
};

// AppNotification's payload shape depends on `type`  see the per-type
// payload types below. Delivered identically over GET /api/notifications
// and the WS "notification" message (see notify() in backend/handlers/users.go).
export type AppNotification = {
  id: number;
  type: string;
  payload: unknown;
  is_read: boolean;
  created_at: string;
};

// Live "follow_update": your follow state towards user_id just changed
// (your request to them was accepted or declined).
export type FollowUpdate = { user_id: number; viewer_state: ViewerState };

export type FollowAcceptedPayload = { user: UserSummary };

// Someone followed a public account directly (no request to answer).
export type NewFollowerPayload = { follower: UserSummary };

// Someone liked (post_liked) or disliked (post_disliked) your post. One card
// per voter per post; the server replaces it when the vote changes.
export type PostVotePayload = {
  post_id: number;
  post_title: string;
  voter: UserSummary;
};

// Someone commented (post_commented) on your post. Deleting the comment
// deletes the card.
export type PostCommentPayload = {
  post_id: number;
  post_title: string;
  comment_id: number;
  commenter: UserSummary;
};

export type FollowRequestPayload = {
  request_id: number;
  requester: UserSummary;
};

export type GroupJoinRequestPayload = {
  request_id: number;
  group_id: number;
  group_title: string;
  requester: UserSummary;
};

export type GroupInvitationPayload = {
  invitation_id: number;
  group_id: number;
  group_title: string;
  inviter: UserSummary;
};

export type GroupEventCreatedPayload = {
  event_id: number;
  event_title: string;
  event_at: string;
  group_id: number;
  group_title: string;
  creator: UserSummary;
};

// What POST /api/notifications/batch changed, also pushed live to the
// user's other tabs as "notifications_update".
export type NotificationBatchAction = "read" | "unread" | "delete";
export type NotificationsUpdate = { action: NotificationBatchAction; ids: number[] };

// GET /api/search: the top bar's results, a few of each kind.
export type SearchResults = {
  users: UserSearchResult[];
  groups: Group[];
  posts: Post[];
};

// --- Phase 2 (Person 2: groups, events) ---
// Mirrors backend/models/community.go exactly.

export type GroupViewerState = "none" | "requested" | "invited" | "member" | "creator";

// The closed set the backend accepts; anything else is stored as "general".
export const GROUP_CATEGORIES = [
  "general",
  "gaming",
  "study",
  "sports",
  "music",
  "art",
  "tech",
] as const;

export type GroupCategory = (typeof GROUP_CATEGORIES)[number];

export type Group = {
  id: number;
  title: string;
  description: string;
  category: GroupCategory;
  creator: UserSummary;
  member_count: number;
  // Never absent and never null  the UI picks its button from this one
  // field rather than inferring from which arrays came back empty.
  viewer_state: GroupViewerState;
  created_at: string;
};

export type GroupInvitation = {
  id: number;
  group_id: number;
  group_title: string;
  inviter: UserSummary;
  status: string;
  created_at: string;
};

export type GroupRequest = {
  id: number;
  group_id: number;
  requester: UserSummary;
  status: string;
  created_at: string;
};

export type RSVP = "going" | "not_going";

// Named GroupEvent, not Event, because Event is a DOM global.
export type GroupEvent = {
  id: number;
  group_id: number;
  creator: UserSummary;
  title: string;
  description: string;
  event_at: string;
  going_count: number;
  not_going_count: number;
  viewer_response: RSVP | null;
  created_at: string;
};
