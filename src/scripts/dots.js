// The dots near the pointer grow and brighten: nothing else (no blur, no glow, no colour). The faint grid itself is
// the SVG pattern behind the page (.dot-grid); this draws, on a canvas over it, only the dots within reach of the
// pointer, at the same 40 px spacing. With less motion there is no effect at all.
//
// The canvas is only as big as the dots' reach (12 cells of the grid, 480 px square, the same in dots.css), not the
// window: it is moved over the pointer in whole cells, so its dots stand on the grid's. A drawing that changes the
// whole window's canvas on every pointer move makes a browser without graphics acceleration redraw the whole
// window each time; this changes a small square.

const canvas = document.querySelector(".dot-near");
const lessMotion = matchMedia("(prefers-reduced-motion: reduce)");
const SPACING = 40;
const REACH = 230;
const CELLS = 12;
const SIZE = CELLS * SPACING;

if (canvas && !lessMotion.matches) {
  const context = canvas.getContext("2d");
  let x = -1000;
  let y = -1000;
  let frame = 0;
  let ratio = 1;
  let ink = "";

  const fit = () => {
    ratio = devicePixelRatio || 1;
    canvas.width = canvas.height = Math.round(SIZE * ratio);
  };

  const draw = () => {
    frame = 0;
    if (lessMotion.matches || x < -REACH) {
      canvas.classList.add("is-away");
      return;
    }
    if (!ink)
      ink = getComputedStyle(document.documentElement).getPropertyValue("--fg").trim() || "#fff";
    // The grid's dots stand at 20 + 40k, both ways: the square starts at the first cell the reach touches.
    const first = (v) => Math.ceil((v - REACH - SPACING / 2) / SPACING);
    const i0 = first(x);
    const j0 = first(y);
    canvas.style.transform = `translate(${i0 * SPACING}px, ${j0 * SPACING}px)`;
    canvas.classList.remove("is-away");
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, SIZE, SIZE);
    context.fillStyle = ink;
    for (let j = Math.max(0, j0); j < j0 + CELLS; j++) {
      for (let i = Math.max(0, i0); i < i0 + CELLS; i++) {
        const dx = SPACING / 2 + i * SPACING;
        const dy = SPACING / 2 + j * SPACING;
        const d = Math.hypot(dx - x, dy - y);
        if (d >= REACH) continue;
        const near = 1 - d / REACH;
        context.globalAlpha = 0.2 + 0.55 * near;
        context.beginPath();
        context.arc(dx - i0 * SPACING, dy - j0 * SPACING, 1 + 2.4 * near, 0, Math.PI * 2);
        context.fill();
      }
    }
    context.globalAlpha = 1;
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(draw);
  };

  addEventListener(
    "pointermove",
    (event) => {
      if (event.pointerType === "touch") return;
      x = event.clientX;
      y = event.clientY;
      schedule();
    },
    { passive: true },
  );
  document.documentElement.addEventListener("pointerleave", () => {
    x = y = -1000;
    schedule();
  });
  addEventListener("resize", () => {
    fit();
    schedule();
  });
  // The theme switch changes --fg.
  new MutationObserver(() => {
    ink = "";
    schedule();
  }).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
  lessMotion.addEventListener("change", schedule);
  fit();
}
