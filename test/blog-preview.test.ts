import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  build,
  ROOT,
  start,
  OWNER,
  type Response,
  type Server,
} from "./helpers/server.ts";

if (process.env.PORTFOLIO_SKIP_E2E) process.exit(0);

const BLOG = "https://blog.test";
const LEARN = "https://learn.test";
const samples = join(ROOT, "content", "learn");
const JSON_TYPE = { "content-type": "application/json" };
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

let out: string;
let server: Server;
let cookie: string;

let ipCounter = 0;
const freshIp = (): Record<string, string> => ({
  "x-forwarded-for": `198.51.100.${(ipCounter = (ipCounter % 250) + 1)}`,
});

async function signIn(target: Server): Promise<string> {
  const login = await target.request("blog", "POST", "/api/login", {
    form: { username: OWNER.username, password: OWNER.password, next: "/admin" },
    origin: BLOG,
    headers: freshIp(),
  });
  assert.equal(login.status, 303);
  return login.cookies.find((c) => c.startsWith("portfolio_session="))!.split(";")[0]!;
}

before(async () => {
  out = build({ PORTFOLIO_LEARN_CONTENT_DIRS: samples });
  server = await start({ out, contentDirs: [samples] });
  cookie = await signIn(server);
});
after(async () => {
  await server?.stop();
});

// --- helpers: the admin API as the editor uses it ----------------------

const api = (
  method: string,
  path: string,
  json?: unknown,
  options: { cookie?: string | null; origin?: string | null } = {},
): Promise<Response> =>
  server.request("blog", method, path, {
    cookie: options.cookie === null ? undefined : (options.cookie ?? cookie),
    origin: options.origin === undefined ? BLOG : options.origin,
    ...(json === undefined ? {} : { body: JSON.stringify(json), headers: JSON_TYPE }),
  });

const WEBP = (tag: string) => Buffer.from(`RIFF\x24\0\0\0WEBPVP8 ${tag}`);

async function upload(bytes: Uint8Array): Promise<string> {
  const res = await server.request("blog", "POST", "/api/upload", {
    cookie,
    origin: BLOG,
    body: bytes,
    headers: { "content-type": "image/webp" },
  });
  assert.equal(res.status, 200);
  return (JSON.parse(res.text) as { name: string }).name;
}

async function newPost(): Promise<number> {
  const res = await api("POST", "/api/posts");
  assert.equal(res.status, 303);
  return Number(String(res.headers.location).split("/").pop());
}

interface Fields {
  title?: string;
  slug?: string;
  body_md?: string;
  cover_image?: string | null;
  status?: "draft" | "published";
  published_at?: string;
}

async function save(id: number, fields: Fields): Promise<{ slug: string }> {
  const res = await api("PUT", `/api/posts/${id}`, {
    title: "A title",
    slug: "",
    body_md: "Some words.",
    excerpt: "",
    cover_image: null,
    status: "draft",
    published_at: "",
    ...fields,
  });
  assert.equal(res.status, 200, res.text);
  return JSON.parse(res.text) as { slug: string };
}

/** Asks for the post's link; returns the whole address and the token in it. */
async function link(
  id: number,
  replace?: boolean,
): Promise<{ url: string; token: string }> {
  const res = await api(
    "POST",
    `/api/posts/${id}/preview`,
    replace ? { replace: true } : undefined,
  );
  assert.equal(res.status, 200, res.text);
  const { url } = JSON.parse(res.text) as { url: string };
  assert.ok(url.startsWith(`${BLOG}/preview/`), url);
  return { url, token: url.slice(`${BLOG}/preview/`.length) };
}

const preview = (token: string, extra: { cookie?: string } = {}): Promise<Response> =>
  server.request("blog", "GET", `/preview/${token}`, extra);

const article = (html: string): string => {
  const start = html.indexOf("<article>");
  const end = html.indexOf("</footer>", start);
  assert.ok(start >= 0 && end > start, "an article and its footer");
  return html.slice(start, end + "</footer>".length);
};

const without = (headers: Response["headers"], ...names: string[]) =>
  Object.fromEntries(
    Object.entries(headers).filter(([name]) => !["date", ...names].includes(name)),
  );

// --- the link ---------------------------------------------------------

test("a link is made on request, kept by a second request, replaced on demand (the old one stops) and removed", async () => {
  const id = await newPost();
  const slug = (await save(id, { title: "Link life", slug: "link-life" })).slug;

  // No link until one is asked for.
  assert.equal((await preview("A".repeat(43))).status, 404);

  const first = await link(id);
  assert.match(first.token, TOKEN);
  assert.equal((await preview(first.token)).status, 200);

  // Asking again, with nothing said, returns the same link; saving does not change it.
  assert.equal((await link(id)).token, first.token);
  await save(id, { title: "Link life", slug, body_md: "Edited." });
  assert.equal((await link(id)).token, first.token);
  assert.match((await preview(first.token)).text, /Edited\./);

  // Replacing makes a new one and revokes the old.
  const second = await link(id, true);
  assert.match(second.token, TOKEN);
  assert.notEqual(second.token, first.token);
  assert.equal((await preview(first.token)).status, 404);
  assert.equal((await preview(second.token)).status, 200);

  // Another post's link is another secret.
  const otherId = await newPost();
  assert.notEqual((await link(otherId)).token, second.token);

  // Off: the address is dead, turning it off twice is fine, and the next link is a new one.
  assert.equal((await api("DELETE", `/api/posts/${id}/preview`)).status, 204);
  assert.equal((await preview(second.token)).status, 404);
  assert.equal((await api("DELETE", `/api/posts/${id}/preview`)).status, 204);
  const third = await link(id);
  assert.notEqual(third.token, second.token);
  assert.notEqual(third.token, first.token);
  assert.equal((await preview(second.token)).status, 404);
  assert.equal((await preview(third.token)).status, 200);
});

test("the editor page says whether a link exists and never carries the token", async () => {
  const id = await newPost();
  const hidden = (html: string): boolean =>
    /id="preview-replace"[^>]*\bhidden\b/.test(html);

  const before = await server.request("blog", "GET", `/admin/${id}`, { cookie });
  assert.equal(before.status, 200);
  assert.ok(hidden(before.text), "no link yet: nothing to replace");
  assert.match(before.text, /Open preview/);
  assert.match(before.text, /Copy preview link/);
  assert.match(before.text, /Turn the link off/);
  assert.match(before.text, /Save first: the preview shows the saved post/);

  const { token } = await link(id);
  const after = await server.request("blog", "GET", `/admin/${id}`, { cookie });
  assert.ok(!hidden(after.text), "a link exists: it can be replaced or turned off");
  assert.ok(!after.text.includes(token));
});

// --- the page ---------------------------------------------------------

test("a draft's preview shows its title, cover, images and body under a banner, with the three headers and nothing that promotes it", async () => {
  const cover = await upload(WEBP("cover of a draft"));
  const inBody = await upload(WEBP("image in the body of a draft"));
  const id = await newPost();
  const { slug } = await save(id, {
    title: "A draft to read",
    slug: "a-draft-to-read",
    body_md: `Hello **world**.\n\n![alt text](/uploads/${inBody})\n\n## A heading\n`,
    cover_image: cover,
    published_at: "2026-01-02T03:04",
  });
  const { token } = await link(id);

  const res = await preview(token);
  assert.equal(res.status, 200);
  assert.match(String(res.headers["content-type"]), /^text\/html/);
  assert.equal(res.headers["x-robots-tag"], "noindex, nofollow, noarchive");
  assert.equal(res.headers["cache-control"], "private, no-store");
  assert.equal(res.headers["referrer-policy"], "no-referrer");

  const html = res.text;
  assert.match(html, /<h1>A draft to read<\/h1>/);
  assert.ok(html.includes(`<img class="post-cover" src="/uploads/${cover}" alt="">`));
  assert.ok(html.includes(`<img src="/uploads/${inBody}" alt="alt text">`));
  assert.match(html, /<strong>world<\/strong>/);
  assert.match(html, /<h3>A heading<\/h3>/);
  assert.ok(
    html.indexOf("Preview: this post is not published.") < html.indexOf("<article>"),
    "the banner comes first",
  );
  // The uploaded images are reachable: the page is readable, not just well formed.
  assert.equal((await server.request("blog", "GET", `/uploads/${cover}`)).status, 200);

  // Nothing that names the page, promotes it or lets a crawler keep it.
  assert.ok(
    !/og:|twitter:|rel="canonical"/.test(html),
    "no link-preview tags, no canonical",
  );
  assert.match(html, /<meta name="robots" content="noindex, nofollow, noarchive">/);
  assert.match(html, /<meta name="referrer" content="no-referrer">/);
  assert.ok(!html.includes(token), "the page does not repeat its own address");

  // It is not the public post: the draft has no public address.
  assert.equal((await server.request("blog", "GET", `/${slug}`)).status, 404);
  // The public page of the same post carries none of the above.
  await save(id, {
    title: "A draft to read",
    slug,
    body_md: `Hello **world**.\n\n![alt text](/uploads/${inBody})\n\n## A heading\n`,
    cover_image: cover,
    status: "published",
    published_at: "2026-01-02T03:04",
  });
  const live = await server.request("blog", "GET", `/${slug}`);
  assert.equal(live.status, 200);
  assert.ok(!live.text.includes("Preview: this post is not published."));
  assert.match(live.text, /rel="canonical"/);
  assert.match(live.text, /og:image/);
});

test("the preview's article is the public article, byte for byte, once the post is published", async () => {
  const id = await newPost();
  const body = "Intro with `code`.\n\n> A quote\n\n1. one\n2. two\n";
  const { slug } = await save(id, {
    title: "Same markup",
    slug: "same-markup",
    body_md: body,
    published_at: "2026-02-03T04:05",
  });
  const { token } = await link(id);
  const draft = article((await preview(token)).text);

  await save(id, {
    title: "Same markup",
    slug,
    body_md: body,
    status: "published",
    published_at: "2026-02-03T04:05",
  });
  const live = article((await server.request("blog", "GET", `/${slug}`)).text);
  assert.equal(draft, live);
});

test("a published post that is due sends its preview link to its public address; one with a future date is still previewable", async () => {
  const due = await newPost();
  const { slug } = await save(due, {
    title: "Already out",
    slug: "already-out",
    status: "published",
    published_at: "2026-01-01T00:00",
  });
  const dueLink = await link(due);
  const moved = await preview(dueLink.token);
  assert.equal(moved.status, 302);
  assert.equal(moved.headers.location, `/${slug}`);
  assert.equal(moved.text, "");
  assert.equal(moved.headers["referrer-policy"], "no-referrer");
  assert.equal(moved.headers["cache-control"], "private, no-store");
  assert.equal((await server.request("blog", "GET", `/${slug}`)).status, 200);

  // The same link serves the preview again once the post goes back to draft.
  await save(due, {
    title: "Already out",
    slug,
    status: "draft",
    published_at: "2026-01-01T00:00",
  });
  assert.equal((await preview(dueLink.token)).status, 200);

  const later = await newPost();
  const scheduled = await save(later, {
    title: "Coming soon",
    slug: "coming-soon",
    status: "published",
    published_at: "2999-01-01T00:00",
  });
  const soon = await link(later);
  const shown = await preview(soon.token);
  assert.equal(shown.status, 200);
  assert.match(shown.text, /Preview: this post is not published\./);
  assert.equal((await server.request("blog", "GET", `/${scheduled.slug}`)).status, 404);
});

test("every miss is the answer to an unknown post: same status, same page, same headers", async () => {
  const id = await newPost();
  await save(id, { title: "Secret", slug: "secret-post" });
  const real = (await link(id)).token;
  const unknown = await server.request("blog", "GET", "/no-such-post");
  assert.equal(unknown.status, 404);

  const flipped = `${real.slice(0, -1)}${real.endsWith("A") ? "B" : "A"}`;
  const misses: [string, string][] = [
    ["well formed, not issued", "/preview/" + "Zq9_-".repeat(9).slice(0, 43)],
    ["one character wrong", `/preview/${flipped}`],
    ["too short", `/preview/${real.slice(0, 42)}`],
    ["too long", `/preview/${real}A`],
    ["far too long", `/preview/${"a".repeat(3000)}`],
    ["a character a token never has", `/preview/${real.slice(0, 42)}.`],
    ["a NUL", "/preview/%00"],
    ["the slug of a post", "/preview/secret-post"],
    ["a space in the middle", `/preview/${real.slice(0, 20)}%20${real.slice(21)}`],
  ];
  for (const [what, path] of misses) {
    const res = await server.request("blog", "GET", path);
    assert.equal(res.status, 404, what);
    assert.equal(res.text, unknown.text, `${what}: the body`);
    assert.deepEqual(
      without(res.headers),
      without(unknown.headers),
      `${what}: the headers`,
    );
  }

  // No token at all: `/preview` is the address of a post called "preview" (there is none), and
  // with a trailing slash the framework sends it there, as it does for any other path.
  const bare = await server.request("blog", "GET", "/preview");
  assert.equal(bare.status, 404);
  assert.equal(bare.text, unknown.text);
  const slash = await server.request("blog", "GET", "/preview/");
  const otherSlash = await server.request("blog", "GET", "/no-such-post/");
  assert.equal(slash.status, otherSlash.status);
  assert.equal(slash.headers.location, "/preview");

  // The real one still works, and it is the only thing that does.
  assert.equal((await preview(real)).status, 200);
});

test("the page of an unknown post, and a published post's page, are the markup they were before the preview existed", async () => {
  const cover = "RIFF\x24\0\0\0WEBPVP8 pretend-image-bytes";
  const name = await upload(Buffer.from(cover));
  const id = await newPost();
  await save(id, {
    title: "A fixed title",
    slug: "fixed-post",
    body_md: `Hello **world**.\n\n![alt](/uploads/${name})\n\n## Heading\n\n- a\n- b\n`,
    cover_image: name,
    status: "published",
    published_at: "2026-01-02T03:04",
  });
  const main = (html: string): string =>
    html.slice(html.indexOf("<main"), html.indexOf("</main>") + 7);

  assert.equal(
    main((await server.request("blog", "GET", "/fixed-post")).text),
    `<main class="blog-main" id="main"><article><div class="post-header"><span class="card-date"><time datetime="2026-01-02T03:04:00.000Z">2 Jan 2026</time></span><h1>A fixed title</h1></div><img class="post-cover" src="/uploads/${name}" alt=""><div class="prose"><p>Hello <strong>world</strong>.</p>\n<p><img src="/uploads/${name}" alt="alt"></p>\n<h3>Heading</h3>\n<ul>\n<li>a</li>\n<li>b</li>\n</ul></div></article><footer class="post-footer"><a href="/"><span aria-hidden="true">←</span> All writing</a></footer></main>`,
  );
  const missing = await server.request("blog", "GET", "/no-such-post");
  assert.equal(
    main(missing.text),
    `<main class="blog-main" id="main"><h1>Not found</h1><p class="post-empty">That post does not exist. <a href="/">Back to writing</a>.</p></main>`,
  );
  // The public pages keep the policy they had.
  assert.equal(missing.headers["referrer-policy"], "strict-origin-when-cross-origin");
  assert.equal(
    (await server.request("blog", "GET", "/fixed-post")).headers["referrer-policy"],
    "strict-origin-when-cross-origin",
  );
});

// The image overlay is a script that enhances the page; the markup is not touched.
async function overlayScript(html: string): Promise<string | undefined> {
  const srcs = [
    ...html.matchAll(/<script[^>]*\btype="module"[^>]*\bsrc="(\/_astro\/[^"]+)"/g),
  ].map((m) => m[1]!);
  for (const src of srcs) {
    const res = await server.request("blog", "GET", src);
    assert.equal(res.status, 200, src);
    if (res.text.includes("View image full screen")) return res.text;
  }
  return undefined;
}

test("a post page and a draft's preview both load the image overlay script, and it is served", async () => {
  const name = await upload(WEBP("overlay image"));
  const id = await newPost();
  const { slug } = await save(id, {
    title: "With pictures",
    slug: "with-pictures",
    body_md: `![one](/uploads/${name})\n\n![two](/uploads/${name})\n`,
    cover_image: name,
    published_at: "2026-01-02T03:04",
  });
  const { token } = await link(id);

  const draft = (await preview(token)).text;
  const draftScript = await overlayScript(draft);
  assert.ok(draftScript, "the preview loads the overlay script");
  assert.match(draftScript, /showModal/);

  await save(id, {
    title: "With pictures",
    slug,
    body_md: `![one](/uploads/${name})\n\n![two](/uploads/${name})\n`,
    cover_image: name,
    status: "published",
    published_at: "2026-01-02T03:04",
  });
  const live = (await server.request("blog", "GET", `/${slug}`)).text;
  assert.ok(await overlayScript(live), "the public post loads the overlay script");

  // The script is a file of our own: nothing inline, and the images are not rewritten.
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>[^<]*showModal/.test(live));
  assert.ok(live.includes(`<img src="/uploads/${name}" alt="one">`));
  assert.ok(!/<dialog/.test(live), "the overlay is made by the script, not served");
});

test("a post with no image still renders, and its page has no image to open", async () => {
  const id = await newPost();
  await save(id, {
    title: "Words only",
    slug: "words-only",
    body_md: "Just words.\n",
    status: "published",
    published_at: "2026-01-02T03:04",
  });
  const res = await server.request("blog", "GET", "/words-only");
  assert.equal(res.status, 200);
  assert.match(res.text, /<h1>Words only<\/h1>/);
  assert.match(res.text, /<p>Just words\.<\/p>/);
  assert.ok(!/<img/.test(res.text));
});

test("the preview address exists on the blog host alone", async () => {
  const id = await newPost();
  await save(id, { title: "Only on the blog", slug: "only-on-the-blog" });
  const { token } = await link(id);
  assert.equal((await server.request("learn", "GET", `/preview/${token}`)).status, 404);
  assert.equal((await server.request("site", "GET", `/preview/${token}`)).status, 404);
  // The route tree's own prefix is not an address.
  const prefixed = await server.request("site", "GET", `/blog/preview/${token}`);
  assert.equal(prefixed.status, 301);
  assert.equal(prefixed.headers.location, `${BLOG}/preview/${token}`);
});

// --- the admin API ---------------------------------------------------

test("only the signed-in admin, from this site's own pages, may make, replace or remove a link", async () => {
  const id = await newPost();
  const path = `/api/posts/${id}/preview`;
  const hasLink = async (): Promise<boolean> =>
    !/id="preview-replace"[^>]*\bhidden\b/.test(
      (await server.request("blog", "GET", `/admin/${id}`, { cookie })).text,
    );

  // Anonymous.
  assert.equal((await api("POST", path, undefined, { cookie: null })).status, 401);
  assert.equal((await api("DELETE", path, undefined, { cookie: null })).status, 401);
  assert.equal(
    (await api("POST", path, undefined, { cookie: "portfolio_session=nonsense" })).status,
    401,
  );

  // A reader of the lecture site is not the admin, under either cookie name.
  assert.equal(
    server.user(["add", "preview-reader", "--role", "admin"], {
      password: "correct horse battery",
    }).status,
    0,
  );
  const learn = await server.request("learn", "POST", "/signin", {
    form: { username: "preview-reader", password: "correct horse battery", next: "/" },
    origin: LEARN,
    headers: freshIp(),
  });
  const learnCookie = learn.cookies.find((c) => c.startsWith("__Host-learn_session="));
  assert.ok(learnCookie, "signed in on the lecture host");
  const token = learnCookie.split(";")[0]!.split("=")[1]!;
  for (const name of ["portfolio_session", "__Host-learn_session"]) {
    assert.equal(
      (await api("POST", path, undefined, { cookie: `${name}=${token}` })).status,
      401,
      name,
    );
    assert.equal(
      (await api("DELETE", path, undefined, { cookie: `${name}=${token}` })).status,
      401,
      name,
    );
  }

  // The admin, from somewhere else (or from nowhere): refused before anything happens.
  for (const origin of [null, "https://evil.test", LEARN, `${BLOG}.evil.test`]) {
    assert.equal(
      (await api("POST", path, undefined, { origin })).status,
      403,
      String(origin),
    );
    assert.equal(
      (await api("POST", path, { replace: true }, { origin })).status,
      403,
      String(origin),
    );
    assert.equal(
      (await api("DELETE", path, undefined, { origin })).status,
      403,
      String(origin),
    );
  }
  assert.equal(await hasLink(), false, "none of those made a link");

  // The admin from the site itself.
  assert.equal((await api("POST", path)).status, 200);
  assert.equal(await hasLink(), true);
  // ... and a refused delete leaves it.
  assert.equal(
    (await api("DELETE", path, undefined, { origin: "https://evil.test" })).status,
    403,
  );
  assert.equal(await hasLink(), true);
  assert.equal((await api("DELETE", path)).status, 204);
  assert.equal(await hasLink(), false);
});

test("a post that does not exist is a 404, and a body that is not an object is a 400", async () => {
  for (const id of ["999999", "0", "-1", "1.5", "abc", "1e3"]) {
    assert.equal(
      (await api("POST", `/api/posts/${id}/preview`)).status,
      404,
      `POST ${id}`,
    );
    assert.equal(
      (await api("DELETE", `/api/posts/${id}/preview`)).status,
      404,
      `DELETE ${id}`,
    );
  }
  const id = await newPost();
  const path = `/api/posts/${id}/preview`;
  const bad = (body: string) =>
    server.request("blog", "POST", path, {
      cookie,
      origin: BLOG,
      body,
      headers: JSON_TYPE,
    });
  assert.equal((await bad("{nope")).status, 400);
  assert.equal((await bad("[1]")).status, 400);
  assert.equal((await bad("null")).status, 400);
  assert.equal((await bad(JSON.stringify({ x: "y".repeat(1000) }))).status, 413);
  // Anything but `replace: true` is not a replacement.
  const first = await link(id);
  assert.equal((await bad(JSON.stringify({ replace: "yes" }))).status, 200);
  assert.equal((await link(id)).token, first.token);
});

// --- where a draft must never show up --------------------------------

test("a draft with a link, or a scheduled post with one, is in no list, feed or sitemap", async () => {
  const draft = await newPost();
  await save(draft, { title: "Listed nowhere draft", slug: "listed-nowhere-draft" });
  const scheduled = await newPost();
  await save(scheduled, {
    title: "Listed nowhere scheduled",
    slug: "listed-nowhere-scheduled",
    status: "published",
    published_at: "2999-01-01T00:00",
  });
  const tokens = [(await link(draft)).token, (await link(scheduled)).token];

  for (const path of ["/", "/rss.xml", "/sitemap.xml", "/robots.txt"]) {
    const res = await server.request("blog", "GET", path);
    assert.equal(res.status, 200, path);
    assert.ok(!/listed-nowhere|Listed nowhere/.test(res.text), `${path} names the post`);
    assert.ok(!res.text.includes("/preview/"), `${path} names a preview address`);
    for (const token of tokens)
      assert.ok(!res.text.includes(token), `${path} has a token`);
  }
  assert.ok(
    !(await server.request("site", "GET", "/sitemap.xml")).text.includes(
      "listed-nowhere",
    ),
  );
});

// --- the database ----------------------------------------------------

test("a database made by the code before the preview opens with the new code, keeps its posts, and can then have links", async () => {
  const stateDir = mkdtempSync(join(tmpdir(), "portfolio-old-state-"));
  const migrations = (name: string): string =>
    readFileSync(join(ROOT, "src", "migrations", name), "utf8");
  const old = new DatabaseSync(join(stateDir, "portfolio.db"));
  // Migrations 001 to 005 are what main had; 003 only rewrites summaries.
  for (const name of [
    "001_init.sql",
    "002_summary.sql",
    "004_users.sql",
    "005_session_credential.sql",
  ])
    old.exec(migrations(name));
  old.exec("PRAGMA user_version = 5");
  const insert = old.prepare(
    `INSERT INTO posts (slug, title, body_md, body_html, summary, status, published_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1)`,
  );
  insert.run(
    "an-old-post",
    "An old post",
    "Old words.",
    "<p>Old words.</p>",
    "Old words.",
    "published",
    1_700_000_000,
  );
  insert.run(
    "an-old-draft",
    "An old draft",
    "Draft words.",
    "<p>Draft words.</p>",
    "Draft words.",
    "draft",
    null,
  );
  old.close();

  const upgraded = await start({ out, contentDirs: [samples], stateDir });
  try {
    const page = await upgraded.request("blog", "GET", "/an-old-post");
    assert.equal(page.status, 200);
    assert.match(page.text, /<p>Old words\.<\/p>/);
    assert.match((await upgraded.request("blog", "GET", "/")).text, /An old post/);
    assert.equal((await upgraded.request("blog", "GET", "/an-old-draft")).status, 404);

    // The posts have no link, and a link can be made for one.
    const session = await signIn(upgraded);
    const admin = await upgraded.request("blog", "GET", "/admin/2", { cookie: session });
    assert.equal(admin.status, 200);
    assert.match(admin.text, /An old draft/);
    const made = await upgraded.request("blog", "POST", "/api/posts/2/preview", {
      cookie: session,
      origin: BLOG,
    });
    assert.equal(made.status, 200, made.text);
    const token = (JSON.parse(made.text) as { url: string }).url.split("/").pop()!;
    const shown = await upgraded.request("blog", "GET", `/preview/${token}`);
    assert.equal(shown.status, 200);
    assert.match(shown.text, /Draft words\./);
  } finally {
    await upgraded.stop();
  }

  // Opened again, nothing is migrated twice and the link is still there.
  const reopened = new DatabaseSync(join(stateDir, "portfolio.db"));
  const version = (
    reopened.prepare("PRAGMA user_version").get() as { user_version: number }
  ).user_version;
  const posts = reopened
    .prepare("SELECT slug, preview_token FROM posts ORDER BY id")
    .all() as {
    slug: string;
    preview_token: string | null;
  }[];
  reopened.close();
  rmSync(stateDir, { recursive: true, force: true });
  assert.equal(version, 6);
  assert.deepEqual(
    posts.map((p) => [p.slug, p.preview_token === null]),
    [
      ["an-old-post", true],
      ["an-old-draft", false],
    ],
  );
});
