-- Phase 2 (Person 2: posts) — posts get a title, Reddit style: the title
-- is the headline and the existing content becomes its description.
-- Existing rows get an empty title, which the UI treats as "no title".

ALTER TABLE posts ADD COLUMN title TEXT NOT NULL DEFAULT '';

-- Titles for the demo posts from 000017, matched by author and the start of
-- the text, so a database without them is simply unaffected.
UPDATE posts SET title = 'New apartment, great view' WHERE title = '' AND author_id = (SELECT id FROM users WHERE email = 'dave@test.dev') AND substr(content, 1, 35) = 'Moved to a new apartment this week.';
UPDATE posts SET title = 'Coffee or tea?' WHERE title = '' AND author_id = (SELECT id FROM users WHERE email = 'eve@test.dev') AND substr(content, 1, 34) = 'Coffee or tea? Wrong answers only.';
UPDATE posts SET title = 'Stuck on the final boss' WHERE title = '' AND author_id = (SELECT id FROM users WHERE email = 'frank@test.dev') AND substr(content, 1, 42) = 'Anyone else still grinding the new season?';
UPDATE posts SET title = 'Good morning!' WHERE title = '' AND author_id = (SELECT id FROM users WHERE email = 'alice@test.dev') AND substr(content, 1, 21) = 'Good morning everyone';
UPDATE posts SET title = 'Good resources for SQL joins?' WHERE title = '' AND author_id = (SELECT id FROM users WHERE email = 'bob@test.dev') AND substr(content, 1, 64) = 'Does anyone have good resources for learning SQL joins properly?';
UPDATE posts SET title = 'Retro night' WHERE title = '' AND author_id = (SELECT id FROM users WHERE email = 'charlie@test.dev') AND substr(content, 1, 20) = 'Retro night tonight.';
UPDATE posts SET title = 'You probably don''t need microservices' WHERE title = '' AND author_id = (SELECT id FROM users WHERE email = 'dave@test.dev') AND substr(content, 1, 59) = 'Hot take: most apps don''t need a microservice architecture.';
UPDATE posts SET title = 'Pomodoro update' WHERE title = '' AND author_id = (SELECT id FROM users WHERE email = 'eve@test.dev') AND substr(content, 1, 39) = 'Pomodoro update: 6 sessions done today.';
UPDATE posts SET title = 'Back up your stuff' WHERE title = '' AND author_id = (SELECT id FROM users WHERE email = 'bob@test.dev') AND substr(content, 1, 37) = 'Reminder to back up your stuff today.';
UPDATE posts SET title = 'Exam in 3 days' WHERE title = '' AND author_id = (SELECT id FROM users WHERE email = 'charlie@test.dev') AND substr(content, 1, 28) = 'Exam in 3 days. Send snacks.';
UPDATE posts SET title = 'Watercolour or gouache for a beginner?' WHERE title = '' AND author_id = (SELECT id FROM users WHERE email = 'alice@test.dev') AND substr(content, 1, 54) = 'Question for the painters here: watercolour or gouache';
UPDATE posts SET title = 'Single-player stories beat battle passes' WHERE title = '' AND author_id = (SELECT id FROM users WHERE email = 'eve@test.dev') AND substr(content, 1, 68) = 'Unpopular opinion: a good single-player story beats any battle pass.';
UPDATE posts SET title = 'Learning guitar at 25' WHERE title = '' AND author_id = (SELECT id FROM users WHERE email = 'bob@test.dev') AND substr(content, 1, 30) = 'Started learning guitar at 25.';
UPDATE posts SET title = 'Small win: the squeaky door' WHERE title = '' AND author_id = (SELECT id FROM users WHERE email = 'alice@test.dev') AND substr(content, 1, 33) = 'Small win: fixed the squeaky door';
UPDATE posts SET title = 'A week of daily sketches' WHERE title = '' AND author_id = (SELECT id FROM users WHERE email = 'frank@test.dev') AND substr(content, 1, 29) = 'Sketched every day this week.';
UPDATE posts SET title = 'Live concert last night' WHERE title = '' AND author_id = (SELECT id FROM users WHERE email = 'frank@test.dev') AND substr(content, 1, 23) = 'Live concert last night';
UPDATE posts SET title = 'Leg day' WHERE title = '' AND author_id = (SELECT id FROM users WHERE email = 'charlie@test.dev') AND substr(content, 1, 8) = 'Leg day.';
UPDATE posts SET title = 'Teaching is the best test' WHERE title = '' AND author_id = (SELECT id FROM users WHERE email = 'bob@test.dev') AND substr(content, 1, 50) = 'Explaining a topic to someone else is the best way';
UPDATE posts SET title = 'Football on Friday, two players needed' WHERE title = '' AND author_id = (SELECT id FROM users WHERE email = 'bob@test.dev') AND substr(content, 1, 41) = 'Weekly football match is on Friday at 7pm';
UPDATE posts SET title = 'TIL: SQLite foreign keys are off by default' WHERE title = '' AND author_id = (SELECT id FROM users WHERE email = 'eve@test.dev') AND substr(content, 1, 59) = 'TIL SQLite enforces foreign keys only when you turn them on';
UPDATE posts SET title = 'Switched to a tiling window manager' WHERE title = '' AND author_id = (SELECT id FROM users WHERE email = 'bob@test.dev') AND substr(content, 1, 59) = 'Finally switched my whole setup to a tiling window manager.';
UPDATE posts SET title = 'First 10K done!' WHERE title = '' AND author_id = (SELECT id FROM users WHERE email = 'charlie@test.dev') AND substr(content, 1, 30) = 'Ran my first 10K this weekend!';
UPDATE posts SET title = 'New wallpaper drop' WHERE title = '' AND author_id = (SELECT id FROM users WHERE email = 'alice@test.dev') AND substr(content, 1, 18) = 'New wallpaper drop';
UPDATE posts SET title = 'Song on repeat' WHERE title = '' AND author_id = (SELECT id FROM users WHERE email = 'frank@test.dev') AND substr(content, 1, 31) = 'Song on repeat today, no skips.';
