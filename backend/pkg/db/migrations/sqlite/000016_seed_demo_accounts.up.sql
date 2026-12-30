-- Phase 2 (Person 2: demo data) — the six test accounts listed in the README,
-- so every fresh clone or new Docker volume can log in straight away.
-- Password = nickname + "123!" (Alice123!, Bob123!, ...), stored as bcrypt
-- hashes (cost 10, like registration). INSERT OR IGNORE: a database that
-- already has one of these emails or nicknames keeps its own row untouched.

INSERT OR IGNORE INTO users
    (email, password_hash, first_name, last_name, date_of_birth, nickname, about_me, is_public)
VALUES
    ('alice@test.dev', '$2a$10$MC/Qp7Bx/yd8IeeraJEcSOHjlXlLI/xZIYAALRZ4Z5UgP4WSBpBcu',
     'Alice', 'Anderson', '1998-03-14', 'Alice', 'Default test account.', 1),
    ('bob@test.dev', '$2a$10$ym7Zl.1VhK6/SHJ4GJH2KeY54yzx.HyNQYVMQg9b0gTxrbhhOYAKC',
     'Bob', 'Baker', '1997-07-02', 'Bob', 'Default test account.', 0),
    ('charlie@test.dev', '$2a$10$Su93kHoeLbSCXy3.clxXEuIG/VQZvj9LZOr9599HxZUwiE032Om9K',
     'Charlie', 'Kirk', '1999-11-21', 'Charlie', 'Default test account.', 1),
    ('dave@test.dev', '$2a$10$iqN2tEjh8ylIUfKZ5oMEtuZ4emZ.1yZTvFYJ.VfDxhIz9vQtacKzy',
     'Dave', 'Davis', '1999-04-12', 'Dave', 'Default test account.', 1),
    ('eve@test.dev', '$2a$10$AJxM6SIq18fFi3mz1coOhutmXGAK./IJfKcMmwNCY3f1JT96cqwwW',
     'Eve', 'Evans', '1999-04-12', 'Eve', 'Default test account.', 1),
    ('frank@test.dev', '$2a$10$3XrFLwzQIej0FrS3fmbH5.wIEx5DZxnFEr.ET1XNhOpDnh88BXdly',
     'Frank', 'Foster', '1999-04-12', 'Frank', 'Default test account.', 1);
