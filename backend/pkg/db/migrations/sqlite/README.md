# Migrations

Applied via `file://backend/pkg/db/migrations/sqlite` (golang-migrate or equivalent).

**Numbering rule:** claim a number in chat before creating the file
(`claiming 000011_add_post_privacy`), or use timestamp prefixes if you'd
rather coordinate zero. **Once a migration is merged to `develop`, it is
frozen** — fix forward with a new migration, never edit an old one.

Naming: `NNNNNN_description.up.sql` / `NNNNNN_description.down.sql`.

Phase 1 (write together, after the ER diagram session):

```text
000001_create_users
000002_create_sessions
000003_create_notifications
```

Everything after that is claimed on demand by whoever needs it.
