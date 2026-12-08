// Full-screen view of a post's images (src/components/PostPage.astro loads this).
//
// The stored HTML is not rewritten: the page is enhanced from here, so with
// scripting off the post reads as it always did. Every image of the article
// (the cover and each <img> in the body) can be opened, except one inside a
// link: that keeps its link. The overlay is one native <dialog>, made on the
// first click, so focus is trapped and Escape closes it without code of ours.
// An image's source and text only ever go in through DOM properties.

// A module (not a global script), so its names do not collide with the window's own, such as `opener`.
export {};

const LABEL = "View image full screen";

// Without the dialog element (browsers before 2022) nothing is enhanced and the
// post reads as it always did. A named anchor (<a> with no href) is not a link.
const candidates =
  typeof HTMLDialogElement === "function" && "showModal" in HTMLDialogElement.prototype
    ? Array.from(
        document.querySelectorAll<HTMLImageElement>(
          "article .post-cover, article .prose img",
        ),
      ).filter((img) => !img.closest("a[href]"))
    : [];

// A picture with a light version is two <img> elements, and one of them is hidden (display: none, by the site's
// theme). Only the one that shows is a picture of the post: the list is made each time it is wanted, so it follows
// the theme button, and the count says 2 of 2 for two pictures that each have a light version.
const pictures = (): HTMLImageElement[] =>
  candidates.filter((img) => img.getClientRects().length > 0);

let dialog: HTMLDialogElement | undefined;
let shown: HTMLImageElement | undefined;
let opener: HTMLImageElement | undefined;
let view: HTMLImageElement;
let caption: HTMLParagraphElement;
let count: HTMLSpanElement | undefined;

function button(label: string, name: string): HTMLButtonElement {
  const el = document.createElement("button");
  el.type = "button";
  el.className = `image-overlay-${name}`;
  el.textContent = label;
  return el;
}

function show(source: HTMLImageElement): void {
  shown = source;
  view.src = source.currentSrc || source.src;
  // The caption below carries the text and announces it when the image changes.
  view.alt = "";
  caption.textContent = source.alt;
  if (count) {
    const all = pictures();
    count.textContent = `${all.indexOf(source) + 1} of ${all.length}`;
  }
}

function step(by: number): void {
  if (!shown) return;
  const all = pictures();
  const at = all.indexOf(shown);
  show(all[(at + by + all.length) % all.length]!);
}

function create(): HTMLDialogElement {
  const el = document.createElement("dialog");
  // The overlay is dark in both themes: it takes the dark theme's tokens.
  el.className = "image-overlay theme-scope";
  el.dataset.theme = "dark";
  el.setAttribute("aria-label", "Image viewer");

  view = document.createElement("img");
  view.className = "image-overlay-image";
  caption = document.createElement("p");
  caption.className = "image-overlay-caption";
  caption.id = "image-overlay-caption";
  // Always present, empty when there is no alt, so it stays a live region that announces a change.
  caption.setAttribute("aria-live", "polite");
  // The image has no alt of its own: the caption is what a screen reader hears when the overlay opens.
  el.setAttribute("aria-describedby", caption.id);

  const bar = document.createElement("div");
  bar.className = "image-overlay-bar";
  const close = button("Close", "close");
  close.autofocus = true;
  close.addEventListener("click", () => el.close());

  if (pictures().length > 1) {
    const previous = button("Previous", "previous");
    const next = button("Next", "next");
    count = document.createElement("span");
    count.className = "image-overlay-count";
    count.setAttribute("aria-live", "polite");
    previous.addEventListener("click", () => step(-1));
    next.addEventListener("click", () => step(1));
    bar.append(previous, count, next, close);
  } else {
    bar.append(close);
  }

  el.append(view, caption, bar);

  // Anything that is not the image, the caption or a button is the backdrop.
  el.addEventListener("click", (event) => {
    if (event.target === el) el.close();
  });
  el.addEventListener("keydown", (event) => {
    if (pictures().length < 2 || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "ArrowLeft") step(-1);
    else if (event.key === "ArrowRight") step(1);
    else return;
    event.preventDefault();
  });
  el.addEventListener("close", () => {
    shown = undefined;
    opener?.focus();
    opener = undefined;
  });

  document.body.append(el);
  return el;
}

function open(source: HTMLImageElement): void {
  dialog ??= create();
  opener = source;
  show(source);
  dialog.showModal();
}

for (const img of candidates) {
  const alt = img.alt.trim();
  img.classList.add("image-zoomable");
  img.tabIndex = 0;
  img.setAttribute("role", "button");
  img.setAttribute("aria-label", alt ? `${LABEL}: ${alt}` : LABEL);

  img.addEventListener("click", () => open(img));
  // A button acts on Enter when it goes down and on Space when it comes up.
  let spaceDown = false;
  img.addEventListener("keydown", (event) => {
    if (event.target !== img || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "Enter") {
      event.preventDefault();
      open(img);
    } else if (event.key === " ") {
      event.preventDefault();
      spaceDown = true;
    }
  });
  img.addEventListener("keyup", (event) => {
    if (event.key !== " " || !spaceDown) return;
    spaceDown = false;
    open(img);
  });
  img.addEventListener("blur", () => {
    spaceDown = false;
  });
}
