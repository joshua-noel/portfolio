import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { DEFAULT_MEDIA_ORIGIN, loadConfig, readEnv, readMediaOrigin } from "../src/lib/config.ts";

const dir = mkdtempSync(join(tmpdir(), "portfolio-config-"));

const base = {
  PORTFOLIO_SITE_URL: "https://example.com",
  PORTFOLIO_BLOG_URL: "https://blog.example.com",
  PORTFOLIO_LEARN_URL: "https://learn.example.com",
  PORTFOLIO_ADMIN_PASSWORD_HASH: "scrypt$1$1$1$c2FsdA==$aGFzaA==",
};

test("reads a plain variable", () => {
  assert.equal(readEnv("X", { X: "value" }), "value");
});

test("_FILE wins over the inline value", () => {
  const path = join(dir, "secret");
  writeFileSync(path, "from-file\n");
  assert.equal(readEnv("X", { X: "inline", X_FILE: path }), "from-file");
});

test("blank values read as absent", () => {
  assert.equal(readEnv("X", { X: "   " }), undefined);
  assert.equal(readEnv("X", {}), undefined);
});

test("missing required variables are all named at once", () => {
  assert.throws(
    () => loadConfig({}),
    (error: Error) =>
      error.message.includes("PORTFOLIO_SITE_URL (or PORTFOLIO_SITE_URL_FILE)") &&
      error.message.includes("PORTFOLIO_BLOG_URL") &&
      error.message.includes("PORTFOLIO_LEARN_URL") &&
      error.message.includes("PORTFOLIO_ADMIN_PASSWORD_HASH"),
  );
});

test("derives paths from the state directory", () => {
  const config = loadConfig({ ...base, PORTFOLIO_STATE_DIR: "/srv/state" });
  assert.equal(config.dbPath, join("/srv/state", "portfolio.db"));
  assert.equal(config.uploadsDir, join("/srv/state", "uploads"));
});

test("strips trailing slashes and extracts hosts", () => {
  const config = loadConfig({
    ...base,
    PORTFOLIO_SITE_URL: "https://example.com/",
    PORTFOLIO_BLOG_URL: "https://blog.example.com//",
    PORTFOLIO_LEARN_URL: "https://learn.example.com/",
  });
  assert.equal(config.siteUrl, "https://example.com");
  assert.equal(config.blogUrl, "https://blog.example.com");
  assert.equal(config.learnUrl, "https://learn.example.com");
  assert.equal(config.siteHost, "example.com");
  assert.equal(config.blogHost, "blog.example.com");
  assert.equal(config.learnHost, "learn.example.com");
});

test("defaults host, port and admin username", () => {
  const config = loadConfig(base);
  assert.equal(config.host, "127.0.0.1");
  assert.equal(config.port, 4321);
  assert.equal(config.adminUsername, "admin");
});

test("the lecture folders default to the sample lectures and can be named", () => {
  assert.deepEqual(loadConfig(base).learnContentDirs, [resolve("content/learn")]);
  assert.deepEqual(
    loadConfig({ ...base, PORTFOLIO_LEARN_CONTENT_DIR: "/srv/one" }).learnContentDirs,
    [resolve("/srv/one")],
  );
  const several = ["/srv/a", "/srv/b"].join(delimiter);
  assert.deepEqual(
    loadConfig({
      ...base,
      PORTFOLIO_LEARN_CONTENT_DIRS: several,
      PORTFOLIO_LEARN_CONTENT_DIR: "/x",
    }).learnContentDirs,
    [resolve("/srv/a"), resolve("/srv/b")],
  );
});

const dev = { devServer: true };
const local = {
  ...base,
  PORTFOLIO_LEARN_URL: "http://learn.localhost:4321",
  PORTFOLIO_LEARN_ALLOW_LOCAL: "1",
};

test("serving local lectures needs an explicit 1", () => {
  assert.equal(loadConfig(base).learnAllowLocal, false);
  assert.equal(
    loadConfig({ ...local, PORTFOLIO_LEARN_ALLOW_LOCAL: "true" }, dev).learnAllowLocal,
    false,
  );
  assert.equal(loadConfig(local, dev).learnAllowLocal, true);
});

test("the local switch is refused unless the learn URL is a localhost origin", () => {
  // The bare-proxy case: a real hostname, the switch on, requests that will
  // all arrive from loopback with no forwarded headers. It must not start.
  for (const url of [
    "https://learn.example.com",
    "http://learn.localhost.example.com",
    "http://notlocalhost",
    "http://localhost.evil.test",
    "http://127.0.0.1:4321",
    "http://localhost.:4321",
  ]) {
    assert.throws(
      () => loadConfig({ ...local, PORTFOLIO_LEARN_URL: url }, dev),
      /not a localhost address/,
      url,
    );
  }
  for (const url of [
    "http://localhost:4321",
    "http://learn.localhost:4321",
    "https://a.b.localhost",
  ]) {
    assert.equal(
      loadConfig({ ...local, PORTFOLIO_LEARN_URL: url }, dev).learnAllowLocal,
      true,
    );
  }
});

test("the local switch is refused outside the dev server, whatever the environment says", () => {
  assert.throws(() => loadConfig(local), /not the dev server/);
  assert.throws(() => loadConfig(local, { devServer: false }), /not the dev server/);
  assert.throws(
    () => loadConfig({ ...local, NODE_ENV: "development", DEV: "true" }),
    /not the dev server/,
  );
});

test("the local switch is refused when the server would listen beyond loopback", () => {
  assert.throws(
    () => loadConfig({ ...local, PORTFOLIO_HOST: "0.0.0.0" }, dev),
    /not loopback/,
  );
  assert.equal(loadConfig({ ...local, PORTFOLIO_HOST: "::1" }, dev).learnAllowLocal, true);
});

test("trusted proxy hops default to one, and must be a small whole number", () => {
  assert.equal(loadConfig(base).trustedProxyHops, 1);
  assert.equal(
    loadConfig({ ...base, PORTFOLIO_TRUSTED_PROXY_HOPS: "0" }).trustedProxyHops,
    0,
  );
  assert.equal(
    loadConfig({ ...base, PORTFOLIO_TRUSTED_PROXY_HOPS: "2" }).trustedProxyHops,
    2,
  );
  for (const bad of ["-1", "1.5", "many", "11"]) {
    assert.throws(
      () => loadConfig({ ...base, PORTFOLIO_TRUSTED_PROXY_HOPS: bad }),
      /PORTFOLIO_TRUSTED_PROXY_HOPS/,
      bad,
    );
  }
});

const mediaOf = (env: Record<string, string | undefined>, options: object = {}) => {
  const warnings: string[] = [];
  const origin = loadConfig({ ...base, ...env }, { warn: (m) => warnings.push(m), ...options })
    .learnMediaOrigin;
  return { origin, warnings };
};

test("the media origin defaults to the bucket's domain, and an empty value turns it off", () => {
  assert.deepEqual(mediaOf({}), { origin: DEFAULT_MEDIA_ORIGIN, warnings: [] });
  assert.equal(DEFAULT_MEDIA_ORIGIN, "https://media.noelejoshua.com");
  assert.deepEqual(mediaOf({ PORTFOLIO_LEARN_MEDIA_ORIGIN: "" }), { origin: undefined, warnings: [] });
  assert.deepEqual(mediaOf({ PORTFOLIO_LEARN_MEDIA_ORIGIN: "  " }), { origin: undefined, warnings: [] });
  const file = join(dir, "media-origin");
  writeFileSync(file, "https://cdn.example.com\n");
  assert.equal(mediaOf({ PORTFOLIO_LEARN_MEDIA_ORIGIN_FILE: file }).origin, "https://cdn.example.com");
});

test("a media origin is an https origin; a trailing slash is trimmed", () => {
  for (const [given, origin] of [
    ["https://media.example.com", "https://media.example.com"],
    ["https://media.example.com/", "https://media.example.com"],
    ["  https://Media.Example.com  ", "https://media.example.com"],
    ["https://media.example.com:8443", "https://media.example.com:8443"],
  ]) {
    assert.deepEqual(mediaOf({ PORTFOLIO_LEARN_MEDIA_ORIGIN: given }), { origin, warnings: [] }, given);
  }
});

test("anything else is off, and said once", () => {
  for (const bad of [
    "https://media.example.com/learn",
    "https://media.example.com//",
    "https://media.example.com/?x=1",
    "https://media.example.com?x=1",
    "https://media.example.com/#top",
    "http://media.example.com",
    "https://user:pass@media.example.com",
    "https://user@media.example.com",
    "https://media.example.com;script-src *",
    "https://*.example.com",
    "ftp://media.example.com",
    "media.example.com",
    "not a url",
    "//media.example.com",
    "https://-media.example.com",
    "https://media-.example.com",
    "https://media.-x.example.com",
    "https://media.x-.example.com",
    "https://media.example.com:0",
  ]) {
    const { origin, warnings } = mediaOf({ PORTFOLIO_LEARN_MEDIA_ORIGIN: bad });
    assert.equal(origin, undefined, bad);
    assert.equal(warnings.length, 1, bad);
    assert.match(warnings[0]!, /PORTFOLIO_LEARN_MEDIA_ORIGIN ignored, so remote video is off/, bad);
  }
});

test("plain http to a loopback address with a port is for the dev server only", () => {
  const value = { PORTFOLIO_LEARN_MEDIA_ORIGIN: "http://127.0.0.1:4343" };
  assert.equal(mediaOf(value, { devServer: true }).origin, "http://127.0.0.1:4343");
  assert.equal(
    mediaOf({ PORTFOLIO_LEARN_MEDIA_ORIGIN: "http://localhost:4343/" }, { devServer: true }).origin,
    "http://localhost:4343",
  );
  assert.equal(mediaOf(value, { devServer: false }).origin, undefined);
  assert.equal(
    mediaOf({ PORTFOLIO_LEARN_MEDIA_ORIGIN: "http://127.0.0.1:0" }, { devServer: true }).origin,
    undefined,
    "port 0",
  );
  for (const bad of ["http://127.0.0.1", "http://192.168.1.5:4343", "http://media.example.com:4343"]) {
    assert.equal(
      mediaOf({ PORTFOLIO_LEARN_MEDIA_ORIGIN: bad }, { devServer: true }).origin,
      undefined,
      bad,
    );
  }
});

test("the private stealth release turns the media origin off, whatever it says", () => {
  for (const value of [undefined, "https://media.example.com"]) {
    const env = { PORTFOLIO_LEARN_STEALTH: "private", PORTFOLIO_LEARN_MEDIA_ORIGIN: value };
    assert.deepEqual(mediaOf(env), { origin: undefined, warnings: [] });
    assert.equal(readMediaOrigin(env, () => {}), undefined);
  }
  // The other releases keep it.
  for (const stealth of ["on", "off"]) {
    assert.equal(mediaOf({ PORTFOLIO_LEARN_STEALTH: stealth }).origin, DEFAULT_MEDIA_ORIGIN);
  }
});

test("the checker reads the setting like the server, and also accepts the loopback http form", () => {
  const warned: string[] = [];
  const warn = (message: string): void => void warned.push(message);
  assert.equal(readMediaOrigin({}, warn), DEFAULT_MEDIA_ORIGIN);
  assert.equal(readMediaOrigin({ PORTFOLIO_LEARN_MEDIA_ORIGIN: "" }, warn), undefined);
  assert.equal(
    readMediaOrigin({ PORTFOLIO_LEARN_MEDIA_ORIGIN: "http://127.0.0.1:4343" }, warn),
    "http://127.0.0.1:4343",
  );
  assert.equal(readMediaOrigin({ PORTFOLIO_LEARN_MEDIA_ORIGIN: "http://example.com:80" }, warn), undefined);
  assert.equal(warned.length, 1);
  // A stealth value the server refuses is the server's to refuse, not the checker's.
  assert.equal(readMediaOrigin({ PORTFOLIO_LEARN_STEALTH: "typo" }, warn), DEFAULT_MEDIA_ORIGIN);
});
