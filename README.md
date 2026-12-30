# Monarch Network

A Facebook-style social network built for Reboot01: a Go backend over SQLite and a
Next.js frontend, with real-time chat and notifications over WebSockets.

![The Monarch Network feed with demo content](docs/screenshot.png)

## Running it

```sh
./build.sh          # builds both images and starts the containers
```

Then open **http://localhost:3000** — the API is on http://localhost:8080.

`./build.sh logs` follows the logs and `./build.sh stop` shuts everything down.
Without the script: `docker compose up --build`.

The database is created, migrated and seeded on first start, so a fresh clone
already has posts, groups, events and conversations to look at.

## Test accounts

Log in with the email or the nickname. Every password is the nickname + `123!`.

| Email | Password | Notes |
| --- | --- | --- |
| `alice@test.dev` | `Alice123!` | public profile, posts, groups, chat with Bob |
| `bob@test.dev` | `Bob123!` | **private** profile — use it to try follow requests |
| `charlie@test.dev` | `Charlie123!` | |
| `dave@test.dev` | `Dave123!` | |
| `eve@test.dev` | `Eve123!` | |
| `frank@test.dev` | `Frank123!` | |

## What it does

- **Accounts** — register with email, password, name and date of birth (avatar,
  nickname and about-me optional); cookie sessions keep you signed in.
- **Followers** — follow a public profile straight away, or send a request to a
  private one for them to accept or decline.
- **Profiles** — public or private, showing your details, your posts and both
  follow lists.
- **Posts** — title, text and an optional image or GIF, with per-post privacy:
  public, followers-only, friends, or a list of people you pick. Comments can
  carry images too, and every post can be voted up or down.
- **Groups** — create one, invite people, ask to join, post inside it, and
  organise events that members RSVP to.
- **Chat** — private messages and a room per group, live over a WebSocket, with
  emojis, typing indicators and delivery/read ticks.
- **Notifications** — follow requests, group invitations, join requests and new
  events, live on every page.

## Layout

```
backend/                  Go: net/http server, no web framework
  handlers/               one file per resource, HTTP in and out
  services/               the SQL and the rules
  websocket/              hub, client connections, message types
  pkg/db/migrations/      numbered .up/.down SQL migrations, applied at startup
frontend/src/
  app/                    Next.js App Router pages
  components/             shared UI
  lib/                    API client, WebSocket client, small state stores
```

## Team

Built by Mohammed Sami and yhesham. The [work plan](docs/plan.md) shows how the project was split.
