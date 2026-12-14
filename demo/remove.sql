-- Removes everything added by seed.sql, plus real applications to demo projects
-- and real messages with demo accounts. Research topics are kept.
BEGIN;
DELETE FROM projects WHERE id::text LIKE 'de000000-%' OR professor_id::text LIKE 'de000000-%';
DELETE FROM refresh_tokens WHERE user_id::text LIKE 'de000000-%';
DELETE FROM user_roles WHERE user_id::text LIKE 'de000000-%';
DELETE FROM users WHERE id::text LIKE 'de000000-%';
DELETE FROM universities WHERE id::text LIKE 'de000000-%';
COMMIT;
