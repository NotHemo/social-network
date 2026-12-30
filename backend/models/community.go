// Phase 2 (Person 2: groups, events, chat)

package models

import "time"

// Viewer states for a group, closed enum so the UI picks its button from one
// field instead of inferring from empty arrays.
const (
	GroupViewerNone      = "none"
	GroupViewerRequested = "requested"
	GroupViewerInvited   = "invited"
	GroupViewerMember    = "member"
	GroupViewerCreator   = "creator"
)

// Invitation and join-request states, matching the CHECK constraints.
const (
	StatusPending  = "pending"
	StatusAccepted = "accepted"
	StatusDeclined = "declined"
)

// RSVP values, matching the CHECK constraint on event_responses.response.
const (
	RSVPGoing    = "going"
	RSVPNotGoing = "not_going"
)

// Group is the public projection: title and description are visible to anyone
// signed in, because a user has to find a group to ask to join it. Members,
// events, posts and messages are gated separately.
type Group struct {
	ID          int64       `json:"id"`
	Title       string      `json:"title"`
	Description string      `json:"description"`
	Category    string      `json:"category"`
	Creator     UserSummary `json:"creator"`
	MemberCount int         `json:"member_count"`
	ViewerState string      `json:"viewer_state"`
	CreatedAt   time.Time   `json:"created_at"`
}

// GroupInvitation is one invite addressed to a user.
type GroupInvitation struct {
	ID         int64       `json:"id"`
	GroupID    int64       `json:"group_id"`
	GroupTitle string      `json:"group_title"`
	Inviter    UserSummary `json:"inviter"`
	Status     string      `json:"status"`
	CreatedAt  time.Time   `json:"created_at"`
}

// GroupRequest is one join request, answered by the group creator.
type GroupRequest struct {
	ID        int64       `json:"id"`
	GroupID   int64       `json:"group_id"`
	Requester UserSummary `json:"requester"`
	Status    string      `json:"status"`
	CreatedAt time.Time   `json:"created_at"`
}

// Event carries its own RSVP tallies and the viewer's answer, so a list needs
// one request rather than one per event.
type Event struct {
	ID             int64       `json:"id"`
	GroupID        int64       `json:"group_id"`
	Creator        UserSummary `json:"creator"`
	Title          string      `json:"title"`
	Description    string      `json:"description"`
	EventAt        time.Time   `json:"event_at"`
	GoingCount     int         `json:"going_count"`
	NotGoingCount  int         `json:"not_going_count"`
	ViewerResponse *string     `json:"viewer_response"`
	CreatedAt      time.Time   `json:"created_at"`
}

// Message is one chat message in either scope. GroupID is nil for a private
// message, RecipientID is nil for a group message.
type Message struct {
	ID          int64       `json:"id"`
	Sender      UserSummary `json:"sender"`
	RecipientID *int64      `json:"recipient_id,omitempty"`
	GroupID     *int64      `json:"group_id,omitempty"`
	Content     string      `json:"content"`
	CreatedAt   time.Time   `json:"created_at"`
	// Private messages only: when the recipient read it. Turns the ticks
	// green, and is left out entirely unless both sides keep read receipts on.
	ReadAt *time.Time `json:"read_at,omitempty"`
	// Private messages only: when it reached the recipient's browser. The
	// second tick.
	DeliveredAt *time.Time `json:"delivered_at,omitempty"`
}

// ChatContact is one person the viewer may message, with or without history,
// or someone they have a conversation with. CanMessage is false for the
// latter when neither follows the other any more: the history stays readable.
type ChatContact struct {
	User        UserSummary  `json:"user"`
	LastMessage *LastMessage `json:"last_message"`
	UnreadCount int          `json:"unread_count"`
	CanMessage  bool         `json:"can_message"`
}

// ConversationSummary is one row of the conversation list.
type ConversationSummary struct {
	User        UserSummary  `json:"user"`
	LastMessage *LastMessage `json:"last_message"`
	UnreadCount int          `json:"unread_count"`
}

type LastMessage struct {
	ID        int64     `json:"id"`
	Content   string    `json:"content"`
	CreatedAt time.Time `json:"created_at"`
	FromMe    bool      `json:"from_me"`
}
