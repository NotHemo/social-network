-- Removes the demo accounts, and through ON DELETE CASCADE everything they
-- own (posts, comments, follows, messages, groups they created).

DELETE FROM users
WHERE email IN (
    'alice@test.dev', 'bob@test.dev', 'charlie@test.dev',
    'dave@test.dev', 'eve@test.dev', 'frank@test.dev'
);
