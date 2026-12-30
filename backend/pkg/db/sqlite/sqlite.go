// Package sqlite owns the database connection and migration runner.
package sqlite

import (
	"database/sql"
	"errors"
	"fmt"

	"github.com/golang-migrate/migrate/v4"
	sqlite3migrate "github.com/golang-migrate/migrate/v4/database/sqlite3"
	_ "github.com/golang-migrate/migrate/v4/source/file"
	_ "github.com/mattn/go-sqlite3"
)

// MigrationsPath matches the folder structure required by the project spec:
// file://backend/pkg/db/migrations/sqlite
const MigrationsPath = "file://pkg/db/migrations/sqlite"

// Open opens the SQLite database at path and enables foreign key
// enforcement (off by default in SQLite).
//
// _busy_timeout matters as soon as two people are using the site at once:
// SQLite allows one writer at a time, and without it a second write fails
// immediately with "database is locked" instead of waiting its turn — which
// showed up here as a message that stayed unread because marking it read had
// quietly failed.
func Open(path string) (*sql.DB, error) {
	db, err := sql.Open("sqlite3", path+"?_foreign_keys=on&_busy_timeout=5000")
	if err != nil {
		return nil, fmt.Errorf("open db: %w", err)
	}
	if err := db.Ping(); err != nil {
		db.Close()
		return nil, fmt.Errorf("ping db: %w", err)
	}
	return db, nil
}

// Migrate applies all "up" migrations found under MigrationsPath.
func Migrate(db *sql.DB) error {
	driver, err := sqlite3migrate.WithInstance(db, &sqlite3migrate.Config{})
	if err != nil {
		return fmt.Errorf("migration driver: %w", err)
	}

	m, err := migrate.NewWithDatabaseInstance(MigrationsPath, "sqlite3", driver)
	if err != nil {
		return fmt.Errorf("migration init: %w", err)
	}

	if err := m.Up(); err != nil && !errors.Is(err, migrate.ErrNoChange) {
		return fmt.Errorf("migration up: %w", err)
	}
	return nil
}
