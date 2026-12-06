-- A secret address for reading a post before it is published. NULL means the
-- post has no preview link. The token is made on request (src/lib/posts.ts),
-- replaced to revoke the old link, and cleared to turn the link off; it is
-- compared in constant time and is never listed, served or indexed.
--
-- Additive: every existing post keeps all its columns and starts with no link.
ALTER TABLE posts ADD COLUMN preview_token TEXT;
