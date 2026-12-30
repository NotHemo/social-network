package main

import (
	"io/fs"
	"log"
	"net/http"
	"os"
	"time"

	"social-network/backend/handlers"
	"social-network/backend/middleware"
	dbsqlite "social-network/backend/pkg/db/sqlite"
	"social-network/backend/services"
	"social-network/backend/websocket"
)

func main() {
	dbPath := os.Getenv("DB_PATH")
	if dbPath == "" {
		dbPath = "social-network.db"
	}

	db, err := dbsqlite.Open(dbPath)
	if err != nil {
		log.Fatalf("open db: %v", err)
	}
	defer db.Close()

	if err := dbsqlite.Migrate(db); err != nil {
		log.Fatalf("migrate db: %v", err)
	}

	users := services.NewUserService(db)
	sessions := services.NewSessionService(db)
	// An expired session is dropped the moment someone presents it, but a
	// browser that is never opened again leaves its row behind forever. Sweep
	// at boot and every six hours after that, so the table tracks reality.
	go func() {
		for {
			if removed, err := sessions.DeleteExpired(); err != nil {
				log.Printf("session sweep: %v", err)
			} else if removed > 0 {
				log.Printf("session sweep: removed %d expired sessions", removed)
			}
			time.Sleep(6 * time.Hour)
		}
	}()
	notifications := services.NewNotificationService(db)

	// Phase 2 (Person 1: profiles, followers, posts, comments)
	profiles := services.NewProfileService(db)
	follows := services.NewFollowService(db)
	posts := services.NewPostService(db)
	comments := services.NewCommentService(db)

	// Phase 2 (Person 2: group membership gate)
	groups := services.NewGroupService(db)
	events := services.NewEventService(db)
	messages := services.NewMessageService(db)

	// Phase 2 (Person 1: image handling). Default matches local `go run .`
	// (cwd is backend/, so ../uploads reaches the repo-root uploads/ folder
	// from the Phase 1 skeleton); docker-compose overrides this to "uploads"
	// since the container's cwd (/app) is where the volume is mounted.
	uploadsDir := os.Getenv("UPLOADS_DIR")
	if uploadsDir == "" {
		uploadsDir = "../uploads"
	}
	uploads := services.NewUploadService(uploadsDir, "/uploads")

	frontendOrigin := os.Getenv("FRONTEND_ORIGIN")
	if frontendOrigin == "" {
		frontendOrigin = "http://localhost:3000"
	}

	// Phase 1 (Person 2: WebSocket hub) — same origin value CORS uses.
	hub := websocket.NewHub(sessions, users, frontendOrigin)

	auth := &handlers.AuthHandlers{
		Users:        users,
		Sessions:     sessions,
		CookieName:   middleware.CookieName,
		CookieSecure: os.Getenv("COOKIE_SECURE") == "true",
		// Note: behind docker-compose the container sees the bridge gateway
		// as the source for every host request, so in that topology this is
		// one shared bucket rather than one per visitor. Sized accordingly.
		NicknameLimiter: handlers.NewRateLimiter(240, time.Minute),
		// Far more than a person mistyping their own password needs, far
		// less than a password list needs to be worth running.
		LoginLimiter: handlers.NewRateLimiter(30, time.Minute),
	}
	userHandlers := &handlers.UserHandlers{
		Users:         users,
		Profiles:      profiles,
		Follows:       follows,
		Notifications: notifications,
		Hub:           hub,
	}
	postHandlers := &handlers.PostHandlers{
		Posts:         posts,
		Comments:      comments,
		Groups:        groups,
		Uploads:       uploads,
		Notifications: notifications,
		Hub:           hub,
	}
	uploadHandlers := &handlers.UploadHandlers{Uploads: uploads}
	groupHandlers := &handlers.GroupHandlers{
		Groups: groups, Notifications: notifications, Hub: hub,
	}
	eventHandlers := &handlers.EventHandlers{
		Events: events, Groups: groups, Notifications: notifications, Hub: hub,
	}
	chatHandlers := &handlers.ChatHandlers{
		Messages: messages, Groups: groups, Users: users, Hub: hub,
	}

	// Inbound socket types, registered before the hub serves any connection.
	chatHandlers.RegisterSocketHandlers(hub)
	// A message written while someone was away is delivered — second tick —
	// the moment their first tab connects.
	hub.SetUserOnlineHook(chatHandlers.DeliverPending)
	// Online status follows the connection, not the message setting: someone
	// you follow still sees you online even if you only take messages from
	// friends.
	hub.SetPresenceFilter(func(viewer, subject int64) bool {
		ok, err := messages.Connected(viewer, subject)
		return err == nil && ok
	})
	notificationHandlers := &handlers.NotificationHandlers{Notifications: notifications, Hub: hub}
	searchHandlers := &handlers.SearchHandlers{Users: users, Groups: groups, Posts: posts}

	requireAuth := middleware.Auth(sessions, users)
	mux := http.NewServeMux()

	// protect registers a route that requires a session.
	protect := func(pattern string, h http.HandlerFunc) {
		mux.Handle(pattern, requireAuth(h))
	}

	mux.HandleFunc("/api/health", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		w.Write([]byte(`{"status":"ok"}`))
	})

	mux.HandleFunc("POST /api/auth/register", auth.Register)
	mux.HandleFunc("POST /api/auth/login", auth.Login)
	mux.HandleFunc("POST /api/auth/logout", auth.Logout)
	// Public on purpose: the register form has no session yet.
	mux.HandleFunc("GET /api/auth/nickname-available", auth.NicknameAvailable)
	mux.Handle("GET /api/auth/me", requireAuth(http.HandlerFunc(auth.Me)))

	// Phase 2 (Person 1: profiles, followers)
	protect("GET /api/users", userHandlers.Search)
	protect("GET /api/search", searchHandlers.Search)
	protect("GET /api/users/{id}", userHandlers.Profile)
	protect("PATCH /api/users/{id}", userHandlers.UpdateProfile)
	protect("GET /api/users/{id}/posts", userHandlers.Posts)
	protect("POST /api/users/{id}/follow", userHandlers.Follow)
	protect("DELETE /api/users/{id}/follow", userHandlers.Unfollow)
	protect("DELETE /api/users/{id}/follower", userHandlers.RemoveFollower)
	protect("GET /api/users/{id}/followers", userHandlers.Followers)
	protect("GET /api/users/{id}/following", userHandlers.Following)
	protect("GET /api/me/follow-requests", userHandlers.FollowRequests)
	protect("GET /api/me/settings", userHandlers.Settings)
	protect("PATCH /api/me/settings", userHandlers.UpdateSettings)
	protect("POST /api/follow-requests/{id}/accept", userHandlers.AcceptFollowRequest)
	protect("POST /api/follow-requests/{id}/decline", userHandlers.DeclineFollowRequest)

	// Phase 1 shared infra, Phase 2 (Person 1: notifications delivery)
	protect("GET /api/notifications", notificationHandlers.List)
	protect("POST /api/notifications/{id}/read", notificationHandlers.MarkRead)
	protect("DELETE /api/notifications/{id}", notificationHandlers.Delete)
	protect("POST /api/notifications/batch", notificationHandlers.Batch)

	// Phase 2 (Person 1: posts, comments)
	protect("GET /api/posts", postHandlers.Feed)
	protect("POST /api/posts", postHandlers.Create)
	protect("GET /api/posts/{id}", postHandlers.Get)
	protect("DELETE /api/posts/{id}", postHandlers.Delete)
	protect("POST /api/posts/{id}/vote", postHandlers.Vote)
	protect("GET /api/posts/{id}/comments", postHandlers.ListComments)
	protect("POST /api/posts/{id}/comments", postHandlers.CreateComment)
	protect("DELETE /api/comments/{id}", postHandlers.DeleteComment)
	protect("GET /api/groups/{id}/posts", postHandlers.GroupPosts)

	// Phase 2 (Person 2: groups, invitations, join requests)
	protect("GET /api/groups", groupHandlers.Browse)
	protect("POST /api/groups", groupHandlers.Create)
	protect("GET /api/groups/{id}", groupHandlers.Detail)
	protect("PATCH /api/groups/{id}", groupHandlers.Update)
	protect("DELETE /api/groups/{id}", groupHandlers.Delete)
	protect("GET /api/groups/{id}/members", groupHandlers.Members)
	protect("DELETE /api/groups/{id}/members/me", groupHandlers.Leave)
	protect("POST /api/groups/{id}/invite", groupHandlers.Invite)
	protect("POST /api/groups/{id}/join", groupHandlers.Join)
	protect("GET /api/groups/{id}/requests", groupHandlers.Requests)
	protect("GET /api/me/group-invitations", groupHandlers.Invitations)
	protect("POST /api/group-invitations/{id}/accept", groupHandlers.AcceptInvitation)
	protect("POST /api/group-invitations/{id}/decline", groupHandlers.DeclineInvitation)
	protect("POST /api/group-requests/{id}/accept", groupHandlers.AcceptRequest)
	protect("POST /api/group-requests/{id}/reject", groupHandlers.RejectRequest)

	// Phase 2 (Person 2: events)
	protect("GET /api/groups/{id}/events", eventHandlers.List)
	protect("POST /api/groups/{id}/events", eventHandlers.Create)
	protect("PUT /api/events/{id}/rsvp", eventHandlers.RSVP)

	// Phase 2 (Person 2: chat)
	protect("GET /api/conversations", chatHandlers.Conversations)
	protect("GET /api/chat/contacts", chatHandlers.Contacts)
	protect("GET /api/messages/{userId}", chatHandlers.PrivateHistory)
	protect("POST /api/messages/{userId}/read", chatHandlers.MarkRead)
	protect("GET /api/groups/{id}/messages", chatHandlers.GroupHistory)

	// Phase 2 (Person 1: image handling)
	protect("POST /api/uploads", uploadHandlers.Create)
	// Served unauthenticated: static image files, not the API. Filenames are
	// random 128-bit hex, so this is "unlisted", not access-controlled —
	// acceptable for this project's scope, but worth knowing that if a
	// private post's image path ever leaked, the image itself would still
	// load for anyone who had the URL.
	//
	// filesOnly is what keeps "unlisted" true: see the type below.
	uploadFiles := http.FileServer(filesOnly{http.Dir(uploadsDir)})
	mux.Handle("GET /uploads/", http.StripPrefix("/uploads/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// The extension is chosen by the server from the sniffed bytes, so
		// the Content-Type here is honest; nosniff stops a browser from
		// second-guessing it and treating an image as script.
		w.Header().Set("X-Content-Type-Options", "nosniff")
		uploadFiles.ServeHTTP(w, r)
	})))

	mux.Handle("GET /ws", hub)

	handler := middleware.CORS(frontendOrigin)(mux)

	addr := ":8080"
	log.Printf("backend listening on %s", addr)
	if err := http.ListenAndServe(addr, handler); err != nil {
		log.Fatal(err)
	}
}

// filesOnly wraps a directory so http.FileServer serves the files inside it
// but never lists them. http.Dir on its own falls back to an HTML index for
// any directory without an index.html, which would defeat the random-filename
// model entirely: GET /uploads/posts/ would hand anyone — signed in or not —
// the name of every image ever attached to a post, including the ones on
// private posts whose text the SQL is carefully protecting.
type filesOnly struct{ fs http.FileSystem }

func (f filesOnly) Open(name string) (http.File, error) {
	file, err := f.fs.Open(name)
	if err != nil {
		return nil, err
	}
	info, err := file.Stat()
	if err != nil || info.IsDir() {
		file.Close()
		// Not-exist rather than forbidden: a listing and a missing folder
		// should be indistinguishable from outside.
		return nil, fs.ErrNotExist
	}
	return file, nil
}
