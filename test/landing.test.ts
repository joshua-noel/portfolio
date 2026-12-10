import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build, OWNER, start, type Server } from "./helpers/server.ts";
import { Browser, findBrowser, type Page } from "./helpers/browser.ts";
import { visibilityLibrary, writeLibrary } from "./helpers/fixtures.ts";

/**
 * The landing page: four panels (splash, work, writing, contact), and the blog's index, which lists posts the same way. The page is built from the site's own
 * catalogue and posts, so these tests give it a library and a set of posts and read what comes out, with a
 * real browser for what only a browser can say (what a pointer, a key or a click does).
 */
if (process.env.PORTFOLIO_SKIP_E2E) process.exit(0);

const library = mkdtempSync(join(tmpdir(), "portfolio-landing-library-"));
// One course per visibility; the public one has a second lecture, so the counts are not all 1.
const courses = visibilityLibrary();
courses[0]!.lectures.push({
  order: 2,
  slug: "l-public-2",
  title: "Lecture public two",
  visibility: "public",
  secret: "CANARYPUBLICQQ",
});
writeLibrary(library, courses);

let out: string;
let server: Server;
let hidden: Server;
let browser: Browser | undefined;
const cookies = new Map<Server, string>();

const BLOG = "https://blog.test";
let ip = 0;

before(async () => {
  out = build({ PORTFOLIO_LEARN_CONTENT_DIRS: library });
  server = await start({ out, contentDirs: [library] });
  hidden = await start({
    out,
    contentDirs: [library],
    env: { PORTFOLIO_LEARN_STEALTH: "1" },
  });
});

after(async () => {
  await browser?.close();
  await server?.stop();
  await hidden?.stop();
});

const NO_BROWSER = findBrowser()
  ? false
  : "no Chrome, Chromium or Edge found (set PORTFOLIO_TEST_BROWSER)";

const home = async (target: Server = server): Promise<string> =>
  (await target.request("site", "GET", "/")).text;

/** The owner's session on a server (each test server has its own database and its own sessions). */
async function cookieFor(on: Server): Promise<string> {
  let cookie = cookies.get(on);
  if (!cookie) {
    const login = await on.request("blog", "POST", "/api/login", {
      form: { username: OWNER.username, password: OWNER.password, next: "/admin" },
      origin: BLOG,
      headers: { "x-forwarded-for": `198.51.100.${(ip = (ip % 150) + 1)}` },
    });
    assert.equal(login.status, 303);
    cookie = login.cookies
      .find((c) => c.startsWith("portfolio_session="))!
      .split(";")[0]!;
    cookies.set(on, cookie);
  }
  return cookie;
}

const admin = async (
  on: Server,
  method: string,
  path: string,
  body?: string | Uint8Array,
  type = "application/json",
) =>
  on.request("blog", method, path, {
    cookie: await cookieFor(on),
    origin: BLOG,
    headers: {
      ...(body === undefined ? {} : { "content-type": type }),
      "x-forwarded-for": `198.51.100.${(ip = (ip % 150) + 1)}`,
    },
    ...(body === undefined ? {} : { body }),
  });

let seed = 0;
let posted = 0;
/** Publishes a post, with a cover picture or without; later calls give older dates, so the first is the newest. */
async function publish(
  title: string,
  { cover = true, excerpt = "", on = server } = {},
): Promise<string> {
  let image: string | null = null;
  if (cover) {
    const bytes = Buffer.from(`RIFF\x24\0\0\0WEBPVP8 landing-${++seed}`);
    const up = await admin(on, "POST", "/api/upload", bytes, "image/webp");
    assert.equal(up.status, 200);
    image = (JSON.parse(up.text) as { name: string }).name;
  }
  const made = await admin(on, "POST", "/api/posts");
  assert.equal(made.status, 303);
  const id = String(made.headers.location).split("/").pop();
  const day = String(28 - ++posted).padStart(2, "0");
  const saved = await admin(
    on,
    "PUT",
    `/api/posts/${id}`,
    JSON.stringify({
      title,
      slug: "",
      body_md: `Body of ${title}.`,
      excerpt,
      cover_image: image,
      status: "published",
      published_at: `2026-01-${day}T09:00`,
    }),
  );
  assert.equal(saved.status, 200, saved.text);
  return (JSON.parse(saved.text) as { slug: string }).slug;
}

/** The opening tags of the cards of the work row, in order. */
const cardTags = (work: string): string[] =>
  [...work.matchAll(/<(?:a|div) [^>]*class="(?:[^"]*\s)?card(?:\s[^"]*)?"[^>]*>/g)].map(
    (m) => m[0],
  );

/** The posts of the writing panel, as the page's own markup gives them. */
function writingOf(html: string): { rows: string[]; open: string[]; text: string } {
  const section = /<section id="writing"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
  const rows = [
    ...section.matchAll(/<a class="([^"]*\bpost\b[^"]*)" href="([^"]+)"/g),
  ].map((m) => m[2]!);
  const open = [
    ...section.matchAll(/<a class="([^"]*\bis-open\b[^"]*)" href="([^"]+)"/g),
  ].map((m) => m[2]!);
  return { rows, open, text: section };
}

// ------------------------------------------------------------------ Learn shown and hidden

test("Learn shown: the word, the drawing and the first card go to Learn, and its numbers and courses are the catalogue's", async () => {
  const html = await home();
  // The word and the drawing of the splash.
  assert.match(html, /<a data-k="learn" href="https:\/\/learn\.test\/">Learn\.<\/a>/);
  assert.match(html, /<a class="art" data-k="learn" href="https:\/\/learn\.test\/"/);
  // The card, first in the row, with the counts read at request time: 3 courses a visitor sees (the `local` one
  // is left out), 4 lectures, and a video on the two public ones.
  const work = /<section id="work"[\s\S]*?<\/section>/.exec(html)![0];
  assert.match(cardTags(work)[0]!, /^<a [^>]*href="https:\/\/learn\.test\/"/);
  assert.match(
    work,
    /University-style lectures on AI engineering and the systems under it\. 3 courses, 4 lectures, 2 with a narrated video\./,
  );
  assert.ok(
    work.indexOf("learn.test") < work.indexOf("Chaperone"),
    "Learn leads the row",
  );
  // No panel and no course list: the cards are links or plain cards, and the centred text is the only text.
  assert.doesNotMatch(work, /data-detail|data-close|detail-list|Course c-|>Close</);
  // Learn is the site's own subdomain: same tab. The outside cards open in a new tab, like the contact links; the
  // private ones are plain cards, not links, not in the tab order.
  const cards = cardTags(work);
  assert.equal(cards.length, 5);
  assert.doesNotMatch(cards[0]!, /target=/);
  for (const [i, href] of [
    [1, "https://github.com/joshua-noel/chaperone"],
    [4, "https://github.com/joshua-noel/skills"],
  ] as const) {
    assert.match(cards[i]!, /^<a /);
    assert.ok(cards[i]!.includes(`href="${href}"`), cards[i]);
    assert.match(cards[i]!, /target="_blank"/);
    assert.match(cards[i]!, /rel="noopener noreferrer"/);
  }
  for (const i of [2, 3]) {
    assert.match(cards[i]!, /^<div /, "a card with nothing public to open is not a link");
    assert.doesNotMatch(cards[i]!, /href=|tabindex|role=/);
  }
  assert.doesNotMatch(work, /This site/);
});

test("Learn hidden: the page does not link to it or describe it, and 'This site' stands where the Learn card was", async () => {
  for (const mode of ["1", "private"]) {
    const target =
      mode === "1"
        ? hidden
        : await start({
            out,
            contentDirs: [library],
            env: { PORTFOLIO_LEARN_STEALTH: mode },
          });
    try {
      const html = await home(target);
      assert.doesNotMatch(html, /learn\.test/i, `${mode}: names the Learn host`);
      assert.doesNotMatch(
        html,
        /University-style|lectures|narrated video|Open Learn/i,
        `${mode}: describes Learn`,
      );
      // Still words, not a link; the bookcase is a drawing and nothing more.
      assert.match(html, /<span data-k="learn">Learn\.<\/span>/);
      assert.match(html, /<g class="art" data-k="learn">/);
      assert.doesNotMatch(html, /<a [^>]*data-k="learn"/);
      const work = /<section id="work"[\s\S]*?<\/section>/.exec(html)![0];
      assert.ok(
        work.indexOf("This site") < work.indexOf("Chaperone"),
        `${mode}: This site is first`,
      );
      // "This site" is a link to its repository, opening in a new tab; the private cards are plain.
      const cards = cardTags(work);
      assert.match(
        cards[0]!,
        /^<a [^>]*href="https:\/\/github\.com\/joshua-noel\/portfolio"/,
      );
      assert.match(cards[0]!, /target="_blank"/);
      assert.match(cards[2]!, /^<div /);
      assert.match(cards[3]!, /^<div /);
      assert.doesNotMatch(work, /data-detail|>Close</);
      assert.equal((work.match(/class="card-item"/g) ?? []).length, 5);
    } finally {
      if (target !== hidden) await target.stop();
    }
  }
});

// ------------------------------------------------------------------ scripts off, and nothing external

test("with scripts off the page still has every link: the words, the cards, the contact items and the posts", async () => {
  await publish("First post", { excerpt: "A summary." });
  const html = await home();
  const hrefs = new Set([...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1]));
  for (const href of [
    "#writing", // Think
    "#work", // Do
    "https://learn.test/", // Learn
    "#contact",
    "https://github.com/joshua-noel/chaperone",
    "https://github.com/joshua-noel/skills",
    "mailto:noelejoshua@gmail.com",
    "https://wa.me/18687260860",
    "https://www.linkedin.com/in/noelejoshua/",
    "https://github.com/joshua-noel",
    "/resume.pdf",
    "https://blog.test/first-post",
    "https://blog.test/",
  ]) {
    assert.ok(hrefs.has(href), `a link to ${href}`);
  }
  // The private work is a plain card, not a link to nowhere.
  assert.match(html, /<div class="card"[^>]*>[\s\S]*?Stealth startup/);
  // Nothing in the page needs a script to be seen: no inline script, and no inline style.
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>[^<]/);
  assert.doesNotMatch(html, /\sstyle=/);
});

test("the page asks for nothing from any other site: every address in it, and in its stylesheets, is this site's own", async () => {
  await publish("Second post");
  const html = await home();
  const own = /^(?:\/(?!\/)|#|https:\/\/(?:site|blog|learn)\.test)/;
  const loads = [
    ...html.matchAll(
      /<(?:script|img|source|iframe|embed|video|audio)\b[^>]*\bsrc="([^"]+)"/g,
    ),
    ...html.matchAll(/<link\b[^>]*\bhref="([^"]+)"/g),
  ].map((m) => m[1]!);
  assert.ok(loads.length >= 3, "it loads its stylesheets and scripts");
  for (const url of loads) assert.match(url, own, `loads ${url}`);
  const sheets = loads.filter((url) => /\.css(?:\?|$)/.test(url));
  assert.ok(sheets.length >= 1);
  for (const sheet of sheets) {
    const css = (await server.request("site", "GET", sheet)).text;
    assert.doesNotMatch(
      css,
      /url\(\s*["']?(?:https?:)?\/\//,
      `${sheet} fetches from another site`,
    );
    assert.doesNotMatch(css, /@import/, `${sheet} imports`);
  }
  // The pictures of the page are drawn in it: no font, no image from elsewhere.
  assert.doesNotMatch(
    html,
    /fonts\.(?:googleapis|gstatic)|<img[^>]+src="https?:\/\/(?!blog\.test)/,
  );
});

// ------------------------------------------------------------------ the writing panel

test("writing: with no posts it says so; with one it is open; one without a cover opens without a picture", async () => {
  // A server of its own: the posts of the other tests are not here.
  const fresh = await start({ out, contentDirs: [library] });
  try {
    const none = await home(fresh);
    const empty = /<section id="writing"[\s\S]*?<\/section>/.exec(none)![0];
    assert.match(empty, /Nothing published yet\./);
    assert.doesNotMatch(empty, /class="post|All writing|All \d+ posts/);
  } finally {
    await fresh.stop();
  }

  // The posts of the main server so far: two, both with a cover; the newest is open.
  const html = await home();
  const { rows, open, text } = writingOf(html);
  assert.deepEqual(rows, [
    "https://blog.test/first-post",
    "https://blog.test/second-post",
  ]);
  assert.deepEqual(open, ["https://blog.test/first-post"]);
  assert.match(text, /<span class="post-open-summary">A summary\.<\/span>/);
  assert.match(text, /Read the post/);
  assert.match(text, /<img class="post-pic" src="\/uploads\/[0-9a-f]{16}\.webp"/);
  assert.match(text, /All writing/);

  // A post without a cover has no picture, and no summary line when it has no summary.
  await publish("Plain post", { cover: false });
  const withPlain = writingOf(await home());
  const plain =
    /<a class="[^"]*" href="https:\/\/blog\.test\/plain-post"[\s\S]*?<\/a>/.exec(
      withPlain.text,
    )![0];
  assert.doesNotMatch(plain, /<img/);
  assert.doesNotMatch(plain, /has-cover/);
  assert.match(plain, /Body of Plain post\./, "the summary the post has");
});

test("writing: at most six posts, and past six one link says how many there are", async () => {
  for (let i = 4; i <= 6; i++) await publish(`Post number ${i}`);
  let writing = writingOf(await home());
  assert.equal(writing.rows.length, 6, "six posts, six rows");
  assert.match(writing.text, /All writing/);
  assert.doesNotMatch(writing.text, /All \d+ posts/);

  await publish("Post number 7");
  await publish("Post number 8");
  writing = writingOf(await home());
  assert.equal(writing.rows.length, 6, "never more than six");
  assert.match(writing.text, /<a href="https:\/\/blog\.test\/">All 8 posts<\/a>/);
  assert.doesNotMatch(writing.text, /All writing/);
  assert.equal(writing.open.length, 1);
  assert.equal(writing.open[0], writing.rows[0], "the newest is open");
});

// ------------------------------------------------------------------ in a browser

async function pageAt(
  url: string,
  options: {
    width?: number;
    height?: number;
    reducedMotion?: boolean;
    javaScript?: boolean;
    theme?: "dark" | "light";
  } = {},
): Promise<Page> {
  if (!browser) {
    const executable = findBrowser();
    assert.ok(executable, "no browser");
    browser = await Browser.launch(executable, { host: "*", port: server.port });
  }
  const { theme, ...rest } = options;
  const page = await browser.newPage({
    width: 1440,
    height: 900,
    ...rest,
    headers: { "x-forwarded-proto": "https" },
  });
  if (theme) {
    await page.goto(new URL("/robots.txt", url).href);
    await page.evaluate(`localStorage.setItem("learn-theme", "${theme}")`);
  }
  await page.goto(url);
  await page.settle();
  return page;
}

const HOME = "http://site.test/";

test(
  "splash: a word or a drawing keeps its pair bright and steps the other two back; the keyboard does the same",
  { skip: NO_BROWSER },
  async () => {
    const page = await pageAt(HOME);
    try {
      const opacity = (k: string) =>
        page.evaluate<number>(
          `Number(getComputedStyle(document.querySelector('.art[data-k="${k}"]')).opacity)`,
        );
      assert.deepEqual(
        [await opacity("think"), await opacity("do"), await opacity("learn")],
        [1, 1, 1],
      );
      // A word.
      await page.hover('.tdl [data-k="do"]');
      await page.waitFor(
        `document.querySelector(".hero").dataset.on === "do"`,
        "the pair of Do",
      );
      await page.settle();
      assert.deepEqual(
        [await opacity("think"), await opacity("do"), await opacity("learn")],
        [0.3, 1, 0.3],
      );
      // A drawing.
      await page.hover('.art[data-k="learn"]');
      await page.waitFor(
        `document.querySelector(".hero").dataset.on === "learn"`,
        "the pair of Learn",
      );
      await page.settle();
      assert.deepEqual(
        [await opacity("think"), await opacity("do"), await opacity("learn")],
        [0.3, 0.3, 1],
      );
      await page.moveAway();
      await page.waitFor(`!document.querySelector(".hero").dataset.on`, "nothing paired");
      // The keyboard: Tab to the word Think.
      for (
        let i = 0;
        i < 12 &&
        (await page.evaluate<string>(`document.activeElement?.dataset?.k ?? ""`)) !==
          "think";
        i++
      )
        await page.press("Tab");
      assert.equal(
        await page.evaluate<string>(`document.activeElement.dataset.k`),
        "think",
      );
      await page.waitFor(
        `document.querySelector(".hero").dataset.on === "think"`,
        "the pair of Think",
      );
      // The drawings are out of the tab order and hidden from assistive technology; the words are the links.
      assert.equal(
        await page.evaluate<number>(
          `document.querySelectorAll('.loop a[tabindex="-1"]').length`,
        ),
        3,
      );
      assert.equal(
        await page.evaluate<string>(
          `document.querySelector(".loop").getAttribute("aria-hidden")`,
        ),
        "true",
      );
      assert.deepEqual(page.errors, []);
    } finally {
      await page.close();
    }
  },
);

test(
  "work: pointer, keys and buttons select; a card with a link is a link and one without does nothing; there is no panel",
  { skip: NO_BROWSER },
  async () => {
    const page = await pageAt(HOME);
    try {
      const selected = () =>
        page.evaluate<number>(
          `[...document.querySelectorAll(".card")].findIndex((c) => c.getAttribute("aria-current") === "true")`,
        );
      const shown = () =>
        page.evaluate<string>(
          `[...document.querySelectorAll("[data-about]")].find((e) => !e.hidden)?.querySelector("h3").textContent ?? ""`,
        );
      await page.evaluate(
        `document.getElementById("work").scrollIntoView({ behavior: "instant" })`,
      );
      await page.settle();
      assert.equal(await selected(), 0);
      assert.equal(await shown(), "Learn");

      // A pointer on a card: it is up, the ones either side are before and after, and the text under the row is its own.
      await page.hover(".card-item:nth-child(3)");
      await page.waitFor(
        `document.querySelectorAll(".card-item")[2].classList.contains("is-up")`,
        "the third card up",
      );
      assert.deepEqual(
        await page.evaluate<boolean[]>(
          `[...document.querySelectorAll(".card-item")].map((c) => c.classList.contains("is-before"))`,
        ),
        [true, true, false, false, false],
      );
      assert.deepEqual(
        await page.evaluate<boolean[]>(
          `[...document.querySelectorAll(".card-item")].map((c) => c.classList.contains("is-after"))`,
        ),
        [false, false, false, true, true],
      );
      assert.equal(await shown(), "Stealth startup");
      // The up card faces the viewer; the rest are turned the same way.
      const turned = await page.evaluate<string[]>(
        `[...document.querySelectorAll(".card-item")].map((c) => getComputedStyle(c).transform)`,
      );
      assert.ok(turned.every((t) => t !== "none"));
      await page.settle();

      // The round buttons and the arrow keys.
      await page.click('[data-step="1"]');
      assert.equal(await selected(), 3);
      await page.click('[data-step="-1"]');
      await page.click('[data-step="-1"]');
      assert.equal(await selected(), 1);
      await page.press("ArrowRight");
      assert.equal(await selected(), 2);
      await page.press("ArrowLeft");
      await page.press("ArrowLeft");
      await page.press("ArrowLeft");
      assert.equal(await selected(), 4, "the row goes round");
      assert.equal(
        await page.evaluate<number>(`document.querySelectorAll(".dashes i.on").length`),
        1,
      );
      assert.equal(
        await page.evaluate<number>(
          `[...document.querySelectorAll(".dashes i")].findIndex((d) => d.classList.contains("on"))`,
        ),
        4,
      );

      // No panel and no Close button anywhere.
      assert.equal(
        await page.evaluate<number>(
          `document.querySelectorAll("#work [data-detail], #work [data-close], #work .detail, #work [aria-expanded], #work [aria-controls]").length`,
        ),
        0,
      );
      // A click on a card with a link is a click on that link (nothing of ours stops it: the test records it, then
      // cancels it so that github.com is not loaded); one on a card without does nothing at all.
      await page.evaluate(
        `window.__clicks = []; document.addEventListener("click", (e) => { window.__clicks.push([e.defaultPrevented, e.target.closest(".card")?.getAttribute("href") ?? null]); e.preventDefault(); })`,
      );
      const href = await page.evaluate<string>("location.href");
      await page.click(".card-item:nth-child(5) .card");
      await page.click(".card-item:nth-child(3) .card");
      await page.click(".card-item:nth-child(4) .card");
      await page.click(".card-item:nth-child(1) .card");
      assert.deepEqual(await page.evaluate<unknown[]>("window.__clicks"), [
        [false, "https://github.com/joshua-noel/skills"],
        [false, null],
        [false, null],
        [false, "https://learn.test/"],
      ]);
      assert.equal(
        await page.evaluate<string>("location.href"),
        href,
        "still on the page",
      );
      assert.equal(
        await page.evaluate<string>(
          `document.querySelector(".card-item:nth-child(3) .card").matches("a, [tabindex], [role]") + "," + getComputedStyle(document.querySelector(".card-item:nth-child(3) .card")).cursor + "," + getComputedStyle(document.querySelector(".card-item:nth-child(2) .card")).cursor`,
        ),
        "false,auto,pointer",
        "a card without a link is not a link and does not show a pointer",
      );
      // Tabbing through the row visits the three links only.
      assert.equal(
        await page.evaluate<number>(
          `[...document.querySelectorAll(".card")].filter((c) => c.tabIndex >= 0).length`,
        ),
        3,
      );
      assert.deepEqual(page.errors, []);
    } finally {
      await page.close();
    }
  },
);

test(
  "writing: a click on a closed row opens it and closes the open one; a click on the open block goes to the post",
  { skip: NO_BROWSER },
  async () => {
    const page = await pageAt(HOME);
    try {
      const open = () =>
        page.evaluate<number[]>(
          `[...document.querySelectorAll("#writing .post")].flatMap((p, i) => (p.classList.contains("is-open") ? [i] : []))`,
        );
      assert.deepEqual(await open(), [0]);
      // A closed row is a button; the open block is a link.
      assert.equal(
        await page.evaluate<string>(
          `document.querySelectorAll("#writing .post")[1].getAttribute("role")`,
        ),
        "button",
      );
      // No state is half said: a row never closes in place, so nothing is aria-expanded, before or after a click.
      assert.equal(
        await page.evaluate<number>(
          `document.querySelectorAll("#writing [aria-expanded]").length`,
        ),
        0,
      );
      assert.equal(
        await page.evaluate<boolean>(
          `document.querySelectorAll("#writing .post")[0].hasAttribute("role")`,
        ),
        false,
      );
      await page.click("#writing .post:nth-of-type(3) .post-row");
      await page.waitFor(
        `document.querySelectorAll("#writing .post")[2].classList.contains("is-open")`,
        "the third row open",
      );
      assert.deepEqual(await open(), [2], "one open at a time");
      assert.equal(
        await page.evaluate<string>(`location.href`),
        HOME,
        "it opened in place",
      );
      assert.equal(
        await page.evaluate<number>(
          `document.querySelectorAll("#writing [aria-expanded]").length`,
        ),
        0,
      );
      assert.deepEqual(
        await page.evaluate<(string | null)[]>(
          `[...document.querySelectorAll("#writing .post")].map((p) => p.getAttribute("role"))`,
        ),
        ["button", "button", null, "button", "button", "button"],
        "closed rows are buttons, the open one is a link",
      );
      // Space: on the open row it is left to the browser (it scrolls the page, it does not follow the link); on a closed
      // row it presses the button, which opens it.
      await page.evaluate(
        `window.__space = []; document.addEventListener("keydown", (e) => { if (e.key === " ") window.__space.push([!!e.target.closest(".post")?.classList.contains("is-open"), false]); }, true); document.addEventListener("keydown", (e) => { if (e.key === " ") window.__space.at(-1)[1] = e.defaultPrevented; })`,
      );
      await page.evaluate(`document.querySelector("#writing .post.is-open").focus()`);
      await page.press(" ");
      await page.evaluate(`document.querySelectorAll("#writing .post")[1].focus()`);
      await page.press(" ");
      assert.deepEqual(await page.evaluate<unknown[]>(`window.__space`), [
        [true, false],
        [false, true],
      ]);
      assert.equal(await page.evaluate<string>(`location.href`), HOME);
      assert.deepEqual(await open(), [1], "Space opened the closed row");
      await page.click("#writing .post:nth-of-type(3) .post-row");
      await page.waitFor(
        `document.querySelectorAll("#writing .post")[2].classList.contains("is-open")`,
        "the third row open again",
      );
      // Only the open block's picture and text are seen.
      await page.settle();
      assert.equal(
        await page.evaluate<boolean>(
          `getComputedStyle(document.querySelectorAll("#writing .post")[0].querySelector(".post-open")).visibility === "hidden"`,
        ),
        true,
      );
      // A click anywhere on the open block goes to the post: nothing of ours stops it. (The probe records what reached the
      // document and then stops the navigation, which here would leave for an https address no test server answers.)
      await page.evaluate(
        `document.addEventListener("click", (e) => { window.__click = { href: e.target.closest("a")?.href, prevented: e.defaultPrevented }; e.preventDefault(); })`,
      );
      await page.click("#writing .post.is-open .post-open-text");
      await page.waitFor("window.__click", "the click");
      const slug = await page.evaluate<string>(
        `document.querySelectorAll("#writing .post")[2].getAttribute("href")`,
      );
      assert.deepEqual(await page.evaluate("window.__click"), {
        href: slug,
        prevented: false,
      });
      // On a blank part of the block as well (the corner beside the picture).
      await page.evaluate("window.__click = null");
      const box = await page.evaluate<{ x: number; y: number }>(
        `(() => { const r = document.querySelector("#writing .post.is-open").getBoundingClientRect(); return { x: r.left + 4, y: r.top + 4 }; })()`,
      );
      await page.clickAt(box.x, box.y);
      await page.waitFor("window.__click", "the second click");
      assert.deepEqual(await page.evaluate("window.__click"), {
        href: slug,
        prevented: false,
      });
      assert.deepEqual(page.errors, []);
    } finally {
      await page.close();
    }
  },
);

test(
  "contact: the others' text and drawings step back and a brand logo is never dimmed",
  { skip: NO_BROWSER },
  async () => {
    for (const theme of ["dark", "light"] as const) {
      const page = await pageAt(HOME, { theme });
      try {
        const colours = await page.evaluate<{
          fg: string;
          text3: string;
          logo: string;
        }>(`(() => {
        const probe = (v) => { const e = document.createElement("i"); e.style.color = "var(" + v + ")"; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; };
        return { fg: probe("--fg"), text3: probe("--text-3"), logo: probe("--logo") };
      })()`);
        assert.equal(
          colours.logo,
          theme === "dark" ? "rgb(255, 255, 255)" : "rgb(0, 0, 0)",
          "plain white on dark, plain black on light",
        );
        await page.hover(".brick:nth-child(2)");
        await page.settle();
        const state = await page.evaluate<
          { colour: string; fill: string | null }[]
        >(`[...document.querySelectorAll(".brick")].map((b) => ({
        colour: getComputedStyle(b).color,
        fill: b.querySelector(".logo") ? getComputedStyle(b.querySelector(".logo")).fill : null,
      }))`);
        assert.equal(
          state[1]!.colour,
          colours.fg,
          `${theme}: the one under the pointer stays`,
        );
        for (const i of [0, 2, 3, 4])
          assert.equal(state[i]!.colour, colours.text3, `${theme}: item ${i} steps back`);
        for (const i of [1, 2, 3])
          assert.equal(state[i]!.fill, colours.logo, `${theme}: logo ${i} is as it was`);
        // The five go where they say.
        assert.deepEqual(
          await page.evaluate<string[]>(
            `[...document.querySelectorAll(".brick")].map((b) => b.getAttribute("href"))`,
          ),
          [
            "mailto:noelejoshua@gmail.com",
            "https://wa.me/18687260860",
            "https://www.linkedin.com/in/noelejoshua/",
            "https://github.com/joshua-noel",
            "/resume.pdf",
          ],
        );
      } finally {
        await page.close();
      }
    }
  },
);

test(
  "four panels: the page snaps, each panel fits and nothing is cut off, at 1920 x 1080 and 1366 x 768, and no request leaves the site",
  { skip: NO_BROWSER },
  async () => {
    for (const [width, height] of [
      [1920, 1080],
      [1366, 768],
    ] as const) {
      const page = await pageAt(HOME, { width, height });
      try {
        const info = await page.evaluate<{
          snap: boolean;
          panels: { id: string; top: number; height: number }[];
          bar: number;
        }>(`(() => ({
        snap: document.documentElement.classList.contains("snap"),
        bar: document.querySelector(".topbar").offsetHeight,
        panels: [...document.querySelectorAll("main.site > section")].map((s) => ({ id: s.id, top: s.offsetTop, height: s.offsetHeight })),
      }))()`);
        assert.equal(info.snap, true, `${width}x${height}: the page snaps`);
        assert.deepEqual(
          info.panels.map((p) => p.id),
          ["top", "work", "writing", "contact"],
        );
        for (const p of info.panels)
          assert.ok(
            p.height <= height - info.bar + 2,
            `${width}x${height}: ${p.id} fits (${p.height})`,
          );
        // Every panel's content lies inside the window below the bar (nothing cut off).
        for (const [i, p] of info.panels.entries()) {
          await page.evaluate(
            `document.documentElement.style.scrollBehavior = "auto"; scrollTo(0, ${p.top - info.bar})`,
          );
          await page.settle();
          const out = await page.evaluate<string[]>(`(() => {
          const s = document.querySelectorAll("main.site > section")[${i}];
          const bad = [];
          for (const e of s.querySelectorAll("h1, h2, h3, p, a, button, img, svg.loop, time")) {
            if (e.closest("[hidden]") || getComputedStyle(e).visibility === "hidden" || e.closest(".card-item") || e.closest(".post-open") && !e.closest(".is-open")) continue;
            const r = e.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            if (r.top < ${info.bar} - 1 || r.bottom > innerHeight + 1 || r.left < -1 || r.right > innerWidth + 1) bad.push(e.tagName + "." + e.className + " " + Math.round(r.top) + ".." + Math.round(r.bottom));
          }
          return bad;
        })()`);
          assert.deepEqual(out, [], `${width}x${height}: ${p.id} is cut off`);
        }
        await page.evaluate(`scrollTo(0, 0)`);
        await page.settle();
        // The resource requests of the page are all to the site's own three hosts.
        const hosts = await page.evaluate<string[]>(
          `[...new Set(performance.getEntriesByType("resource").map((e) => new URL(e.name).host))]`,
        );
        for (const host of hosts)
          assert.match(host, /^(?:site|blog|learn)\.test$/, `a request to ${host}`);
        assert.deepEqual(page.errors, []);
      } finally {
        await page.close();
      }
    }
  },
);

test(
  "less motion: the cards face front in a plain row and the dots do not move",
  { skip: NO_BROWSER },
  async () => {
    const page = await pageAt(HOME, { reducedMotion: true });
    try {
      await page.hover(".card-item:nth-child(2)");
      const transforms = await page.evaluate<string[]>(
        `[...document.querySelectorAll(".card-item")].map((c) => getComputedStyle(c).transform)`,
      );
      assert.deepEqual(transforms, ["none", "none", "none", "none", "none"]);
      assert.equal(
        await page.evaluate<string>(
          `getComputedStyle(document.querySelector(".dot-near")).display`,
        ),
        "none",
      );
      assert.equal(
        await page.evaluate<boolean>(
          `document.documentElement.classList.contains("snap")`,
        ),
        false,
        "the page scrolls normally",
      );
    } finally {
      await page.close();
    }
  },
);

test(
  "the dots near the pointer are drawn on a small square that follows the pointer along the grid, and nothing is drawn while it rests",
  { skip: NO_BROWSER },
  async () => {
    // A canvas as big as the window, redrawn at every pointer move, makes a browser without graphics
    // acceleration redraw the whole window each time; the square is only as big as the dots' reach.
    for (const [path, host] of [
      ["/", "site.test"],
      ["/", "blog.test"],
    ] as const) {
      const page = await pageAt(`http://${host}${path}`);
      try {
        const square = `(() => { const r = document.querySelector(".dot-near").getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height, away: getComputedStyle(document.querySelector(".dot-near")).visibility === "hidden" }; })()`;
        const start = await page.evaluate<{ width: number; height: number; away: boolean }>(square);
        assert.ok(start.width <= 480 && start.height <= 480, `${host}: the square is ${start.width} x ${start.height}`);
        assert.equal(start.away, true, `${host}: nothing is shown before the pointer comes`);

        await page.moveTo(700, 400);
        await page.waitFor(
          `getComputedStyle(document.querySelector(".dot-near")).visibility !== "hidden"`,
          `${host}: the dots appear`,
        );
        const near = await page.evaluate<{ left: number; top: number; width: number; height: number }>(square);
        assert.equal(near.left % 40, 0, "the square starts on a cell of the grid");
        assert.equal(near.top % 40, 0);
        assert.ok(near.left <= 700 - 230 + 40 && near.left + near.width >= 700 + 230 - 40, "every dot within reach is inside the square, across");
        assert.ok(near.top <= 400 - 230 + 40 && near.top + near.height >= 400 + 230 - 40, "every dot within reach is inside the square, down");
        assert.ok(
          await page.evaluate<boolean>(
            `(() => { const c = document.querySelector(".dot-near"); const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4) if (d[i]) return true; return false; })()`,
          ),
          "dots are drawn",
        );

        // The pointer rests: nothing more is drawn (no loop runs).
        await page.evaluate(
          `(() => { window.__draws = 0; const clear = CanvasRenderingContext2D.prototype.clearRect; CanvasRenderingContext2D.prototype.clearRect = function (...a) { window.__draws++; return clear.apply(this, a); }; })()`,
        );
        await page.moveTo(704, 402);
        await page.waitFor("window.__draws > 0", `${host}: the move is drawn`);
        assert.equal(
          await page.evaluate<boolean>(
            `new Promise((r) => { const n = window.__draws; setTimeout(() => r(window.__draws === n), 400); })`,
          ),
          true,
          `${host}: drawing stops when the pointer rests`,
        );
        assert.deepEqual(page.errors, []);
      } finally {
        await page.close();
      }
    }
  },
);

test(
  "with scripts off the first post is open, the cards show their stack and every card with a link is one",
  { skip: NO_BROWSER },
  async () => {
    const page = await pageAt(HOME, { javaScript: false });
    try {
      assert.equal(
        await page.evaluate<string>(
          `getComputedStyle(document.querySelector("#writing .post.is-open .post-open")).visibility`,
        ),
        "visible",
      );
      assert.equal(
        await page.evaluate<string>(
          `getComputedStyle(document.querySelector(".card-stack")).display`,
        ),
        "block",
      );
      assert.equal(
        await page.evaluate<string>(
          `getComputedStyle(document.querySelector(".controls")).display`,
        ),
        "none",
      );
      assert.equal(
        await page.evaluate<number>(`document.querySelectorAll("a.card").length`),
        3,
        "Learn, Chaperone and skills have a public address",
      );
      assert.equal(
        await page.evaluate<number>(`document.querySelectorAll("div.card").length`),
        2,
        "the two private ones are plain cards",
      );
    } finally {
      await page.close();
    }
  },
);

// ------------------------------------------------------------------ the blog's index: the same list

const blogIndex = async (on: Server = server): Promise<string> =>
  (await on.request("blog", "GET", "/")).text;

/** The rows of the list on a page: [class, href] of each. */
const rowsOf = (html: string): [string, string][] =>
  [...html.matchAll(/<a class="([^"]*\bpost\b[^"]*)" href="([^"]+)"/g)].map((m) => [
    m[1]!,
    m[2]!,
  ]);

test("blog index: with no posts it says so; a draft and a draft with a preview link are never listed", async () => {
  const fresh = await start({ out, contentDirs: [library] });
  try {
    let html = await blogIndex(fresh);
    assert.match(html, /<h1>Writing<\/h1>/);
    assert.match(html, /<p class="post-empty">Nothing published yet\.<\/p>/);
    assert.doesNotMatch(html, /class="posts"/);

    // A draft, and a draft that has a secret preview link.
    const draft = await admin(fresh, "POST", "/api/posts");
    const id = String(draft.headers.location).split("/").pop();
    const save = await admin(
      fresh,
      "PUT",
      `/api/posts/${id}`,
      JSON.stringify({
        title: "A secret draft",
        slug: "",
        body_md: "x",
        excerpt: "",
        cover_image: null,
        status: "draft",
        published_at: "",
      }),
    );
    assert.equal(save.status, 200);
    assert.equal((await admin(fresh, "POST", `/api/posts/${id}/preview`)).status, 200);
    html = await blogIndex(fresh);
    assert.doesNotMatch(html, /secret draft/i);
    assert.match(html, /Nothing published yet\./);
  } finally {
    await fresh.stop();
  }
});

test("blog index: one post is open with its picture; a post without a cover opens without one; every row is a link to its post", async () => {
  const fresh = await start({ out, contentDirs: [library] });
  try {
    await publish("Only post", { on: fresh, excerpt: "Only summary." });
    let html = await blogIndex(fresh);
    assert.deepEqual(
      rowsOf(html).map(([, href]) => href),
      ["/only-post"],
    );
    assert.match(rowsOf(html)[0]![0], /\bis-open\b/);
    assert.match(html, /<span class="post-open-summary">Only summary\.<\/span>/);
    assert.match(html, /<img class="post-pic" src="\/uploads\/[0-9a-f]{16}\.webp"/);
    assert.match(html, /Read the post/);
    assert.doesNotMatch(
      html,
      /All writing|All \d+ posts/,
      "the index has no link to itself",
    );
    // Its own heading, feed link and canonical address are kept.
    assert.match(html, /<h1>Writing<\/h1>/);
    assert.match(html, /<link rel="canonical" href="https:\/\/blog\.test"/);
    assert.match(
      html,
      /<link rel="alternate" type="application\/rss\+xml"[^>]*href="https:\/\/blog\.test\/rss\.xml"/,
    );
    assert.match(html, /class="dot-grid"/);

    await publish("Plain one", { on: fresh, cover: false });
    html = await blogIndex(fresh);
    const rows = rowsOf(html);
    assert.deepEqual(
      rows.map(([, href]) => href),
      ["/only-post", "/plain-one"],
    );
    assert.doesNotMatch(rows[1]![0], /has-cover/);
    const plain = /<a class="[^"]*" href="\/plain-one"[\s\S]*?<\/a>/.exec(html)![0];
    assert.doesNotMatch(plain, /<img/);
  } finally {
    await fresh.stop();
  }
});

test("blog index: it lists every published post, not six, and the newest is the open one", async () => {
  const rows = rowsOf(await blogIndex());
  assert.equal(rows.length, 8, "all eight posts of this server");
  assert.equal(rows.filter(([c]) => /\bis-open\b/.test(c)).length, 1);
  assert.match(rows[0]![0], /\bis-open\b/);
});

test(
  "blog index: a click opens another row in place, a click on the open block follows its link, and the page scrolls normally",
  { skip: NO_BROWSER },
  async () => {
    const BLOG_HOME = "http://blog.test/";
    for (const theme of ["dark", "light"] as const) {
      const page = await pageAt(BLOG_HOME, { theme });
      try {
        const open = () =>
          page.evaluate<number[]>(
            `[...document.querySelectorAll(".posts .post")].flatMap((p, i) => (p.classList.contains("is-open") ? [i] : []))`,
          );
        assert.deepEqual(await open(), [0]);
        assert.equal(
          await page.evaluate<boolean>(
            `document.documentElement.classList.contains("snap")`,
          ),
          false,
        );
        await page.click(".posts .post:nth-of-type(4) .post-row");
        await page.waitFor(
          `document.querySelectorAll(".posts .post")[3].classList.contains("is-open")`,
          "the fourth row open",
        );
        assert.deepEqual(await open(), [3]);
        assert.equal(await page.evaluate<string>(`location.href`), BLOG_HOME, "in place");
        await page.evaluate(
          `document.addEventListener("click", (e) => { window.__click = { href: e.target.closest("a")?.getAttribute("href"), prevented: e.defaultPrevented }; e.preventDefault(); })`,
        );
        await page.click(".posts .post.is-open .post-open-text");
        await page.waitFor("window.__click", "the click");
        const href = await page.evaluate<string>(
          `document.querySelectorAll(".posts .post")[3].getAttribute("href")`,
        );
        assert.deepEqual(await page.evaluate("window.__click"), {
          href,
          prevented: false,
        });
        assert.match(href, /^\/[a-z0-9-]+$/);
        // The dot grid is behind the page, and its effect is on.
        assert.equal(
          await page.evaluate<boolean>(
            `getComputedStyle(document.querySelector(".dot-near")).display !== "none"`,
          ),
          true,
        );
        assert.deepEqual(page.errors, []);
      } finally {
        await page.close();
      }
    }
  },
);

test(
  "blog index: at 360 px nothing scrolls sideways; with less motion the dots are off; with scripts off the first row is open and every row is a link",
  { skip: NO_BROWSER },
  async () => {
    const BLOG_HOME = "http://blog.test/";
    let page = await pageAt(BLOG_HOME, { width: 360, height: 780 });
    try {
      assert.ok(
        (await page.evaluate<number>(
          `document.documentElement.scrollWidth - document.documentElement.clientWidth`,
        )) <= 0,
      );
    } finally {
      await page.close();
    }
    page = await pageAt(BLOG_HOME, { reducedMotion: true });
    try {
      assert.equal(
        await page.evaluate<string>(
          `getComputedStyle(document.querySelector(".dot-near")).display`,
        ),
        "none",
      );
    } finally {
      await page.close();
    }
    page = await pageAt(BLOG_HOME, { javaScript: false });
    try {
      assert.equal(
        await page.evaluate<number>(`document.querySelectorAll("a.post").length`),
        8,
      );
      assert.equal(
        await page.evaluate<string>(
          `getComputedStyle(document.querySelector(".posts .post.is-open .post-open")).visibility`,
        ),
        "visible",
      );
      assert.equal(
        await page.evaluate<boolean>(
          `[...document.querySelectorAll("a.post")].every((a) => a.getAttribute("href").startsWith("/"))`,
        ),
        true,
      );
    } finally {
      await page.close();
    }
  },
);

// ------------------------------------------------------------------ light-theme pictures (two files per picture)

/** A small valid PNG of one colour: a picture a browser really lays out (a fake one is 0 x 0). */
function png(r: number, g: number, b: number, width = 64, height = 36): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, "ascii");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, "ascii"), data])), 0);
    return Buffer.concat([head, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([
    Buffer.from([0]),
    Buffer.from(Array.from({ length: width }, () => [r, g, b]).flat()),
  ]);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

let colour = 0;
async function upload(on: Server, light: boolean, width = 64): Promise<string> {
  colour += 7;
  const bytes = png(
    light ? 250 - colour : colour,
    light ? 250 - colour : 40,
    200,
    width,
    36,
  );
  const up = await admin(on, "POST", "/api/upload", bytes, "image/png");
  assert.equal(up.status, 200, up.text);
  return (JSON.parse(up.text) as { name: string }).name;
}

interface Paired {
  slug: string;
  id: string;
  coverDark: string;
  coverLight: string;
  body: [string, string][];
}

/** Publishes a post whose cover and `bodyPictures` pictures in the text each have a light version. */
async function publishPaired(
  on: Server,
  title: string,
  {
    bodyPictures = 2,
    status = "published" as "published" | "draft",
    newest = false,
  } = {},
): Promise<Paired> {
  const coverDark = await upload(on, false, 160);
  const coverLight = await upload(on, true, 160);
  const body: [string, string][] = [];
  for (let i = 0; i < bodyPictures; i++) {
    const width = 120 + 40 * i;
    body.push([await upload(on, false, width), await upload(on, true, width)]);
  }
  const made = await admin(on, "POST", "/api/posts");
  const id = String(made.headers.location).split("/").pop()!;
  const md =
    `First paragraph.\n\n` +
    body
      .map(([d, l], i) => `![Picture ${i + 1}](/uploads/${d}#light=/uploads/${l})`)
      .join("\n\n") +
    `\n\nLast paragraph.`;
  const day = String(28 - ++posted).padStart(2, "0");
  const saved = await admin(
    on,
    "PUT",
    `/api/posts/${id}`,
    JSON.stringify({
      title,
      slug: "",
      body_md: md,
      excerpt: "",
      cover_image: coverDark,
      cover_light: coverLight,
      status,
      published_at:
        status === "published"
          ? newest
            ? "2026-02-01T09:00"
            : `2026-01-${day}T09:00`
          : "",
    }),
  );
  assert.equal(saved.status, 200, saved.text);
  return {
    slug: (JSON.parse(saved.text) as { slug: string }).slug,
    id,
    coverDark,
    coverLight,
    body,
  };
}

test("light pictures: every page shows both versions when a picture has them and one when not; the social tags and the feed keep the dark one", async () => {
  const fresh = await start({ out, contentDirs: [library] });
  try {
    await publish("Plain post", { on: fresh });
    const paired = await publishPaired(fresh, "Paired post");
    const page = (await fresh.request("blog", "GET", `/${paired.slug}`)).text;
    const imgs = (cls: string): string[] =>
      [...page.matchAll(new RegExp(`<img [^>]*class="${cls}"[^>]*>`, "g"))].map(
        (m) => m[0],
      );
    // The cover: two pictures, one per theme, both lazy, no text of their own.
    assert.match(
      page,
      new RegExp(
        `<img class="post-cover pic-dark" src="/uploads/${paired.coverDark}" alt="" loading="lazy" decoding="async"><img class="post-cover pic-light" src="/uploads/${paired.coverLight}" alt="" loading="lazy" decoding="async">`,
      ),
    );
    // The pictures in the text: the same.
    assert.equal(imgs("pic-dark").length, 2);
    assert.equal(imgs("pic-light").length, 2);
    for (const [d, l] of paired.body) {
      assert.match(
        page,
        new RegExp(
          `<img src="/uploads/${d}" alt="Picture \\d" class="pic-dark" loading="lazy"><img src="/uploads/${l}" alt="Picture \\d" class="pic-light" loading="lazy">`,
        ),
      );
    }
    // Social preview tags and the feed use the main (dark) picture.
    assert.match(
      page,
      new RegExp(
        `<meta property="og:image" content="https://blog.test/uploads/${paired.coverDark}"`,
      ),
    );
    assert.doesNotMatch(
      page.replace(/<main[\s\S]*<\/main>/, ""),
      new RegExp(paired.coverLight),
    );
    assert.doesNotMatch(
      (await fresh.request("blog", "GET", "/rss.xml")).text,
      new RegExp(`${paired.coverLight}|${paired.coverDark}`),
    );

    // The blog's index and the landing page: two pictures for the paired post, one for a post without.
    for (const [host, path] of [
      ["blog", "/"],
      ["site", "/"],
    ] as const) {
      const html = (await fresh.request(host, "GET", path)).text;
      const pairedRow =
        /<a class="post[^"]*" href="[^"]*\/paired-post"[\s\S]*?<\/a>/.exec(html)![0];
      assert.equal((pairedRow.match(/<img /g) ?? []).length, 2, `${host}: two pictures`);
      assert.match(
        pairedRow,
        new RegExp(
          `class="post-pic pic-dark" src="/uploads/${paired.coverDark}"[^>]*>\\s*<img[^>]*class="post-pic pic-light" src="/uploads/${paired.coverLight}"`,
        ),
      );
      const plainRow = /<a class="post[^"]*" href="[^"]*\/plain-post"[\s\S]*?<\/a>/.exec(
        html,
      )![0];
      assert.equal((plainRow.match(/<img /g) ?? []).length, 1, `${host}: one picture`);
      assert.match(
        plainRow,
        /<img class="post-pic" src="\/uploads\/[0-9a-f]{16}\.webp" alt="" loading="lazy" decoding="async">/,
      );
    }

    // The draft's preview page draws both too, and a post without light versions is drawn as it always was.
    const draft = await publishPaired(fresh, "Draft with light", {
      status: "draft",
      bodyPictures: 1,
    });
    const link = await admin(fresh, "POST", `/api/posts/${draft.id}/preview`);
    assert.equal(link.status, 200);
    const url = new URL((JSON.parse(link.text) as { url: string }).url);
    const preview = (await fresh.request("blog", "GET", url.pathname)).text;
    assert.match(
      preview,
      /class="post-cover pic-dark"[^>]*><img class="post-cover pic-light"/,
    );
    assert.match(preview, /class="pic-dark"[^>]*><img[^>]*class="pic-light"/);
    const plain = (await fresh.request("blog", "GET", "/plain-post")).text;
    assert.match(
      plain,
      /<img class="post-cover" src="\/uploads\/[0-9a-f]{16}\.webp" alt="">/,
    );
    assert.doesNotMatch(plain, /pic-dark|pic-light/);
  } finally {
    await fresh.stop();
  }
});

test("light pictures: only the signed-in owner can set a light cover, and only an upload of ours is kept", async () => {
  const fresh = await start({ out, contentDirs: [library] });
  try {
    const dark = await upload(fresh, false);
    const light = await upload(fresh, true);
    const made = await admin(fresh, "POST", "/api/posts");
    const id = String(made.headers.location).split("/").pop()!;
    const body = (cover_light: unknown, cover_image: string | null = dark) =>
      JSON.stringify({
        title: "T",
        slug: "",
        body_md: "x",
        excerpt: "",
        cover_image,
        cover_light,
        status: "published",
        published_at: "2026-01-02T03:04",
      });
    const shown = async (): Promise<string> =>
      (await fresh.request("blog", "GET", "/t")).text;

    // No session: refused, nothing changes.
    for (const headers of [
      {} as Record<string, string>,
      { "x-forwarded-for": "198.51.100.9" },
    ]) {
      const anon = await fresh.request("blog", "PUT", `/api/posts/${id}`, {
        origin: BLOG,
        body: body(light),
        headers: { "content-type": "application/json", ...headers },
      });
      assert.equal(anon.status, 401);
    }
    // A session but another origin (a form on another site): refused.
    const cross = await fresh.request("blog", "PUT", `/api/posts/${id}`, {
      cookie: await cookieFor(fresh),
      origin: "https://evil.example",
      body: body(light),
      headers: { "content-type": "application/json" },
    });
    assert.equal(cross.status, 403);
    assert.equal(
      (await fresh.request("blog", "GET", "/t")).status,
      404,
      "nothing was saved",
    );

    // The owner: a good name is kept.
    assert.equal(
      (await admin(fresh, "PUT", `/api/posts/${id}`, body(light))).status,
      200,
    );
    assert.match(await shown(), new RegExp(`pic-light" src="/uploads/${light}"`));
    // Anything that is not an upload name is dropped, and the cover is one ordinary picture again.
    for (const value of [
      "https://evil.example/x.png",
      "javascript:alert(1)",
      "data:image/png;base64,AAAA",
      "../x.png",
      `/uploads/${light}`,
      `${light}.svg`,
      `${light}?x=1`,
      `${light}" onerror="x`,
      `<script>`,
      5,
      { a: 1 },
    ]) {
      const saved = await admin(fresh, "PUT", `/api/posts/${id}`, body(value));
      assert.equal(saved.status, 200);
      const html = await shown();
      assert.doesNotMatch(html, /evil\.example/, JSON.stringify(value));
      assert.doesNotMatch(
        /<main[\s\S]*<\/main>/.exec(html)![0],
        /pic-light|javascript:|onerror|<script|data:/i,
        JSON.stringify(value),
      );
      assert.match(
        html,
        new RegExp(`<img class="post-cover" src="/uploads/${dark}" alt="">`),
      );
    }
    // A light cover with no cover to go with is dropped too.
    assert.equal(
      (await admin(fresh, "PUT", `/api/posts/${id}`, body(light, null))).status,
      200,
    );
    assert.doesNotMatch(await shown(), /pic-light|post-cover/);
  } finally {
    await fresh.stop();
  }
});

/** The names of the files of /uploads the page has fetched so far. */
const fetched = (page: Page): Promise<string[]> =>
  page.evaluate<string[]>(
    `performance.getEntriesByType("resource").map((e) => new URL(e.name).pathname).filter((p) => p.startsWith("/uploads/")).map((p) => p.slice(9))`,
  );

test(
  "light pictures in a browser: only the matching version is fetched, the theme button brings the other, the boxes do not move, and the full-screen view counts each picture once",
  { skip: NO_BROWSER },
  async () => {
    const mine = await publishPaired(server, "Zz light post", {
      bodyPictures: 2,
      newest: true,
    });
    const all = [mine.coverDark, ...mine.body.map(([d]) => d)];
    const allLight = [mine.coverLight, ...mine.body.map(([, l]) => l)];

    for (const theme of ["dark", "light"] as const) {
      const page = await pageAt(`http://blog.test/${mine.slug}`, {
        theme,
        width: 1440,
        height: 900,
      });
      try {
        const [mine1, other] = theme === "dark" ? [all, allLight] : [allLight, all];
        await page.waitFor(
          `document.querySelectorAll(".pic-${theme}")[0].complete`,
          "the first picture",
        );
        // Scroll through the post so the lazy pictures near the bottom load as a reader's would.
        await page.evaluate(`window.scrollTo(0, document.body.scrollHeight)`);
        await page.settle();
        await page.evaluate(`window.scrollTo(0, 0)`);
        const got = await fetched(page);
        for (const name of mine1)
          assert.ok(got.includes(name), `${theme}: ${name} fetched`);
        for (const name of other)
          assert.ok(!got.includes(name), `${theme}: ${name} not fetched`);

        // The boxes of the pictures and the height of the text, before and after the theme button.
        const boxes = () =>
          page.evaluate<string>(
            `JSON.stringify([...document.querySelectorAll("article .post-cover, article .prose img")].filter((i) => i.getClientRects().length).map((i) => { const r = i.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y + scrollY), Math.round(r.width), Math.round(r.height)]; }).concat([[document.querySelector("article").getBoundingClientRect().height | 0]]))`,
          );
        // The overlay: three pictures, counted once each, in the theme that shows.
        for (const [i, name] of mine1.entries()) {
          await page.evaluate(
            `[...document.querySelectorAll("article .post-cover, article .prose img")].filter((x) => x.getClientRects().length)[${i}].click()`,
          );
          await page.waitFor(
            `document.querySelector("dialog.image-overlay[open]")`,
            "the overlay",
          );
          assert.equal(
            await page.evaluate<string>(
              `document.querySelector(".image-overlay-count").textContent`,
            ),
            `${i + 1} of 3`,
            `${theme}: counter`,
          );
          assert.ok(
            (
              await page.evaluate<string>(
                `document.querySelector(".image-overlay-image").src`,
              )
            ).endsWith(`/uploads/${name}`),
            `${theme}: shows the version that shows`,
          );
          await page.evaluate(`document.querySelector("dialog.image-overlay").close()`);
        }

        // Press the theme button: the other files are fetched, and nothing moves.
        const before = await boxes();
        await page.click("[data-theme-toggle]");
        const now = theme === "dark" ? "light" : "dark";
        await page.waitFor(
          `document.documentElement.dataset.theme === "${now}"`,
          "the theme",
        );
        await page.evaluate(`window.scrollTo(0, document.body.scrollHeight)`);
        await page.settle();
        await page.waitFor(
          `[...document.querySelectorAll(".pic-${now}")].every((i) => i.complete && i.naturalWidth > 0)`,
          "the other pictures",
        );
        const got2 = await fetched(page);
        for (const name of other)
          assert.ok(got2.includes(name), `${theme} then ${now}: ${name} fetched`);
        await page.evaluate(`window.scrollTo(0, 0)`);
        await page.settle();
        assert.equal(
          await boxes(),
          before,
          `${theme}: nothing moved when the theme changed`,
        );
        // After the switch, with the page still open: still three pictures, now the other versions.
        await page.evaluate(
          `[...document.querySelectorAll("article .post-cover, article .prose img")].filter((x) => x.getClientRects().length)[1].click()`,
        );
        await page.waitFor(
          `document.querySelector("dialog.image-overlay[open]")`,
          "the overlay again",
        );
        assert.equal(
          await page.evaluate<string>(
            `document.querySelector(".image-overlay-count").textContent`,
          ),
          "2 of 3",
          "counter after the button",
        );
        assert.ok(
          (
            await page.evaluate<string>(
              `document.querySelector(".image-overlay-image").src`,
            )
          ).endsWith(`/uploads/${other[1]}`),
        );
        assert.deepEqual(page.errors, []);
      } finally {
        await page.close();
      }
    }

    // The blog's index and the landing page: the cover of the open (newest) post.
    for (const [url, scroll] of [
      ["http://blog.test/", ""],
      [
        "http://site.test/",
        `document.getElementById("writing").scrollIntoView({ behavior: "instant" })`,
      ],
    ] as const) {
      for (const theme of ["dark", "light"] as const) {
        const page = await pageAt(url, { theme, width: 1440, height: 900 });
        try {
          // The newest post is the open one: it is the one just made.
          if (scroll) await page.evaluate(scroll);
          await page.settle();
          const first = theme === "dark" ? mine.coverDark : mine.coverLight;
          const second = theme === "dark" ? mine.coverLight : mine.coverDark;
          await page.waitFor(
            `document.querySelector(".post.is-open .pic-${theme}").complete`,
            "the open cover",
          );
          let got = await fetched(page);
          assert.ok(got.includes(first), `${url} ${theme}: its cover is fetched`);
          assert.ok(!got.includes(second), `${url} ${theme}: the other is not`);
          const box = () =>
            page.evaluate<string>(
              `JSON.stringify((() => { const r = document.querySelector(".post.is-open").getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })())`,
            );
          const before = await box();
          await page.click("[data-theme-toggle]");
          await page.waitFor(
            `document.querySelector(".post.is-open .pic-${theme === "dark" ? "light" : "dark"}").complete`,
            "the other cover",
          );
          got = await fetched(page);
          assert.ok(
            got.includes(second),
            `${url} ${theme}: the other is fetched after the button`,
          );
          assert.equal(
            await box(),
            before,
            `${url} ${theme}: the open post keeps its size`,
          );
          assert.deepEqual(page.errors, []);
        } finally {
          await page.close();
        }
      }
    }
  },
);
