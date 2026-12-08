// The pictures in a post's Markdown, for the editor's "Light version of a picture in the text" control.
// Pure text work, so that the control's rules can be tested without a browser.
//
// A picture is `![alt](/uploads/<name>)`, with `#light=/uploads/<name>` after the address when it has a light
// version (src/lib/light-pictures.ts). Pictures inside code (a fenced block or an inline span) are text, not
// pictures: they are not listed and never rewritten.

const UPLOAD = "/uploads/[0-9a-f]{16}\\.[a-z0-9]+";
const PICTURE = new RegExp(
  `(!\\[([^\\]]*)\\]\\()(${UPLOAD})(#light=(${UPLOAD}))?(\\))`,
  "g",
);

export interface BodyPicture {
  /** The picture's own address. The same address written twice is one picture. */
  url: string;
  /** Its light version's address, when the text gives one. */
  light: string | undefined;
  /** What the text calls it (may be empty). */
  alt: string;
}

const blank = (code: string): string => code.replace(/[^\n]/g, " ");

/** The Markdown with every fenced block and inline code span replaced by spaces, so positions stay the same. */
export function withoutCode(markdown: string): string {
  const lines = markdown.split("\n");
  let fence: { char: string; length: number } | undefined;
  const masked = lines.map((line) => {
    if (fence) {
      const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
      if (close && close[1]![0] === fence.char && close[1]!.length >= fence.length)
        fence = undefined;
      return blank(line);
    }
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (open) {
      fence = { char: open[1]![0]!, length: open[1]!.length };
      return blank(line);
    }
    return line;
  });
  // Inline spans: a run of backticks to the next run of the same length (a span can cross a line).
  return masked.join("\n").replace(/(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g, blank);
}

/** The distinct pictures of the text, in the order they first appear. */
export function bodyPictures(markdown: string): BodyPicture[] {
  const seen = new Map<string, BodyPicture>();
  for (const m of withoutCode(markdown).matchAll(PICTURE)) {
    const url = m[3]!;
    const known = seen.get(url);
    if (known) {
      known.light ??= m[5];
      known.alt ||= m[2]!;
    } else seen.set(url, { url, light: m[5], alt: m[2]! });
  }
  return [...seen.values()];
}

/** The Markdown with the light version of every written copy of the picture `url` set (or, with none, removed). */
export function withLight(
  markdown: string,
  url: string,
  light: string | undefined,
): string {
  let out = "";
  let from = 0;
  for (const m of withoutCode(markdown).matchAll(PICTURE)) {
    if (m[3] !== url) continue;
    out +=
      markdown.slice(from, m.index) +
      `${m[1]}${url}${light ? `#light=${light}` : ""}${m[6]}`;
    from = m.index + m[0].length;
  }
  return out + markdown.slice(from);
}

/**
 * Which picture the control is on after the text may have changed: a picture just put in the text comes first (the
 * hint says it starts on the one added last); else the one that was chosen, found by its address (so a picture added
 * or deleted above it does not move the choice); else the last picture.
 */
export function chooseTarget(
  urls: string[],
  chosen: string | undefined,
  inserted: string | undefined,
): string | undefined {
  if (inserted && urls.includes(inserted)) return inserted;
  if (chosen && urls.includes(chosen)) return chosen;
  return urls.at(-1);
}
