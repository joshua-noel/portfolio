// A picture in a post's text that has a light version is two <img> elements, one shown per theme
// (src/lib/light-pictures.ts); both are lazy, so the one that is hidden has not been fetched. When the theme button is
// pressed, the one that is about to show may not have arrived yet, and an <img> that has not arrived has no height, so
// the text below it would jump. Until the new picture has loaded, it takes the box the old one had. (A cover and the
// pictures in the post lists have a fixed shape and need nothing.)

export {};

const twins = (): [HTMLImageElement, HTMLImageElement][] =>
  Array.from(document.querySelectorAll<HTMLImageElement>(".prose img.pic-dark")).flatMap(
    (dark) => {
      const light = dark.nextElementSibling;
      return light instanceof HTMLImageElement && light.classList.contains("pic-light")
        ? [[dark, light] as [HTMLImageElement, HTMLImageElement]]
        : [];
    },
  );

const boxes = new Map<HTMLImageElement, { width: number; height: number }>();

// Before the theme script runs (it is registered first, on the same button; this is the capture phase), measure what
// is showing.
document.addEventListener(
  "click",
  (event) => {
    if (
      !(event.target instanceof Element) ||
      !event.target.closest("[data-theme-toggle]")
    )
      return;
    boxes.clear();
    for (const [dark, light] of twins()) {
      const showing = dark.getClientRects().length > 0 ? dark : light;
      const box = showing.getBoundingClientRect();
      boxes.set(dark, { width: box.width, height: box.height });
      boxes.set(light, { width: box.width, height: box.height });
    }
  },
  true,
);

new MutationObserver(() => {
  for (const [dark, light] of twins()) {
    const arriving = dark.getClientRects().length > 0 ? dark : light;
    const box = boxes.get(arriving);
    if (!box || (arriving.complete && arriving.naturalWidth > 0)) continue;
    arriving.style.width = `${box.width}px`;
    arriving.style.height = `${box.height}px`;
    arriving.addEventListener(
      "load",
      () => {
        arriving.style.width = "";
        arriving.style.height = "";
      },
      { once: true },
    );
  }
  boxes.clear();
}).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ["data-theme"],
});
