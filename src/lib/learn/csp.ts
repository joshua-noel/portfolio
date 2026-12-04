// The lecture host serves text written outside this repository, so it gets the
// tightest policy its pages can live with.
//   script-src 'self'         our bundles only. No inline script anywhere: the
//                             theme script is a file, and lecture HTML is
//                             sanitised (src/lib/learn/sanitize.ts) as well.
//   style-src 'self'          stylesheets are files.
//   style-src-attr 'unsafe-inline'
//                             the one relaxation. `style="..."` attributes are
//                             needed by KaTeX's output (every formula is
//                             positioned with them), the inline SVG diagrams'
//                             presentation attributes, and the course cards'
//                             `--cover` colours. An attribute cannot run code,
//                             and the sanitisers strip `style` from anything an
//                             author writes; only trusted generators emit it.
//   img-src 'self' data:      posters and figures from here; `data:` for the
//                             few inlined icons. No third-party image, so a
//                             lecture cannot beacon to another server.
//   media-src 'self' [origin] the lecture's captions, and its video: from here,
//                             or from the media origin (PORTFOLIO_LEARN_MEDIA_ORIGIN,
//                             a public bucket) when that is on (it is off under the
//                             `private` stealth release). That one origin
//                             is the only addition: no wildcard, and nothing
//                             else (`connect-src`, `img-src`) changes. A video
//                             cannot run code.
//   font-src 'self' data:     KaTeX's fonts are ours; the bundler inlines the
//                             smallest of them into the stylesheet as `data:`
//                             URIs (a browser reported the violation). A font
//                             cannot run code.
//   connect-src               falls back to default-src: the search index is ours.
//   frame-ancestors 'none'    nobody frames a lecture (with X-Frame-Options for
//                             browsers that read only that).
//   base-uri 'none', object-src 'none', form-action 'self'
//                             no <base> to redirect relative links, no plugins,
//                             and the only forms are this site's own sign-in.
// The dev server (never the built one: `import.meta.env.DEV` is fixed when the
// site is built) injects its stylesheets as <style> elements and talks to the
// page over a websocket, so there, and only there, the policy allows both.
// Without this `pnpm learn:dev` shows unstyled pages.

/**
 * The Content-Security-Policy of the lecture host. `mediaOrigin` is the value
 * `parseMediaOrigin` returned, already checked to be a bare origin; undefined
 * keeps `media-src 'self'`.
 */
export function learnCsp(mediaOrigin: string | undefined, dev: boolean): string {
  return [
    "default-src 'self'",
    "script-src 'self'",
    dev ? "style-src 'self' 'unsafe-inline'" : "style-src 'self'",
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data:",
    mediaOrigin ? `media-src 'self' ${mediaOrigin}` : "media-src 'self'",
    "font-src 'self' data:",
    ...(dev ? ["connect-src 'self' ws:"] : []),
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "object-src 'none'",
    "form-action 'self'",
  ].join("; ");
}
