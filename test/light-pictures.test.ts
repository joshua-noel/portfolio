import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { migrate } from "../src/lib/migrate.ts";
import { renderMarkdown } from "../src/lib/markdown.ts";
import { lightUploadName } from "../src/lib/light-pictures.ts";

/**
 * A picture may have a second, light-theme version, written in a post's Markdown on the image's address:
 * `![text](/uploads/<dark>#light=/uploads/<light>)`. Posts without it must render as they always did, and the light address
 * is accepted only when it is one of the site's own upload addresses.
 */

const DARK = "/uploads/0123456789abcdef.webp";
const LIGHT = "/uploads/fedcba9876543210.png";

test("a post saved before the light pictures renders exactly as it did", async () => {
  const cases: [string, string][] = [
    [`![a drawing](${DARK})`, `<p><img src="${DARK}" alt="a drawing"></p>`],
    [`![](/x.png)`, `<p><img src="/x.png" alt=""></p>`],
    [`![x](${DARK} "a title")`, `<p><img src="${DARK}" alt="x" title="a title"></p>`],
    [`[![x](${DARK})](/go)`, `<p><a href="/go"><img src="${DARK}" alt="x"></a></p>`],
    [
      `<img src="${DARK}" alt="raw" class="mine">`,
      `<img src="${DARK}" alt="raw" class="mine">`,
    ],
    [`![x](${DARK}#top)`, `<p><img src="${DARK}#top" alt="x"></p>`],
    [
      `![x](https://example.com/a.png?light=1)`,
      `<p><img src="https://example.com/a.png?light=1" alt="x"></p>`,
    ],
  ];
  for (const [markdown, html] of cases)
    assert.equal(await renderMarkdown(markdown), html, markdown);
});

test("a picture with a light version is two pictures, one per theme, with the same text, both lazy", async () => {
  assert.equal(
    await renderMarkdown(`![A "drawing" & more](${DARK}#light=${LIGHT})`),
    `<p><img src="${DARK}" alt="A &#x22;drawing&#x22; &#x26; more" class="pic-dark" loading="lazy">` +
      `<img src="${LIGHT}" alt="A &#x22;drawing&#x22; &#x26; more" class="pic-light" loading="lazy"></p>`,
  );
  // In a link, and in raw HTML (which carries its own class), and two in a row.
  assert.equal(
    await renderMarkdown(`[![x](${DARK}#light=${LIGHT})](/go)`),
    `<p><a href="/go"><img src="${DARK}" alt="x" class="pic-dark" loading="lazy"><img src="${LIGHT}" alt="x" class="pic-light" loading="lazy"></a></p>`,
  );
  assert.match(
    await renderMarkdown(`<img src="${DARK}#light=${LIGHT}" alt="r" class="mine">`),
    /<img src="\/uploads\/0123456789abcdef\.webp" alt="r" class="mine pic-dark" loading="lazy"><img src="\/uploads\/fedcba9876543210\.png" alt="r" class="mine pic-light" loading="lazy">/,
  );
  const two = await renderMarkdown(
    `![a](${DARK}#light=${LIGHT})\n\n![b](${DARK}#light=${LIGHT})`,
  );
  assert.equal((two.match(/<img /g) ?? []).length, 4);
});

test("a light address that is not one of our own upload addresses is dropped: one ordinary picture, and the value goes nowhere", async () => {
  const hostile = [
    "https://evil.example/x.png",
    "http://evil.example/uploads/fedcba9876543210.png",
    "//evil.example/uploads/fedcba9876543210.png",
    "javascript:alert(1)",
    "JAVASCRIPT:alert(1)",
    "data:image/png;base64,AAAA",
    "data:text/html,<script>alert(1)</script>",
    "/uploads/../fedcba9876543210.png",
    "/uploads/%2e%2e/fedcba9876543210.png",
    "/uploads/fedcba9876543210.svg",
    "/uploads/fedcba9876543210.PNG",
    "/uploads/FEDCBA9876543210.png",
    "/uploads/fedcba987654321.png",
    "/uploads/fedcba98765432100.png",
    "/uploads/fedcba9876543210.png?x=1",
    "/uploads/fedcba9876543210.png#x",
    "/uploads/fedcba9876543210.png/",
    "/uploads/fedcba9876543210.png\n",
    "/uploads/fedcba9876543210.png%0a",
    "/uploads//fedcba9876543210.png",
    "/uploads/sub/fedcba9876543210.png",
    "uploads/fedcba9876543210.png",
    "/other/fedcba9876543210.png",
    `/uploads/fedcba9876543210.png" onerror="alert(1)`,
    `/uploads/fedcba9876543210.png'><script>alert(1)</script>`,
    "/uploads/fedcba9876543210.png#light=/uploads/fedcba9876543210.png",
    "",
  ];
  for (const value of hostile) {
    assert.equal(lightUploadName(value), undefined, JSON.stringify(value));
    // (A newline ends the Markdown line, so it cannot be inside an address there; the check above covers it.)
    if (value.includes("\n")) continue;
    const html = await renderMarkdown(`![x](${DARK}#light=${value})`);
    // One ordinary picture; or, when the value breaks the Markdown itself (an unbalanced parenthesis), no picture, only text.
    if (html.startsWith("<p><img"))
      assert.equal(html, `<p><img src="${DARK}" alt="x"></p>`, JSON.stringify(value));
    else assert.doesNotMatch(html, /<img|<script|pic-light/, JSON.stringify(value));
    // The same inside raw HTML, where the attribute is parsed, not Markdown.
    const raw = await renderMarkdown(
      `<img src="${DARK}#light=${value.replace(/"/g, "&quot;")}" alt="x">`,
    );
    assert.doesNotMatch(
      raw,
      /pic-light|evil|javascript|data:|onerror|<script/i,
      JSON.stringify(value),
    );
  }
  // The valid names are exactly the upload route's: sixteen lower-case hex digits and a known extension.
  for (const ext of ["webp", "jpg", "png", "gif", "avif"]) {
    assert.equal(
      lightUploadName(`/uploads/0123456789abcdef.${ext}`),
      `0123456789abcdef.${ext}`,
    );
  }
});

test("migration 007 adds the light cover column to a database made by the code before it, and changes nothing else", () => {
  const read = (name: string): string =>
    readFileSync(new URL(`../src/migrations/${name}`, import.meta.url), "utf8");
  // What origin/main's db.ts applies: 001, 002, 003 (a data step, standing in here), 004, 005, 006.
  const before = [
    read("001_init.sql"),
    read("002_summary.sql"),
    "SELECT 1",
    read("004_users.sql"),
    read("005_session_credential.sql"),
    read("006_preview_token.sql"),
  ];
  const db = new DatabaseSync(":memory:");
  assert.equal(migrate(db, before), 6);
  db.prepare(
    "INSERT INTO posts (slug, title, body_md, summary, cover_image, status, published_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).run("old", "Old", "Body", "Sum", "0123456789abcdef.webp", "published", 5, 1, 2);
  const row = (): Record<string, unknown> => ({
    ...(db.prepare("SELECT * FROM posts WHERE slug = 'old'").get() as object),
  });
  const was = row();
  assert.equal("cover_light" in was, false);

  assert.equal(migrate(db, [...before, read("007_cover_light.sql")]), 1);
  assert.equal(
    (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version,
    7,
  );
  assert.deepEqual(
    row(),
    { ...was, cover_light: null },
    "the post survives, the new column is empty",
  );
  // The code before this change names its columns, so it still runs on the new schema.
  db.prepare(
    "INSERT INTO posts (slug, title, created_at, updated_at) VALUES (?, ?, ?, ?)",
  ).run("newer", "Newer", 3, 3);
  assert.equal(
    (
      db.prepare("SELECT cover_light FROM posts WHERE slug = 'newer'").get() as {
        cover_light: null;
      }
    ).cover_light,
    null,
  );
  assert.deepEqual(
    {
      ...(db
        .prepare(
          "SELECT id, slug, title, summary, cover_image, status, published_at, updated_at FROM posts WHERE slug = 'old'",
        )
        .get() as object),
    },
    {
      id: was.id,
      slug: "old",
      title: "Old",
      summary: "Sum",
      cover_image: "0123456789abcdef.webp",
      status: "published",
      published_at: 5,
      updated_at: 2,
    },
  );
});

test("raw HTML pictures: srcset, sizes and id are left off both copies, so the light one shows and no id is twice on the page", async () => {
  const html = await renderMarkdown(
    `<img src="${DARK}#light=${LIGHT}" srcset="/uploads/aaaaaaaaaaaaaaaa.webp 2x" sizes="100vw" id="fig" alt="r" class="mine">`,
  );
  assert.equal(
    html,
    `<img src="${DARK}" alt="r" class="mine pic-dark" loading="lazy"><img src="${LIGHT}" alt="r" class="mine pic-light" loading="lazy">`,
  );
  // A raw picture without the fragment keeps all of its attributes.
  assert.equal(
    await renderMarkdown(`<img src="${DARK}" srcset="/a 2x" sizes="100vw" id="fig">`),
    `<img src="${DARK}" srcset="/a 2x" sizes="100vw" id="fig">`,
  );
});
