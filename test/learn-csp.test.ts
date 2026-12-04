import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_MEDIA_ORIGIN } from "../src/lib/config.ts";
import { learnCsp } from "../src/lib/learn/csp.ts";

const directive = (policy: string, name: string): string | undefined =>
  policy.split("; ").find((part) => part === name || part.startsWith(`${name} `));

test("media-src gains the media origin, and only that", () => {
  const on = learnCsp(DEFAULT_MEDIA_ORIGIN, false);
  assert.equal(directive(on, "media-src"), "media-src 'self' https://media.noelejoshua.com");
  const off = learnCsp(undefined, false);
  assert.equal(directive(off, "media-src"), "media-src 'self'");
  // Nothing else moves: the same policy with the one directive put back.
  assert.equal(on.replace(" https://media.noelejoshua.com", ""), off);
  assert.ok(!/\*/.test(on), "no wildcard");
  assert.equal(directive(on, "connect-src"), undefined, "connect-src still falls back to default-src");
  assert.equal(directive(on, "img-src"), "img-src 'self' data:");
});

test("the dev server also lets styles and the websocket through", () => {
  const dev = learnCsp(undefined, true);
  assert.equal(directive(dev, "style-src"), "style-src 'self' 'unsafe-inline'");
  assert.equal(directive(dev, "connect-src"), "connect-src 'self' ws:");
  assert.equal(directive(learnCsp(undefined, false), "style-src"), "style-src 'self'");
});
