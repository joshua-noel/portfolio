import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { build, ROOT, start, type Server } from "./helpers/server.ts";

if (process.env.PORTFOLIO_SKIP_E2E) process.exit(0);

// The sample lectures that ship with the site: one public course with a finished
// lecture, and one public course that holds only a placeholder.
const samples = join(ROOT, "content", "learn");
const COURSE = "https://learn.test/how-language-models-work";

let server: Server;
before(async () => {
  server = await start({ out: build({ PORTFOLIO_LEARN_CONTENT_DIRS: samples }), contentDirs: [samples] });
});
after(async () => {
  await server?.stop();
});

test("the sitemap lists a course page once when the course has a finished lecture anyone may read, and not a course of placeholders", async () => {
  const map = await server.request("site", "GET", "/sitemap.xml");
  assert.equal(map.status, 200);
  const locs = [...map.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!);
  const seen = `${locs.join(" ")}\n${server.stderr().slice(-800)}`;
  assert.equal(locs.filter((loc) => loc === COURSE).length, 1, seen);
  assert.ok(locs.includes(`${COURSE}/attention-and-the-transformer`), seen);
  assert.ok(!locs.some((loc) => loc.includes("placeholder-systems")), seen);
  // The page the sitemap names is there for a visitor.
  assert.equal((await server.request("learn", "GET", "/how-language-models-work")).status, 200);
});
