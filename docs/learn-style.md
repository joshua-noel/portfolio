# Learn: the style rules

The learn site looks like a plain documentation page: `style-bible-reference.png` in `learn-plan`. This file is the short rule set `src/styles/tokens.css`, `chrome.css` and `learn.css` follow, and the main site and the blog follow it too (below). Keep to it. `test/learn-contrast.test.ts` checks the palette and bans the worst slips.

## One language for three hostnames

The main site, the blog and Learn are one place and look like it. They share ONE token source, `src/styles/tokens.css` (colours in both themes, fonts, radius, the bar height, the prose measure; nothing else defines one, a stylesheet uses `var(--…)`), and one chrome, `src/styles/chrome.css` (reset, the type scale, the top bar and the footer, whose markup is `SiteHeader.astro` and `SiteFooter.astro`). `learn.css` is Learn's own layout, `global.css` the main site's, `blog.css` the blog's; they add layout only. The theme switch is the same on all three (`theme-init.js` before first paint, `theme.js` for the button): dark by default. The choice is kept in `localStorage` on that host and in a preference cookie `theme` (value exactly `dark` or `light`; `Path=/`, one year, `SameSite=Lax`, `Secure` on https, not HttpOnly) whose `Domain` is the parent the configured site, blog and learn hostnames share (`src/lib/theme-cookie.ts`, passed to the page as `data-theme-domain` on `<html>`), so a choice made on one hostname is the theme of the others. With no shared parent (or a single-label host such as `localhost`, or an IP) there is no cookie and the choice stays per host. `theme-init.js` reads the cookie first (anything but the two exact values is ignored), then `localStorage`, then the default, before first paint. The server never reads this cookie (only the two session cookies are read), so it changes nothing that is served or cached; the browser does send it to the hosts, as it sends any cookie of that domain `test/site-unify.test.ts` loads all three hostnames in a browser and compares the computed colours in both themes. The admin (the blog host's) uses the dark tokens and is not part of the look.

Each site keeps its own bar items: Learn the search and sign in; the main site and the blog Work, Writing, Learn, Contact and Resume. Icons are `currentColor` strokes of 2 at the text colour of where they stand; there are no coloured chips or badges in the chrome.

## Colour

The chrome has greys and ONE link colour. Colour lives only in diagrams and figures (`--c1` to `--c6`, `--alert`), code syntax, book covers and video.

| Token | Dark | Light | Used for |
|---|---|---|---|
| `--bg` | `#1b1a1f` | `#ffffff` | page, top bar |
| `--bg-sunken` | `#161618` | `#f1f1f4` | left rail, search box, inline code |
| `--surface` | `#222127` | `#f5f5f7` | hover rows in search results; diagram fills |
| `--fg` | `#f0efed` | `#1b1a1f` | text, headings |
| `--muted` | `#a9a8ae` | `#55545c` | navigation, captions, secondary text |
| `--text-3` | `#8c8b93` | `#66656e` | numbers, hints, footer |
| `--accent` | `#a5a8f6` | `#4547c7` | links and the current item. Nothing else is coloured |
| `--line` | white at 9% | ink at 10% | hairline dividers |
| `--border` | white at 24% | ink at 30% | outlines of inputs and buttons |
| `--code-bg` | `#151418` | `#f6f6f8` | code blocks |

All text is at least 4.5:1 on `--bg`, `--surface` and `--bg-sunken`, in both themes.

## Type

One sans family (the system UI stack) for chrome and prose; one mono family for code. No font downloads. The serif is only for book covers.

- Root 16px below 1100 px wide; from 1100 px it is 14px, growing smoothly to 16.5px at 2560 px (`clamp(0.875rem, 0.7573rem + 0.1712vw, 1.03125rem)`). Everything is in rem, so the whole site scales with it.
- Body 1rem, line height 1.75. Prose measure 38rem (70 to 80 characters).
- h1 `clamp(1.75rem, 1.4rem + 1vw, 2.25rem)`, weight 600. h2 1.5rem with a hairline above. h3 1.1875rem. h4 1rem. All weight 600.
- Chrome 0.875rem; right rail 0.8125rem; code 0.85rem.

## Layout

- The top bar spans the window and holds only "Joshua Noel / Learn" (a link to the landing page), the search box, the theme switch, and sign in or the signed-in name with sign out. It has no links to the shelves: the capsule on the landing page and the left rail on reading pages do that, and "Learn" takes you to the landing page from anywhere, on any width. The left rail (courses, and the lectures of the current course) is pinned to the left edge, the "On this page" rail to the right edge. Both are sticky and scroll on their own. The centre takes what is left.
- Prose keeps its measure. Code, tables (up to 64rem), display maths, diagrams and video may grow to the centre width, centred over the text, so a code line of 100 to 110 characters does not scroll at 2560x1440 and 1920x1080.
- Below 1100 px the right rail goes; below 800 px the left rail is a drawer.
- The footer is at the bottom of the window on a short page and after the content on a long one (a min-height column).
- Spacing: multiples of 0.25rem; 1.25em between blocks of prose; 3rem above an h2.

## Moving between pages

A navigation inside Learn is a cross-document view transition (`@view-transition { navigation: auto; }` in `learn.css`: CSS only, no router, no client-side page swap, so every page's scripts start once, as before). From the shelf or a course page to a lecture the lecture rises from the bottom and fades in while the old page fades out; Back (or a link to the shelf or a course) reverses it; from one lecture to the next, or to search and sign in, the page cross-fades quietly. The top bar and the two rails have their own `view-transition-name`s (`topbar`, `sidenav`, `toc`) and stay where they are. It takes about 0.38 s (0.22 s for the cross-fade) with the shelf's spring as the easing. The one script, `src/scripts/learn-transitions.js`, is a file in `<head>` that only names the direction (`rise`, `descend`, `fade`) from the two URLs; the Content-Security-Policy is not touched. A reader who asks for reduced motion gets no transition at all (`navigation: none`), and a browser without the feature navigates as it always did. I chose this over Astro's `<ClientRouter />` because that swaps pages with a client-side script and would have to be audited against the strict policy and against every page script that starts on load.

## Forbidden

No pills or chips (except the capsule and the two round buttons of the shelf on the landing page, below), no cards with borders and shadows, no gradients, glows or shadows, no coloured left borders, no badges, no emoji, no decorative icons, no small-caps eyebrow labels, no tinted callout boxes, no hover lifts, no rounded-everything (radius is 4px at most), no marketing sentences or taglines, no oversized hero type. A note is a plain indented paragraph with a bold lead-in. Objectives are a plain list under a plain heading. Buttons are plain text or a thin outline. Current item: the link colour, nothing else (no bar, no box, no weight). The only icons are the functional ones: search, theme, lock, the play mark of a video. (The landing page of the main site has four approved exceptions, at the end of this file.)

## The shelf on the landing page (the one rich object)

The rules above are for the page. The shelf is an object, and it may be rich, never loud: nothing glows, nothing bounces, nothing sparkles. `src/styles/learn-bookshelf.css` has the details; the rules that matter:

- **What it is.** A tape of books that wraps around the page, full width, standing on the plain page: no case, no wood, no frame. The book in front is turned to show its cover (about 90 degrees, tilted 4.5 degrees, a little forward); the others show their spines. A click on a spine, an arrow button, a key, a sideways wheel or swipe, or a drag brings another to the front; the capsule above takes the shelf to the first book of a group and lights the group of the book in front. A click on the book in front opens the panel with its lectures, under the buttons.
- **One scene, one spring.** One `perspective` on one box over the middle of the page; every book is a box of two faces (spine, cover) moved by `transform` alone, from custom properties (`--x`, and a class for the book in front), with one critically damped spring as `linear()` (0.7 s). The compositor moves them; nothing is measured while a book moves and no script runs per frame. A book that wraps from one end to the other has no transition (it is off the screen at both ends). Reduced motion: no transitions, no ring.
- **Everything is a fraction of the book's height** (`--H`: `clamp(16rem, (100svh - 24.5rem) / 1.3, 44rem)`, so the bar, the capsule, the row, the line of where the reader left off, the two buttons and the footer fit the window; the buttons are above the footer and in view at every height from 700px, a test checks it signed in and out): spine thickness 0.125 to 0.17, a cover 0.75 wide, text sizes. A book is the same object at every size.
- **No cost per frame.** No filters, no blur, no live gradients on moving parts. A cover is ONE image (`src/lib/learn/cover-image.ts`: the series' grid and the illustration as an SVG), served as its own cacheable same-origin file at `/covers/<course>.svg` (built from the reader's own catalog: a locked course gets the padlock cover and no art, one they are not told of is a 404; a `cover.svg` over 100 KB is refused); at idle the page fetches each, draws it once to a bitmap (WebP, a `data:` URL, which the policy allows) from the address in the face's `data-cover` attribute (no pattern ever cuts a CSS value) so that no cover is rasterised from vector in the middle of a move, only decoded, and every copy of a book shares it. A shadow is a static `box-shadow` in the face's own layer; the floor is one pool drawn once, below the books' bottoms (perspective draws them about 16% below their height). Books beyond two slots off the screen are `display: none`. A step soon after another (a held key, quick clicks) is followed at a steady pace (`.is-rapid`) instead of each starting again from rest; the native pointer is never hidden. A browser that draws on the processor (graphics acceleration off) cannot move this many turned books at 60 frames a second: `watchMove` in `index.js` times the frames of a move, never asks which card there is, and if they run at 30 per second or slower it shortens every later move to 0.2 s (`is-lite`).
- **The series.** All books the same height, one grid. Spine: a band with the two-digit number in the course's accent, the title down the spine in a bold sans, the lecture count at the foot. Cover: the series mark and number on top, the title large, the promise as the subtitle, the illustration in the lower half, the shelf name and the lecture count at the foot. Text is real HTML; the illustration is the course's `cover.svg`, inlined once per book.
- **Covers.** `tools/learn-covers/generate.mjs <content-dir>` writes all nine `cover.svg` from each course's `cover` colours: each drawing is made at about its final size, measured, scaled to fill the ART FRAME (x 20, y 156, 200 x 124 on the 240 x 320 canvas) with even margins and centred, at one stroke weight (2.6); `--check` says which files are stale. No text, no ids, no `data-` attributes, no references. A locked book is a plain cover in its colours with the lock: the loader sends no art for it.
- **Accessibility.** The pictures are `aria-hidden`. What a screen reader and the keyboard meet is a list of buttons, one per book (number, title, lectures, minutes, locked), with one tab stop; arrows, Home and End move the front, Enter opens, Escape closes. The front cover is ringed while the keyboard has its name. Without JavaScript the same markup is a grid of cards. Left, Right, Home, End, Enter and Space work from anywhere on the page unless a field is being typed in.

### The design page

Design a book here, then put it on the shelf. `src/lab/books.astro` is a page of the dev server only: `astro.config.mjs` adds its route (`/lab/books` on the lecture host) when the command is `dev`, never in a build, so it is not in the production bundle and not reachable on the lecture host (a test builds the site and asks for it). It shows every book closed, lifted and turned, at 1x and 2x, on the dark and the light page; each illustration alone, large; a locked book, a very long and a very short title; thirty books in a row. Iterate there: screenshot, look, fix, repeat; the shelf uses the same `BookFaces.astro`.

## The landing page of the main site (approved exceptions)

The main site's landing page is four panels (splash, work, writing, contact) over a faint dot grid. Joshua approved it over seven rounds of mocks, and four of its objects break the "Forbidden" list above on purpose, the way the shelf does. They are exceptions, not precedents: nothing else on the site may use them. `src/styles/landing.css` is the file; `test/learn-contrast.test.ts` and `test/site-unify.test.ts` hold it to the rules below.

- **The loop** (splash): a whiteboard, a toolbox and a bookcase drawn as one picture and joined by three thin curved arrows, from Joshua's own blog drawings. They are decorative icons. Pointer or keyboard focus on a word of "Think. Do. Learn." or on a drawing keeps that pair bright and steps the other two back (opacity). The whiteboard's handwriting is plain SVG text in the site font. Its greys are mixes of `--fg` and `--bg`, so it draws in both themes.
- **The project cards** (work): five cards in a row, each turned (`rotateY(-38deg)`), with a thin `--border` outline on `--bg-sunken`. The card under the pointer or the keyboard turns to face the viewer and rises, and its neighbours move aside (a hover lift, and a card with a border). The icons are our own line drawings in the text colour; a faint large copy of the selected one stands behind its text. Two round buttons and five dashes move the selection.
- **The dot grid** (every panel of the landing page, and the blog's index): small dots on a 40 px grid behind the page; the dots near the pointer grow and brighten. Nothing else: no blur, no glow, no colour. The dots that grow are drawn on a small canvas, a square the size of their reach (12 cells, 480 px), which `src/scripts/dots.js` moves over the pointer one cell at a time, so their dots stand on the grid's; a canvas as big as the window made a browser without graphics acceleration redraw the whole window at every pointer move. It is not drawn while the pointer rests.
- **The contact drawings** (contact): five items like bricks, each with a large picture. The envelope and the page are our own drawings in the text colour; the three brand logos are the company's shape in plain white (dark theme) or plain black (light theme), `--logo`. When the pointer is on one item, the others' text and drawings step back to `--text-3`; a logo is never dimmed, tinted or altered.

The blog's index lists its posts the same way as the Writing panel (one component, `src/components/PostList.astro`, with its own `posts.css` and `post-list.js`): every post a row, one open, all of them, scrolling normally. It and the landing page share the dot grid (`src/components/DotGrid.astro`, `dots.css`, `dots.js`).

A post picture may have a light version (a second file, for the light theme). The post's cover has its own field (`posts.cover_light`, migration 007); a picture in the text says so on its address in the Markdown, `![text](/uploads/dark.webp#light=/uploads/light.webp)`, and the renderer (`src/lib/light-pictures.ts`) accepts only one of the site's own upload addresses there. The page then has two lazy `<img>` elements, `pic-dark` and `pic-light`, and `blog.css` hides the one that does not match `data-theme`, so only the one on show is fetched. A picture without a light version is drawn exactly as before.

The rules they keep, which are the rules of the shelf:

- **No colour.** Greys and the one link colour; the only colours on the page are in the pictures a visitor opens (a post's cover). Every value is a token or a `color-mix` of `--fg` and `--bg` (and the brand logos' `--logo`); no hex or `rgb()` in the stylesheet.
- **No glow, no shadow, no gradient.** The ground that keeps the dots from touching the raised card is a flat `--bg` layer, not a shadow. The grid is an SVG pattern.
- **Nothing bounces.** One ease-out of 0.35 s, no overshoot, no spring that rings. Under `prefers-reduced-motion: reduce` nothing moves: the cards face front in a plain row, the opening of a post and the dots do not animate.
- **Radius 4px at most** (`--radius`); the two round buttons are the shelf's own exception.
- **System fonts only**, no font download and no request to another site.
- **It works without scripts.** Without JavaScript every card, word, post and contact item is a link, the first post is open, and the page reads. Scripts add the pairing, the selection and its panel, the opening of a post, and the dots. With keyboard: Tab to every link and button; Left and Right move the selected project; Enter opens its panel and Escape closes it. From 900 px wide, one wheel turn is one panel (`src/scripts/panels.js`); below that the page scrolls normally, the row of cards scrolls sideways with snapping, the loop sits under the text and the contact items are two columns.
- **Learn may be hidden** (`PORTFOLIO_LEARN_STEALTH`). Then the page neither links to Learn nor describes it: the work row shows "This site" in place of the Learn card, and the bookcase is a drawing, not a link.
