-- Removes the demo content: everything the demo accounts own (their posts,
-- comments, messages, follows and notifications, and through ON DELETE
-- CASCADE the groups they created with members, events and chat). The
-- accounts themselves are removed by 000016's down migration.

DELETE FROM groups
WHERE title IN ('Ahjin Guild', 'Hunters Association', 'Reboot01 Cohort')
  AND creator_id IN (SELECT id FROM users WHERE email IN ('alice@test.dev', 'bob@test.dev', 'charlie@test.dev', 'dave@test.dev', 'eve@test.dev', 'frank@test.dev'));

DELETE FROM posts WHERE author_id IN (SELECT id FROM users WHERE email IN ('alice@test.dev', 'bob@test.dev', 'charlie@test.dev', 'dave@test.dev', 'eve@test.dev', 'frank@test.dev'));

DELETE FROM comments WHERE author_id IN (SELECT id FROM users WHERE email IN ('alice@test.dev', 'bob@test.dev', 'charlie@test.dev', 'dave@test.dev', 'eve@test.dev', 'frank@test.dev'));

DELETE FROM private_messages
WHERE sender_id IN (SELECT id FROM users WHERE email IN ('alice@test.dev', 'bob@test.dev', 'charlie@test.dev', 'dave@test.dev', 'eve@test.dev', 'frank@test.dev'))
  AND recipient_id IN (SELECT id FROM users WHERE email IN ('alice@test.dev', 'bob@test.dev', 'charlie@test.dev', 'dave@test.dev', 'eve@test.dev', 'frank@test.dev'));

DELETE FROM followers
WHERE follower_id IN (SELECT id FROM users WHERE email IN ('alice@test.dev', 'bob@test.dev', 'charlie@test.dev', 'dave@test.dev', 'eve@test.dev', 'frank@test.dev'))
  AND followee_id IN (SELECT id FROM users WHERE email IN ('alice@test.dev', 'bob@test.dev', 'charlie@test.dev', 'dave@test.dev', 'eve@test.dev', 'frank@test.dev'));

DELETE FROM notifications WHERE user_id IN (SELECT id FROM users WHERE email IN ('alice@test.dev', 'bob@test.dev', 'charlie@test.dev', 'dave@test.dev', 'eve@test.dev', 'frank@test.dev'));
