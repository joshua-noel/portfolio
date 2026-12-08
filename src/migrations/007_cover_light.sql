-- A second, light-theme version of a post's cover picture. NULL means the post
-- has none, and the cover is shown as it always was in both themes. The value
-- is the name of a file in the uploads directory (the same kind of name
-- `cover_image` holds); src/lib/posts.ts accepts nothing else.
--
-- Additive: every existing post keeps all its columns and starts with no
-- light cover.
ALTER TABLE posts ADD COLUMN cover_light TEXT;
