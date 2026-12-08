// The dots near the pointer grow and brighten: nothing else (no blur, no glow, no colour). The faint grid itself is
// the SVG pattern behind the page (.dot-grid); this draws, on a canvas over it, only the dots within reach of the
// pointer, at the same 40 px spacing. With less motion there is no effect at all.

const canvas = document.querySelector(".dot-near");
const lessMotion = matchMedia("(prefers-reduced-motion: reduce)");
const SPACING = 40;
const REACH = 230;

if (canvas && !lessMotion.matches) {
  const context = canvas.getContext("2d");
  let x = -1000;
  let y = -1000;
  let frame = 0;
  let ratio = 1;

  const fit = () => {
    ratio = devicePixelRatio || 1;
    canvas.width = Math.round(innerWidth * ratio);
    canvas.height = Math.round(innerHeight * ratio);
  };

  const draw = () => {
    frame = 0;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, innerWidth, innerHeight);
    if (lessMotion.matches) return;
    context.fillStyle =
      getComputedStyle(document.documentElement).getPropertyValue("--fg").trim() ||
      "#fff";
    // The grid's dots stand at 20 + 40k, both ways.
    const first = (v) => Math.max(0, Math.ceil((v - REACH - SPACING / 2) / SPACING));
    const last = (v) => Math.floor((v + REACH - SPACING / 2) / SPACING);
    for (let j = first(y); j <= last(y); j++) {
      for (let i = first(x); i <= last(x); i++) {
        const dx = SPACING / 2 + i * SPACING;
        const dy = SPACING / 2 + j * SPACING;
        const d = Math.hypot(dx - x, dy - y);
        if (d >= REACH) continue;
        const near = 1 - d / REACH;
        context.globalAlpha = 0.2 + 0.55 * near;
        context.beginPath();
        context.arc(dx, dy, 1 + 2.4 * near, 0, Math.PI * 2);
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
  new MutationObserver(schedule).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
  lessMotion.addEventListener("change", schedule);
  fit();
}
