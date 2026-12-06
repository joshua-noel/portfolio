/**
 * What a response that answers to a preview token carries. `no-referrer`
 * keeps the secret address from being sent to the sites the post links to;
 * `no-store` and the robots header keep it out of caches, search engines and
 * archives. (src/middleware.ts leaves a Referrer-Policy a route has set.)
 */
export const PREVIEW_HEADERS: Record<string, string> = {
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
};
