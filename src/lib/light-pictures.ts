import { visit } from "unist-util-visit";
import { NAME_PATTERN } from "./uploads.ts";

/**
 * A picture in a post's markdown may have a second, light-theme version, written
 * on the image's own address as a fragment:
 *
 *     ![A drawing](/uploads/<dark>.webp#light=/uploads/<light>.webp)
 *
 * It is the least invasive way to say it: the fragment is never sent to the
 * server, every Markdown parser (the editor's included) keeps an address as it
 * was written, and a post without the fragment is not touched at all, so it
 * renders byte for byte as before.
 *
 * The renderer turns a picture with a valid pairing into two `<img>` elements,
 * one per theme (`pic-dark`, `pic-light`; CSS shows the one that matches the
 * site's theme, src/styles/blog.css), both lazy so that only the one on show is
 * fetched. The light address is accepted ONLY when it is exactly `/uploads/`
 * and a name the upload route makes (NAME_PATTERN). Anything else after
 * `#light=` is dropped: the picture is one ordinary picture with the address
 * it had before the fragment, and the value goes nowhere else.
 *
 * Raw HTML `<img src="…#light=…">` is paired too. The two copies must not carry `srcset` or `sizes` (the browser would
 * pick from the dark set and never show the light `src`) or an `id` (it would be on the page twice, and one copy is
 * always hidden): all three are left off both copies. There is no wrapper to move the `id` to, so it is dropped.
 */

const PAIRING = /^([^#]*)#light=([\s\S]*)$/;
const UPLOAD = "/uploads/";

/** The name in a light address, or undefined when it is not one of our own upload addresses. */
export function lightUploadName(address: string): string | undefined {
  if (!address.startsWith(UPLOAD)) return undefined;
  const name = address.slice(UPLOAD.length);
  return NAME_PATTERN.test(name) ? name : undefined;
}

interface HastNode {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

export function rehypeLightPictures() {
  return (tree: unknown) => {
    visit(
      tree as never,
      "element",
      (node: HastNode, index: number | undefined, parent: HastNode | undefined) => {
        if (node.tagName !== "img" || typeof node.properties?.src !== "string") return;
        const paired = PAIRING.exec(node.properties.src);
        if (!paired) return;
        const [, base, value] = paired as unknown as [string, string, string];
        const name = lightUploadName(value);
        if (!name || !parent || index === undefined) {
          // Not ours: one ordinary picture, with the address it had before the fragment.
          node.properties.src = base;
          return;
        }
        const classes = Array.isArray(node.properties.className)
          ? node.properties.className
          : [];
        const { srcSet: _set, sizes: _sizes, id: _id, ...shared } = node.properties;
        const dark = {
          ...shared,
          src: base,
          className: [...classes, "pic-dark"],
          loading: "lazy",
        };
        const light = {
          ...shared,
          src: `${UPLOAD}${name}`,
          className: [...classes, "pic-light"],
          loading: "lazy",
        };
        node.properties = dark;
        parent.children!.splice(index + 1, 0, {
          type: "element",
          tagName: "img",
          properties: light,
          children: [],
        });
        // Skip the twin just added.
        return index + 2;
      },
    );
  };
}
