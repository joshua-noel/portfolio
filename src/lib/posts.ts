import { randomBytes, timingSafeEqual } from "node:crypto";
import { getDb, now } from "./db.ts";
import { excerptFrom, renderMarkdown } from "./markdown.ts";
import { slugify, uniqueSlug } from "./slug.ts";
import { NAME_PATTERN } from "./uploads.ts";

/** Everything a list view or a feed needs. Deliberately excludes the bodies. */
export interface PostSummary {
  id: number;
  slug: string;
  title: string;
  summary: string;
  cover_image: string | null;
  /** The light-theme version of the cover, when there is one (a name in the uploads directory). */
  cover_light: string | null;
  status: "draft" | "published";
  published_at: number | null;
  updated_at: number;
}

export interface Post extends PostSummary {
  body_md: string;
  body_html: string;
  excerpt: string | null;
  created_at: number;
}

// Listing a post costs a few hundred bytes; selecting * costs its entire
// rendered body, times however many posts are on the page.
const SUMMARY_COLUMNS =
  "id, slug, title, summary, cover_image, cover_light, status, published_at, updated_at";

/**
 * Published *and* due: a published_at in the future keeps a post out of the
 * feed until the clock catches up, which is the whole of the scheduling
 * feature.
 */
const PUBLIC_WHERE =
  "status = 'published' AND published_at IS NOT NULL AND published_at <= ?";

// A post's own columns, named: `SELECT *` would also carry its preview token
// into every object that is ever rendered or serialised.
const POST_COLUMNS = `${SUMMARY_COLUMNS}, body_md, body_html, excerpt, created_at`;

export function listPublished(limit = 50): PostSummary[] {
  return getDb()
    .prepare(
      `SELECT ${SUMMARY_COLUMNS} FROM posts
        WHERE ${PUBLIC_WHERE}
        ORDER BY published_at DESC
        LIMIT ?`,
    )
    .all(now(), limit) as unknown as PostSummary[];
}

/** How many posts `listPublished` could return: for "All N posts". */
export function countPublished(): number {
  const row = getDb()
    .prepare(`SELECT COUNT(*) AS n FROM posts WHERE ${PUBLIC_WHERE}`)
    .get(now()) as { n: number };
  return row.n;
}

export function getPublishedBySlug(slug: string): Post | undefined {
  return getDb()
    .prepare(`SELECT ${POST_COLUMNS} FROM posts WHERE slug = ? AND ${PUBLIC_WHERE}`)
    .get(slug, now()) as unknown as Post | undefined;
}

/** Published and due: what `/<slug>` serves. The same test as PUBLIC_WHERE, for a post already loaded. */
export const isPublic = (post: PostSummary): boolean =>
  post.status === "published" && post.published_at !== null && post.published_at <= now();

export function listAll(): PostSummary[] {
  return getDb()
    .prepare(
      `SELECT ${SUMMARY_COLUMNS} FROM posts
        ORDER BY COALESCE(published_at, updated_at) DESC`,
    )
    .all() as unknown as PostSummary[];
}

export function getById(id: number): Post | undefined {
  return getDb()
    .prepare(`SELECT ${POST_COLUMNS} FROM posts WHERE id = ?`)
    .get(id) as unknown as Post | undefined;
}

// --- preview links ---------------------------------------------------

/** 32 random bytes as base64url: always this many characters. */
const PREVIEW_TOKEN_LENGTH = 43;
const PREVIEW_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** What a lookup compares a malformed guess against: no stored token is all NUL bytes. */
const NO_TOKEN = Buffer.alloc(PREVIEW_TOKEN_LENGTH);

/** The post's preview token, or null when it has no preview link. */
export function getPreviewToken(id: number): string | null {
  const row = getDb().prepare("SELECT preview_token FROM posts WHERE id = ?").get(id) as
    { preview_token: string | null } | undefined;
  return row?.preview_token ?? null;
}

/**
 * Makes the post's preview token, or returns the one it has. With `replace`
 * a fresh token is always made, which revokes the old link. One UPDATE, so
 * two calls cannot hand out different tokens. `updated_at` is left alone: a
 * link is not an edit, and that column is the sitemap's lastmod.
 */
export function setPreviewToken(id: number, replace = false): string {
  const fresh = randomBytes(32).toString("base64url");
  getDb()
    .prepare(
      replace
        ? "UPDATE posts SET preview_token = ? WHERE id = ?"
        : "UPDATE posts SET preview_token = COALESCE(preview_token, ?) WHERE id = ?",
    )
    .run(fresh, id);
  return getPreviewToken(id)!;
}

/** Turns the link off. */
export function clearPreviewToken(id: number): void {
  getDb().prepare("UPDATE posts SET preview_token = NULL WHERE id = ?").run(id);
}

/**
 * The post a preview token opens, or undefined.
 *
 * Every post that has a token is compared, with no early exit, and a
 * malformed guess is compared against a token that cannot exist, so how long
 * this takes depends on neither the guess nor which post it matched. (Looking
 * the token up in an index instead would compare it byte by byte, and stop at
 * the first difference, inside SQLite.) Only the posts an author has made a
 * link for are scanned, so the cost is that of a handful of 43-byte compares.
 */
export function findByPreviewToken(token: string): Post | undefined {
  const wellFormed = PREVIEW_TOKEN_PATTERN.test(token);
  const probe = wellFormed ? Buffer.from(token, "latin1") : NO_TOKEN;
  const rows = getDb()
    .prepare("SELECT id, preview_token FROM posts WHERE preview_token IS NOT NULL")
    .all() as unknown as { id: number; preview_token: string }[];

  let found: number | undefined;
  for (const row of rows) {
    const stored = Buffer.from(row.preview_token, "latin1");
    if (stored.length === PREVIEW_TOKEN_LENGTH && timingSafeEqual(stored, probe)) {
      found = row.id;
    }
  }
  return wellFormed && found !== undefined ? getById(found) : undefined;
}

/** The id in an admin URL, if it names a post that exists. */
export function existingPostId(raw: string | undefined): number | undefined {
  const id = Number(raw);
  return Number.isInteger(id) && getById(id) ? id : undefined;
}

export function slugTaken(slug: string, exceptId?: number): boolean {
  const row = getDb()
    .prepare("SELECT 1 FROM posts WHERE slug = ? AND id IS NOT ?")
    .get(slug, exceptId ?? null);
  return row !== undefined;
}

export function createDraft(): Post {
  const timestamp = now();
  const slug = uniqueSlug(`untitled-${timestamp}`, (candidate) => slugTaken(candidate));
  const result = getDb()
    .prepare(
      `INSERT INTO posts (slug, title, created_at, updated_at)
       VALUES (?, ?, ?, ?)`,
    )
    .run(slug, "Untitled", timestamp, timestamp);
  return getById(Number(result.lastInsertRowid))!;
}

export interface PostInput {
  title: string;
  slug: string;
  body_md: string;
  excerpt: string | null;
  cover_image: string | null;
  /** Dropped (stored as none) unless it names a file the upload route could have made. */
  cover_light?: string | null;
  status: "draft" | "published";
  published_at: number | null;
}

/** Markdown renders here, once per save, so a page view is a SELECT. */
export async function savePost(id: number, input: PostInput): Promise<Post> {
  const title = input.title.trim() || "Untitled";
  // A typed slug goes through slugify too: it becomes a single path segment
  // and is interpolated into the sitemap, so `/`, `&` or spaces cannot stay.
  const requested = slugify(input.slug.trim() || title);
  // The only await in here. Everything after it is synchronous, so the slug
  // uniqueness check and the UPDATE cannot interleave with another save.
  const html = await renderMarkdown(input.body_md);
  const slug = uniqueSlug(requested, (candidate) => slugTaken(candidate, id));
  const excerpt = input.excerpt?.trim() || null;
  // Derived once here so no read path ever parses markdown.
  const summary = excerpt ?? excerptFrom(input.body_md);

  // Publishing stamps a time only if the author has not chosen one; a future
  // value is preserved so scheduling survives a re-save. Re-saving an
  // already published post with the date left empty keeps its date, or
  // every edit would bump it to the top of the feed.
  const current = getDb()
    .prepare("SELECT status, published_at FROM posts WHERE id = ?")
    .get(id) as Pick<PostSummary, "status" | "published_at"> | undefined;
  const kept = current?.status === "published" ? current.published_at : null;
  const publishedAt =
    input.status === "published"
      ? (input.published_at ?? kept ?? now())
      : input.published_at;

  getDb()
    .prepare(
      `UPDATE posts
          SET slug = ?, title = ?, body_md = ?, body_html = ?, excerpt = ?,
              summary = ?, cover_image = ?, cover_light = ?, status = ?, published_at = ?,
              updated_at = ?
        WHERE id = ?`,
    )
    .run(
      slug,
      title,
      input.body_md,
      html,
      excerpt,
      summary,
      input.cover_image,
      // A light cover needs a cover, and only an upload name of our own.
      input.cover_image && input.cover_light && NAME_PATTERN.test(input.cover_light)
        ? input.cover_light
        : null,
      input.status,
      publishedAt,
      now(),
      id,
    );

  return getById(id)!;
}

export function deletePost(id: number): void {
  getDb().prepare("DELETE FROM posts WHERE id = ?").run(id);
}

export const summaryOf = (post: PostSummary): string => post.summary;
