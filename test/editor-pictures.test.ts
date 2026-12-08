import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import {
  bodyPictures,
  chooseTarget,
  withLight,
  withoutCode,
} from "../src/scripts/body-pictures.ts";
import { Browser, findBrowser, type Page } from "./helpers/browser.ts";
import { build, OWNER, start, type Server } from "./helpers/server.ts";

if (process.env.PORTFOLIO_SKIP_E2E) process.exit(0);

/**
 * The editor's "Light version of a picture in the text" control: which pictures it lists, which it is on, and what it
 * rewrites. The rules are in src/scripts/body-pictures.ts (no browser needed); the last test drives the real admin page.
 */

const A = "/uploads/aaaaaaaaaaaaaaaa.webp";
const B = "/uploads/bbbbbbbbbbbbbbbb.webp";
const C = "/uploads/cccccccccccccccc.png";
const L = "/uploads/1111111111111111.webp";

test("pictures inside code are not pictures: not listed, never rewritten", () => {
  const markdown = [
    `![first](${A})`,
    "",
    "```md",
    `![in a block](${B})`,
    "```",
    "",
    `Inline: \`![in a span](${B})\` and \`\`![double](${B})\`\` done.`,
    "",
    "~~~~",
    `![in a tilde block](${B})`,
    "~~~~",
    "",
    `![second](${C})`,
  ].join("\n");
  assert.deepEqual(
    bodyPictures(markdown).map((p) => p.url),
    [A, C],
  );
  const written = withLight(markdown, B, L);
  assert.equal(written, markdown, "a picture that is only in code is not rewritten");
  const rewritten = withLight(markdown, A, L);
  assert.equal(rewritten, markdown.replace(`(${A})`, `(${A}#light=${L})`));
  assert.equal(withoutCode(markdown).length, markdown.length, "positions are kept");
});

test("an unclosed fence runs to the end; a picture after a closed one is a picture", () => {
  assert.deepEqual(bodyPictures(`\`\`\`\n![x](${A})`), []);
  assert.deepEqual(
    bodyPictures(`\`\`\`\ncode\n\`\`\`\n![x](${A})`).map((p) => p.url),
    [A],
  );
  // A shorter closing run does not close a longer fence.
  assert.deepEqual(
    bodyPictures(`\`\`\`\`\n\`\`\`\n![x](${A})\n\`\`\`\`\n![y](${B})`).map((p) => p.url),
    [B],
  );
});

test("the list names a picture by its text; a picture written twice is one; its light version and rewrite follow the address", () => {
  const markdown = `![A red square](${A}) text ![](${B}#light=${L}) ![again](${A}#light=${L})`;
  assert.deepEqual(bodyPictures(markdown), [
    { url: A, light: L, alt: "A red square" },
    { url: B, light: L, alt: "" },
  ]);
  assert.equal(
    withLight(markdown, A, undefined),
    `![A red square](${A}) text ![](${B}#light=${L}) ![again](${A})`,
    "every copy of the picture",
  );
  assert.equal(
    withLight(markdown, B, undefined),
    `![A red square](${A}) text ![](${B}) ![again](${A}#light=${L})`,
  );
});

test("the control goes to a picture just put in the text, else stays on the one chosen (by address), else the last", () => {
  assert.equal(chooseTarget([A, B], A, B), B, "a new picture wins over the old choice");
  assert.equal(chooseTarget([B, C], B, undefined), B, "A was deleted above: still B");
  assert.equal(chooseTarget([A, B, C], B, undefined), B);
  assert.equal(
    chooseTarget([A, B], undefined, undefined),
    B,
    "the last picture to begin with",
  );
  assert.equal(chooseTarget([A, B], C, undefined), B, "the chosen one is gone");
  assert.equal(
    chooseTarget([A], undefined, C),
    A,
    "a new picture that is not in the text yet",
  );
  assert.equal(chooseTarget([], A, B), undefined);
});

// ------------------------------------------------------------------ the real admin page

const NO_BROWSER = findBrowser()
  ? false
  : "no Chrome, Chromium or Edge found (set PORTFOLIO_TEST_BROWSER)";
const BLOG = "https://blog.test";

/** A small solid PNG (the editor re-encodes whatever it is given, so it must really decode). */
function png(r: number, g: number, b: number): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const size = 16;
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head[8] = 8;
  head[9] = 2;
  const row = Buffer.concat([
    Buffer.from([0]),
    Buffer.from(Array(size).fill([r, g, b]).flat()),
  ]);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(Buffer.concat(Array(size).fill(row)))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

let out: string;
let server: Server;
let browser: Browser | undefined;
let dir: string;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "editor-pictures-"));
  for (const [name, colour] of Object.entries({
    one: [200, 40, 40],
    two: [40, 200, 40],
    three: [40, 40, 200],
    light: [240, 240, 100],
  }) as [string, [number, number, number]][])
    writeFileSync(join(dir, `${name}.png`), png(...colour));
  if (NO_BROWSER) return;
  out = build({});
  server = await start({ out, contentDirs: [] });
});
after(async () => {
  await browser?.close();
  await server?.stop();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

test(
  "admin page: the control lands on the picture just inserted, stays on the same picture when one above it is deleted, and lists no picture in code",
  { skip: NO_BROWSER },
  async () => {
    const login = await server.request("blog", "POST", "/api/login", {
      form: { username: OWNER.username, password: OWNER.password, next: "/admin" },
      origin: BLOG,
      headers: { "x-forwarded-for": "198.51.100.201" },
    });
    assert.equal(login.status, 303);
    const cookie = login.cookies
      .find((c) => c.startsWith("portfolio_session="))!
      .split(";")[0]!;
    const created = await server.request("blog", "POST", "/api/posts", {
      cookie,
      origin: BLOG,
    });
    assert.equal(created.status, 303);
    const id = String(created.headers.location).split("/").pop();

    browser = await Browser.launch(findBrowser()!, { host: "*", port: server.port });
    const page: Page = await browser.newPage({
      width: 1440,
      height: 1000,
      headers: { "x-forwarded-proto": "https", cookie, origin: BLOG },
    });
    try {
      await page.goto(`http://blog.test/admin/${id}`);
      await page.waitFor(
        `!!document.querySelector(".ProseMirror")`,
        "the editor",
        8000,
        `location.href + " | " + document.body.innerText.slice(0, 300) + " | " + JSON.stringify(window.__violations)`,
      );
      const options = () =>
        page.evaluate<string[]>(
          `[...document.querySelectorAll("#body-light-target option")].map((o) => (o.selected ? "*" : "") + o.textContent)`,
        );
      const selectedUrl = () =>
        page.evaluate<string>(`document.getElementById("body-light-target").value`);
      const showList = () =>
        page.evaluate(
          `document.getElementById("body-light-target").dispatchEvent(new Event("focus"))`,
        );
      /** A picture put in the text as the writer does: the slash menu, Image, a file. */
      const insert = async (file: string): Promise<void> => {
        const before = await page.evaluate<number>(
          `document.querySelectorAll(".ProseMirror img").length`,
        );
        await page.evaluate(`document.querySelector(".ProseMirror").focus()`);
        await page.press("End");
        await page.press("Enter");
        await page.type("/image");
        await page.waitFor(
          `/Image/.test(document.querySelector(".milkdown-slash-menu")?.innerText ?? "")`,
          "the slash menu",
        );
        // The menu narrows to Image as the letters are typed; Enter before that would pick another item.
        await new Promise((resolve) => setTimeout(resolve, 700));
        await page.press("Enter");
        await page.waitFor(
          `document.querySelectorAll(".milkdown-image-block input[type=file]").length > 0`,
          "the picker",
        );
        await page.setFiles(".milkdown-image-block input[type=file]", [join(dir, file)]);
        await page.waitFor(
          `document.querySelectorAll(".ProseMirror img").length > ${before}`,
          "the picture",
          20000,
        );
      };
      const markdown = () =>
        page.evaluate<string>(`document.getElementById("editor-source").value`);
      const toSource = async (): Promise<void> => {
        await page.evaluate(`document.getElementById("toggle-source").click()`);
        await page.waitFor(
          `document.getElementById("editor-source").value.length > 0`,
          "the Markdown",
        );
      };

      // A post with one picture; a second is inserted; "Choose light version" must land on the second.
      await insert("one.png");
      await showList();
      assert.equal((await options()).length, 1);
      await insert("two.png");
      await showList();
      const listed = await options();
      assert.equal(listed.length, 2);
      assert.match(listed[1]!, /^\*Picture 2 of 2/, "it is on the one just inserted");
      const second = await selectedUrl();
      assert.equal(
        await page.evaluate<string>(
          `document.getElementById("body-light-preview").getAttribute("src")`,
        ),
        second,
        "a small copy of the picture shows",
      );
      await page.setFiles("#body-light-file", [join(dir, "light.png")]);
      await page.waitFor(
        `/light version/.test(document.querySelector("#body-light-target option:last-child").textContent)`,
        "the light version",
        20000,
      );
      await toSource();
      const written = await markdown();
      const pictures = [
        ...written.matchAll(
          /!\[[^\]]*\]\((\/uploads\/[0-9a-f]{16}\.webp)(#light=\/uploads\/[0-9a-f]{16}\.webp)?\)/g,
        ),
      ];
      assert.equal(pictures.length, 2, written);
      assert.equal(pictures[0]![2], undefined, "the first picture is untouched");
      assert.equal(pictures[1]![1], second);
      assert.ok(pictures[1]![2], "the light version went to the second picture");

      // Pictures in code are not listed. Then a third, and the choice of the second survives deleting the first.
      const first = pictures[0]![1]!;
      await page.evaluate(
        `(() => { const s = document.getElementById("editor-source"); s.value += "\\n\\n\`\`\`md\\n![in code](/uploads/dddddddddddddddd.webp)\\n\`\`\`\\n\\nInline \`![in a span](/uploads/eeeeeeeeeeeeeeee.webp)\`.\\n"; s.dispatchEvent(new Event("input", { bubbles: true })); })()`,
      );
      await showList();
      assert.equal((await options()).length, 2, "the pictures in code are not listed");
      await page.evaluate(
        `(() => { const t = document.getElementById("body-light-target"); t.value = ${JSON.stringify(first)}; t.dispatchEvent(new Event("change")); })()`,
      );
      assert.equal(await selectedUrl(), first);
      await page.evaluate(
        `(() => { const t = document.getElementById("body-light-target"); t.value = ${JSON.stringify(second)}; t.dispatchEvent(new Event("change")); })()`,
      );
      const without = (await markdown()).replace(
        new RegExp(`!\\[[^\\]]*\\]\\(${first}\\)`),
        "",
      );
      assert.notEqual(without, await markdown());
      await page.evaluate(
        `(() => { const s = document.getElementById("editor-source"); s.value = ${JSON.stringify(without)}; s.dispatchEvent(new Event("input", { bubbles: true })); })()`,
      );
      await showList();
      const after = await options();
      assert.equal(after.length, 1);
      assert.equal(
        await selectedUrl(),
        second,
        "deleting the first picture leaves the choice on the same picture",
      );
      assert.deepEqual(page.errors, []);
    } finally {
      await page.close();
    }
  },
);
