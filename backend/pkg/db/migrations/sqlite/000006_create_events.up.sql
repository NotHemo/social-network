-- Phase 1 (Person 2: events)

CREATE TABLE events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id    INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    creator_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title       TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    event_at    DATETIME NOT NULL,
    created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Listing a group's events in date order is the only read path there is.
CREATE INDEX idx_events_group_id ON events(group_id, event_at);

-- One row per user per event. Changing your mind is an UPDATE, not a second row.
CREATE TABLE event_responses (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id     INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    response     TEXT NOT NULL CHECK (response IN ('going', 'not_going')),
    responded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (event_id, user_id)
);

CREATE INDEX idx_event_responses_user_id ON event_responses(user_id);