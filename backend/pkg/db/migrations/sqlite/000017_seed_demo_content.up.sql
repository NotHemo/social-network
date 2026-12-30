-- Phase 2 (Person 2: demo data) — the demo content that goes with the demo
-- accounts from 000016: groups (with categories, members, an invitation, join
-- requests, events and RSVPs, a group chat), posts in every category and
-- privacy level with their comments, Alice and Bob following each other, a
-- private conversation between them, and the notifications that match.
--
-- Generated from the demo database by a script, so edit with care. Times are
-- relative to when this runs ("now"), so the content always looks recent and
-- events are always a few days ahead. Users are found by email and seeded rows
-- find each other through the seed_ids temp table, so this works whatever ids
-- the database already uses. If a demo account is missing, its rows are
-- simply skipped instead of failing the migration.

CREATE TEMP TABLE seed_ids (key TEXT PRIMARY KEY, id INTEGER NOT NULL);

-- Groups ------------------------------------------------------------------

INSERT INTO groups (creator_id, title, description, category, created_at, updated_at)
SELECT u.id, 'Ahjin Guild', 'A small guild that punches above its rank. Raid coordination, gate reports and post-clear debriefs.', 'gaming', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-380890 seconds'), strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-340820 seconds')
FROM users u WHERE u.email = 'dave@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'group:1', last_insert_rowid() WHERE changes() = 1;

INSERT INTO groups (creator_id, title, description, category, created_at, updated_at)
SELECT u.id, 'Hunters Association', 'Official channel for licensed hunters. Announcements and gate alerts.', 'general', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-380890 seconds'), strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-340820 seconds')
FROM users u WHERE u.email = 'eve@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'group:2', last_insert_rowid() WHERE changes() = 1;

INSERT INTO groups (creator_id, title, description, category, created_at, updated_at)
SELECT u.id, 'Reboot01 Cohort', 'Study group for the audit.', 'study', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-380890 seconds'), strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-340820 seconds')
FROM users u WHERE u.email = 'dave@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'group:3', last_insert_rowid() WHERE changes() = 1;

INSERT INTO group_members (group_id, user_id, joined_at)
SELECT g.id, u.id, strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-380890 seconds') FROM seed_ids g, users u
WHERE g.key = 'group:1' AND u.email = 'dave@test.dev';
INSERT INTO group_members (group_id, user_id, joined_at)
SELECT g.id, u.id, strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-380890 seconds') FROM seed_ids g, users u
WHERE g.key = 'group:2' AND u.email = 'eve@test.dev';
INSERT INTO group_members (group_id, user_id, joined_at)
SELECT g.id, u.id, strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-380890 seconds') FROM seed_ids g, users u
WHERE g.key = 'group:3' AND u.email = 'dave@test.dev';
INSERT INTO group_members (group_id, user_id, joined_at)
SELECT g.id, u.id, strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-380876 seconds') FROM seed_ids g, users u
WHERE g.key = 'group:1' AND u.email = 'frank@test.dev';

INSERT INTO group_invitations (group_id, inviter_id, invitee_id, status, created_at, responded_at)
SELECT g.id, a.id, b.id, 'pending', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-380890 seconds'), NULL FROM seed_ids g, users a, users b
WHERE g.key = 'group:2' AND a.email = 'eve@test.dev' AND b.email = 'dave@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'invitation:1', last_insert_rowid() WHERE changes() = 1;

INSERT INTO group_requests (group_id, user_id, status, created_at, responded_at)
SELECT g.id, u.id, 'accepted', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-380890 seconds'), strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-380876 seconds') FROM seed_ids g, users u
WHERE g.key = 'group:1' AND u.email = 'frank@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'request:1', last_insert_rowid() WHERE changes() = 1;

INSERT INTO group_requests (group_id, user_id, status, created_at, responded_at)
SELECT g.id, u.id, 'pending', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-380876 seconds'), NULL FROM seed_ids g, users u
WHERE g.key = 'group:1' AND u.email = 'eve@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'request:2', last_insert_rowid() WHERE changes() = 1;

-- Events ------------------------------------------------------------------

INSERT INTO events (group_id, creator_id, title, description, event_at, created_at)
SELECT g.id, u.id, 'Red Gate Raid', 'Meet at the south entrance. Bring healing potions and a spare dagger.', strftime('%Y-%m-%d 20:00:00+00:00', 'now', '+5 days'), strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-380876 seconds') FROM seed_ids g, users u
WHERE g.key = 'group:1' AND u.email = 'dave@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'event:1', last_insert_rowid() WHERE changes() = 1;

INSERT INTO events (group_id, creator_id, title, description, event_at, created_at)
SELECT g.id, u.id, 'Weekly Debrief', 'Go over the last three gate clears.', strftime('%Y-%m-%d 18:30:00+00:00', 'now', '+8 days'), strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-380876 seconds') FROM seed_ids g, users u
WHERE g.key = 'group:1' AND u.email = 'dave@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'event:2', last_insert_rowid() WHERE changes() = 1;

INSERT INTO event_responses (event_id, user_id, response, responded_at)
SELECT e.id, u.id, 'going', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-380876 seconds') FROM seed_ids e, users u
WHERE e.key = 'event:1' AND u.email = 'dave@test.dev';
INSERT INTO event_responses (event_id, user_id, response, responded_at)
SELECT e.id, u.id, 'going', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-380876 seconds') FROM seed_ids e, users u
WHERE e.key = 'event:1' AND u.email = 'frank@test.dev';
INSERT INTO event_responses (event_id, user_id, response, responded_at)
SELECT e.id, u.id, 'not_going', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-380875 seconds') FROM seed_ids e, users u
WHERE e.key = 'event:2' AND u.email = 'frank@test.dev';

-- Group chat --------------------------------------------------------------

INSERT INTO group_messages (group_id, sender_id, content, created_at)
SELECT g.id, u.id, 'Raid at the south entrance is confirmed, details are in the event.', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-25200 seconds') FROM seed_ids g, users u
WHERE g.key = 'group:1' AND u.email = 'dave@test.dev';
INSERT INTO group_messages (group_id, sender_id, content, created_at)
SELECT g.id, u.id, 'I''m going. Bringing healing potions.', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-24600 seconds') FROM seed_ids g, users u
WHERE g.key = 'group:1' AND u.email = 'frank@test.dev';
INSERT INTO group_messages (group_id, sender_id, content, created_at)
SELECT g.id, u.id, 'Great. Debrief is next week, same place.', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-24000 seconds') FROM seed_ids g, users u
WHERE g.key = 'group:1' AND u.email = 'dave@test.dev';
INSERT INTO group_messages (group_id, sender_id, content, created_at)
SELECT g.id, u.id, 'Can''t make the debrief, I''ll post my notes here.', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-23700 seconds') FROM seed_ids g, users u
WHERE g.key = 'group:1' AND u.email = 'frank@test.dev';

-- Follows -----------------------------------------------------------------

INSERT OR IGNORE INTO followers (follower_id, followee_id, created_at)
SELECT a.id, b.id, strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-90000 seconds') FROM users a, users b
WHERE a.email = 'alice@test.dev' AND b.email = 'bob@test.dev';
INSERT OR IGNORE INTO followers (follower_id, followee_id, created_at)
SELECT a.id, b.id, strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-89400 seconds') FROM users a, users b
WHERE a.email = 'bob@test.dev' AND b.email = 'alice@test.dev';

-- Posts -------------------------------------------------------------------

INSERT INTO posts (author_id, group_id, content, privacy, category, created_at)
SELECT u.id, NULL, 'Moved to a new apartment this week. Still living out of boxes, but the view from the balcony makes it worth it. Neighbours seem nice too, one of them already brought cookies.', 'public', 'general', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-1002166 seconds')
FROM users u WHERE u.email = 'dave@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'post:31', last_insert_rowid() WHERE changes() = 1;

INSERT INTO posts (author_id, group_id, content, privacy, category, created_at)
SELECT u.id, NULL, 'Coffee or tea? Wrong answers only.', 'public', 'general', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-955291 seconds')
FROM users u WHERE u.email = 'eve@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'post:32', last_insert_rowid() WHERE changes() = 1;

INSERT INTO posts (author_id, group_id, content, privacy, category, created_at)
SELECT u.id, NULL, 'Anyone else still grinding the new season? I''m stuck at the last boss and my team keeps wiping at 5% HP.', 'public', 'gaming', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-856417 seconds')
FROM users u WHERE u.email = 'frank@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'post:33', last_insert_rowid() WHERE changes() = 1;

INSERT INTO posts (author_id, group_id, content, privacy, category, created_at)
SELECT u.id, NULL, 'Good morning everyone ☀️', 'public', 'general', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-836327 seconds')
FROM users u WHERE u.email = 'alice@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'post:34', last_insert_rowid() WHERE changes() = 1;

INSERT INTO posts (author_id, group_id, content, privacy, category, created_at)
SELECT u.id, NULL, 'Does anyone have good resources for learning SQL joins properly? I get INNER and LEFT, but every time a query needs three tables I start guessing.', 'public', 'study', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-811387 seconds')
FROM users u WHERE u.email = 'bob@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'post:35', last_insert_rowid() WHERE changes() = 1;

INSERT INTO posts (author_id, group_id, content, privacy, category, created_at)
SELECT u.id, NULL, 'Retro night tonight. Dusted off the old console and it still works 🎮', 'public', 'gaming', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-707014 seconds')
FROM users u WHERE u.email = 'charlie@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'post:36', last_insert_rowid() WHERE changes() = 1;

INSERT INTO posts (author_id, group_id, content, privacy, category, created_at)
SELECT u.id, NULL, 'Hot take: most apps don''t need a microservice architecture. A well-organised monolith with a clear folder structure, good tests and a single database will carry you a very long way, and it is far easier to reason about when something breaks at 2am. Split things out when a real bottleneck shows up, not because a conference talk made it sound exciting. Premature distribution is just premature optimisation wearing a nicer jacket.', 'almost_private', 'tech', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-673272 seconds')
FROM users u WHERE u.email = 'dave@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'post:37', last_insert_rowid() WHERE changes() = 1;

INSERT INTO posts (author_id, group_id, content, privacy, category, created_at)
SELECT u.id, NULL, 'Pomodoro update: 6 sessions done today.

What worked:
- phone in another room
- one tab only
- water bottle on the desk

What didn''t: pretending I''d skip lunch.', 'almost_private', 'study', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-665073 seconds')
FROM users u WHERE u.email = 'eve@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'post:38', last_insert_rowid() WHERE changes() = 1;

INSERT INTO posts (author_id, group_id, content, privacy, category, created_at)
SELECT u.id, NULL, 'Reminder to back up your stuff today. Future you will say thanks.', 'almost_private', 'tech', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-661577 seconds')
FROM users u WHERE u.email = 'bob@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'post:39', last_insert_rowid() WHERE changes() = 1;

INSERT INTO posts (author_id, group_id, content, privacy, category, created_at)
SELECT u.id, NULL, 'Exam in 3 days. Send snacks.', 'almost_private', 'study', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-640265 seconds')
FROM users u WHERE u.email = 'charlie@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'post:40', last_insert_rowid() WHERE changes() = 1;

INSERT INTO posts (author_id, group_id, content, privacy, category, created_at)
SELECT u.id, NULL, 'Question for the painters here: watercolour or gouache for a complete beginner? I like the look of watercolour but everyone says it is unforgiving, and I don''t want to quit in a week because every page turns into a brown puddle.', 'almost_private', 'art', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-614541 seconds')
FROM users u WHERE u.email = 'alice@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'post:41', last_insert_rowid() WHERE changes() = 1;

INSERT INTO posts (author_id, group_id, content, privacy, category, created_at)
SELECT u.id, NULL, 'Unpopular opinion: a good single-player story beats any battle pass. Give me a 40-hour game with an ending over an endless loop of daily challenges any day. I want to finish something and feel it.', 'public', 'gaming', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-486862 seconds')
FROM users u WHERE u.email = 'eve@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'post:42', last_insert_rowid() WHERE changes() = 1;

INSERT INTO posts (author_id, group_id, content, privacy, category, created_at)
SELECT u.id, NULL, 'Started learning guitar at 25. Fingers hurt, chords sound like a cat walking on a keyboard, but I''ve never had more fun being bad at something.', 'public', 'music', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-403096 seconds')
FROM users u WHERE u.email = 'bob@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'post:43', last_insert_rowid() WHERE changes() = 1;

INSERT INTO posts (author_id, group_id, content, privacy, category, created_at)
SELECT u.id, NULL, 'Small win: fixed the squeaky door that has been haunting me for a year. Took five minutes and a bit of oil.', 'public', 'general', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-332753 seconds')
FROM users u WHERE u.email = 'alice@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'post:44', last_insert_rowid() WHERE changes() = 1;

INSERT INTO posts (author_id, group_id, content, privacy, category, created_at)
SELECT u.id, NULL, 'Sketched every day this week. Hands are still my nemesis, but the faces are finally starting to look like people instead of potatoes.', 'almost_private', 'art', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-232631 seconds')
FROM users u WHERE u.email = 'frank@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'post:45', last_insert_rowid() WHERE changes() = 1;

INSERT INTO posts (author_id, group_id, content, privacy, category, created_at)
SELECT u.id, NULL, 'Live concert last night, ears are still ringing and I regret nothing.', 'public', 'music', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-227588 seconds')
FROM users u WHERE u.email = 'frank@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'post:46', last_insert_rowid() WHERE changes() = 1;

INSERT INTO posts (author_id, group_id, content, privacy, category, created_at)
SELECT u.id, NULL, 'Leg day.', 'public', 'sports', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-211861 seconds')
FROM users u WHERE u.email = 'charlie@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'post:47', last_insert_rowid() WHERE changes() = 1;

INSERT INTO posts (author_id, group_id, content, privacy, category, created_at)
SELECT u.id, NULL, 'Explaining a topic to someone else is the best way to find out you don''t actually understand it. Spent an hour teaching recursion to a friend and learned more than in a week of reading.', 'private', 'study', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-202105 seconds')
FROM users u WHERE u.email = 'bob@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'post:48', last_insert_rowid() WHERE changes() = 1;

INSERT INTO posts (author_id, group_id, content, privacy, category, created_at)
SELECT u.id, NULL, 'Weekly football match is on Friday at 7pm, we need two more players. Bring water, the pitch has zero shade and last week three of us nearly melted.', 'public', 'sports', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-180697 seconds')
FROM users u WHERE u.email = 'bob@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'post:49', last_insert_rowid() WHERE changes() = 1;

INSERT INTO posts (author_id, group_id, content, privacy, category, created_at)
SELECT u.id, NULL, 'TIL SQLite enforces foreign keys only when you turn them on, per connection. That explains a lot.', 'private', 'tech', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-161964 seconds')
FROM users u WHERE u.email = 'eve@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'post:50', last_insert_rowid() WHERE changes() = 1;

INSERT INTO posts (author_id, group_id, content, privacy, category, created_at)
SELECT u.id, NULL, 'Finally switched my whole setup to a tiling window manager. Two days of pain, and now I can''t imagine going back. Keyboard-only workflow is addictive.', 'almost_private', 'tech', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-118067 seconds')
FROM users u WHERE u.email = 'bob@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'post:51', last_insert_rowid() WHERE changes() = 1;

INSERT INTO posts (author_id, group_id, content, privacy, category, created_at)
SELECT u.id, NULL, 'Ran my first 10K this weekend! Not fast, 1:02:14, but I didn''t stop once. Three months ago I couldn''t run to the end of the street.', 'private', 'sports', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-107919 seconds')
FROM users u WHERE u.email = 'charlie@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'post:52', last_insert_rowid() WHERE changes() = 1;

INSERT INTO posts (author_id, group_id, content, privacy, category, created_at)
SELECT u.id, NULL, 'New wallpaper drop 🎨', 'private', 'art', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-104466 seconds')
FROM users u WHERE u.email = 'alice@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'post:53', last_insert_rowid() WHERE changes() = 1;

INSERT INTO posts (author_id, group_id, content, privacy, category, created_at)
SELECT u.id, NULL, 'Song on repeat today, no skips.', 'private', 'music', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-88788 seconds')
FROM users u WHERE u.email = 'frank@test.dev';
INSERT INTO seed_ids (key, id) SELECT 'post:54', last_insert_rowid() WHERE changes() = 1;

INSERT INTO post_allowed_users (post_id, user_id)
SELECT p.id, u.id FROM seed_ids p, users u
WHERE p.key = 'post:48' AND u.email = 'alice@test.dev';
INSERT INTO post_allowed_users (post_id, user_id)
SELECT p.id, u.id FROM seed_ids p, users u
WHERE p.key = 'post:53' AND u.email = 'bob@test.dev';

-- Comments ----------------------------------------------------------------

INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Congrats 🎉', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-996826 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:31' AND u.email = 'eve@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'This made my day', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-986686 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:31' AND u.email = 'charlie@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Enjoy the new place!', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-983146 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:31' AND u.email = 'alice@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Orange juice. Obviously.', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-947131 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:32' AND u.email = 'bob@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Which boss? Maybe we can help', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-842857 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:33' AND u.email = 'alice@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'That boss is brutal', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-833617 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:33' AND u.email = 'charlie@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Morning! ☕', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-829847 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:34' AND u.email = 'bob@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Draw the tables on paper first, it helps a lot', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-798247 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:35' AND u.email = 'alice@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Retro games hit different', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-699874 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:36' AND u.email = 'frank@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Backups saved me last month', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-656897 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:39' AND u.email = 'alice@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Agreed, finishing a story feels so good', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-476842 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:42' AND u.email = 'dave@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Which game changed your mind?', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-467422 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:42' AND u.email = 'bob@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Battle passes feel like a second job', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-460222 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:42' AND u.email = 'charlie@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Keep going, it gets easier!', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-397336 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:43' AND u.email = 'alice@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'What song are you learning first?', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-395056 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:43' AND u.email = 'dave@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'The best kind of win', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-320453 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:44' AND u.email = 'eve@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'I have one of those too 😅', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-315773 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:44' AND u.email = 'eve@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Who was playing?', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-227108 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:46' AND u.email = 'charlie@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Worth every ringing minute', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-225848 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:46' AND u.email = 'dave@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Share the playlist 👀', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-225008 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:46' AND u.email = 'eve@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Count me in', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-206581 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:47' AND u.email = 'alice@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Leg day is the best day', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-197221 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:47' AND u.email = 'eve@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'So true, teaching is the best test', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-191005 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:48' AND u.email = 'alice@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Recursion clicked for me the same way', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-178645 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:48' AND u.email = 'alice@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'I''ll bring extra water', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-172657 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:49' AND u.email = 'dave@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Count me in', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-166657 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:49' AND u.email = 'alice@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'I''m in for Friday', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-159877 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:49' AND u.email = 'charlie@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Which one did you go with?', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-109787 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:51' AND u.email = 'alice@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Two days of pain sounds about right', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-104267 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:51' AND u.email = 'alice@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Did you keep your old shortcuts?', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-94187 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:51' AND u.email = 'alice@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Saving this', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-87947 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:51' AND u.email = 'alice@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Couldn''t agree more', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-86327 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:51' AND u.email = 'alice@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Learned this the hard way too', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-80987 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:51' AND u.email = 'alice@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Looks great!', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-101586 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:53' AND u.email = 'bob@test.dev';
INSERT INTO comments (post_id, author_id, content, created_at)
SELECT p.id, u.id, 'Can you share the full size?', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-100146 seconds') FROM seed_ids p, users u
WHERE p.key = 'post:53' AND u.email = 'bob@test.dev';

-- Private conversation (already read) ---------------------------------------

INSERT INTO private_messages (sender_id, recipient_id, content, read_at, created_at)
SELECT a.id, b.id, 'Hey! Are you coming to the football match on Friday?', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-17940 seconds'), strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-18000 seconds') FROM users a, users b
WHERE a.email = 'bob@test.dev' AND b.email = 'alice@test.dev';
INSERT INTO private_messages (sender_id, recipient_id, content, read_at, created_at)
SELECT a.id, b.id, 'Yes! I''ll bring water this time 😅', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-17640 seconds'), strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-17700 seconds') FROM users a, users b
WHERE a.email = 'alice@test.dev' AND b.email = 'bob@test.dev';
INSERT INTO private_messages (sender_id, recipient_id, content, read_at, created_at)
SELECT a.id, b.id, 'Perfect. Also thanks for the tip on SQL joins, drawing the tables really helped.', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-17340 seconds'), strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-17400 seconds') FROM users a, users b
WHERE a.email = 'bob@test.dev' AND b.email = 'alice@test.dev';
INSERT INTO private_messages (sender_id, recipient_id, content, read_at, created_at)
SELECT a.id, b.id, 'Told you. Paper beats guessing every time.', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-16980 seconds'), strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-17040 seconds') FROM users a, users b
WHERE a.email = 'alice@test.dev' AND b.email = 'bob@test.dev';
INSERT INTO private_messages (sender_id, recipient_id, content, read_at, created_at)
SELECT a.id, b.id, 'Your new wallpaper looks great by the way', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-10740 seconds'), strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-10800 seconds') FROM users a, users b
WHERE a.email = 'bob@test.dev' AND b.email = 'alice@test.dev';
INSERT INTO private_messages (sender_id, recipient_id, content, read_at, created_at)
SELECT a.id, b.id, 'Thank you! Sending you the full size 🎨', strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-10500 seconds'), strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-10560 seconds') FROM users a, users b
WHERE a.email = 'alice@test.dev' AND b.email = 'bob@test.dev';

-- Notifications that match the state above ----------------------------------

INSERT INTO notifications (user_id, type, payload, is_read, created_at)
SELECT r.id, 'group_invitation', json_object('invitation_id', i.id, 'group_id', g.id, 'group_title', grp.title, 'inviter', json_object('id', a.id, 'first_name', a.first_name, 'last_name', a.last_name, 'nickname', a.nickname, 'avatar_path', a.avatar_path)), 1, strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-380890 seconds')
FROM users r, users a, seed_ids i, seed_ids g, groups grp
WHERE r.email = 'dave@test.dev' AND a.email = 'eve@test.dev' AND i.key = 'invitation:1' AND g.key = 'group:2' AND grp.id = g.id;
INSERT INTO notifications (user_id, type, payload, is_read, created_at)
SELECT r.id, 'group_join_request', json_object('request_id', q.id, 'group_id', g.id, 'group_title', grp.title, 'requester', json_object('id', a.id, 'first_name', a.first_name, 'last_name', a.last_name, 'nickname', a.nickname, 'avatar_path', a.avatar_path)), 1, strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-380876 seconds')
FROM users r, users a, seed_ids q, seed_ids g, groups grp
WHERE r.email = 'dave@test.dev' AND a.email = 'eve@test.dev' AND q.key = 'request:2' AND g.key = 'group:1' AND grp.id = g.id;
INSERT INTO notifications (user_id, type, payload, is_read, created_at)
SELECT r.id, 'group_event_created', json_object('event_id', e.id, 'event_title', ev.title, 'event_at', strftime('%Y-%m-%dT%H:%M:%SZ', ev.event_at), 'group_id', g.id, 'group_title', grp.title, 'creator', json_object('id', a.id, 'first_name', a.first_name, 'last_name', a.last_name, 'nickname', a.nickname, 'avatar_path', a.avatar_path)), 0, strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-380876 seconds')
FROM users r, users a, seed_ids e, events ev, seed_ids g, groups grp
WHERE r.email = 'frank@test.dev' AND a.email = 'dave@test.dev' AND e.key = 'event:1' AND ev.id = e.id AND g.key = 'group:1' AND grp.id = g.id;
INSERT INTO notifications (user_id, type, payload, is_read, created_at)
SELECT r.id, 'group_event_created', json_object('event_id', e.id, 'event_title', ev.title, 'event_at', strftime('%Y-%m-%dT%H:%M:%SZ', ev.event_at), 'group_id', g.id, 'group_title', grp.title, 'creator', json_object('id', a.id, 'first_name', a.first_name, 'last_name', a.last_name, 'nickname', a.nickname, 'avatar_path', a.avatar_path)), 0, strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-380876 seconds')
FROM users r, users a, seed_ids e, events ev, seed_ids g, groups grp
WHERE r.email = 'frank@test.dev' AND a.email = 'dave@test.dev' AND e.key = 'event:2' AND ev.id = e.id AND g.key = 'group:1' AND grp.id = g.id;
INSERT INTO notifications (user_id, type, payload, is_read, created_at)
SELECT r.id, 'follow_accepted', json_object('user', json_object('id', a.id, 'first_name', a.first_name, 'last_name', a.last_name, 'nickname', a.nickname, 'avatar_path', a.avatar_path)), 1, strftime('%Y-%m-%d %H:%M:%S+00:00', 'now', '-4281 seconds')
FROM users r, users a WHERE r.email = 'alice@test.dev' AND a.email = 'bob@test.dev';

DROP TABLE seed_ids;
