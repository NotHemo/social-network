// Phase 2 (Person 2: events)

package services

import (
	"database/sql"
	"errors"
	"time"

	"social-network/backend/models"
)

var (
	ErrEventNotFound = errors.New("event not found")
	ErrBadRSVP       = errors.New("invalid rsvp response")
)

// eventColumns carries the RSVP tallies and the viewer's own answer, so a list
// renders in one request instead of one request per event.
// Binds the viewer's ID once, in the viewer_response subquery.
const eventColumns = `
	e.id, e.group_id, e.title, e.description, e.event_at, e.created_at,
	u.id, u.first_name, u.last_name, u.nickname, u.avatar_path,
	(SELECT COUNT(*) FROM event_responses r WHERE r.event_id = e.id AND r.response = 'going'),
	(SELECT COUNT(*) FROM event_responses r WHERE r.event_id = e.id AND r.response = 'not_going'),
	(SELECT r.response FROM event_responses r WHERE r.event_id = e.id AND r.user_id = ?)`

type EventService struct {
	db *sql.DB
}

func NewEventService(db *sql.DB) *EventService {
	return &EventService{db: db}
}

// Create adds an event. Membership is the caller's check.
func (s *EventService) Create(groupID, creatorID int64, title, description string, eventAt time.Time) (int64, error) {
	res, err := s.db.Exec(
		`INSERT INTO events (group_id, creator_id, title, description, event_at, created_at)
		 VALUES (?, ?, ?, ?, ?, ?)`,
		groupID, creatorID, title, description, eventAt.UTC(), time.Now().UTC(),
	)
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

// ListForGroup returns a group's events in date order.
func (s *EventService) ListForGroup(viewerID, groupID int64) ([]models.Event, error) {
	rows, err := s.db.Query(`SELECT `+eventColumns+`
		FROM events e JOIN users u ON u.id = e.creator_id
		WHERE e.group_id = ? ORDER BY e.event_at ASC`, viewerID, groupID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []models.Event{}
	for rows.Next() {
		ev, err := scanEvent(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, ev)
	}
	return out, rows.Err()
}

// GetByID returns one event including its group, so the caller can check
// membership against that group.
func (s *EventService) GetByID(viewerID, eventID int64) (models.Event, error) {
	row := s.db.QueryRow(`SELECT `+eventColumns+`
		FROM events e JOIN users u ON u.id = e.creator_id
		WHERE e.id = ?`, viewerID, eventID)

	ev, err := scanEvent(row)
	if errors.Is(err, sql.ErrNoRows) {
		return models.Event{}, ErrEventNotFound
	}
	if err != nil {
		return models.Event{}, err
	}
	return ev, nil
}

// SetResponse records going or not_going. UNIQUE (event_id, user_id) plus
// ON CONFLICT makes changing your mind an update, never a second row.
func (s *EventService) SetResponse(eventID, userID int64, response string) error {
	if response != models.RSVPGoing && response != models.RSVPNotGoing {
		return ErrBadRSVP
	}
	_, err := s.db.Exec(
		`INSERT INTO event_responses (event_id, user_id, response, responded_at)
		 VALUES (?, ?, ?, ?)
		 ON CONFLICT(event_id, user_id)
		 DO UPDATE SET response = excluded.response, responded_at = excluded.responded_at`,
		eventID, userID, response, time.Now().UTC(),
	)
	return err
}

func scanEvent(sc scanner) (models.Event, error) {
	var (
		ev       models.Event
		response sql.NullString
	)
	err := sc.Scan(&ev.ID, &ev.GroupID, &ev.Title, &ev.Description, &ev.EventAt, &ev.CreatedAt,
		&ev.Creator.ID, &ev.Creator.FirstName, &ev.Creator.LastName,
		&ev.Creator.Nickname, &ev.Creator.AvatarPath,
		&ev.GoingCount, &ev.NotGoingCount, &response)
	if err != nil {
		return models.Event{}, err
	}
	if response.Valid {
		ev.ViewerResponse = &response.String
	}
	return ev, nil
}
