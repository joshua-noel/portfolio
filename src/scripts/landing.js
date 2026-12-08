// The landing page's two small behaviours (the writing rows are src/scripts/post-list.js). Without this script the page
// still reads and every link works: the words and drawings of the splash, the cards, the writing rows and the contact
// items are all links.
//
//   1. The splash: pointer or keyboard focus on a word or a drawing keeps that pair bright (the page's
//      `data-on`); the CSS steps the other two back.
//   2. Work: a card is selected by pointer, focus, the two round buttons or the left and right arrow keys; the
//      centred text under the row follows. A card is a link or nothing: a click does what the link does.

const lessMotion = matchMedia("(prefers-reduced-motion: reduce)");
const phone = matchMedia("(max-width: 899px)");

// ---------------------------------------------------------------- 1. splash

const hero = document.querySelector(".hero");
if (hero) {
  let pointed = "";
  let focused = "";
  const show = () => {
    const on = pointed || focused;
    if (on) hero.dataset.on = on;
    else delete hero.dataset.on;
  };
  for (const element of hero.querySelectorAll("[data-k]")) {
    const k = element.dataset.k;
    element.addEventListener("pointerenter", () => {
      pointed = k;
      show();
    });
    element.addEventListener("pointerleave", () => {
      if (pointed === k) pointed = "";
      show();
    });
    element.addEventListener("focus", () => {
      if (element.matches(":focus-visible")) focused = k;
      show();
    });
    element.addEventListener("blur", () => {
      if (focused === k) focused = "";
      show();
    });
  }
}

// ---------------------------------------------------------------- 2. work

const work = document.querySelector("#work");
if (work) {
  const items = [...work.querySelectorAll(".card-item")];
  const cards = items.map((item) => item.querySelector(".card"));
  const abouts = [...work.querySelectorAll("[data-about]")];
  const dashes = [...work.querySelectorAll(".dashes i")];
  const count = items.length;
  let selected = 0;
  let up = -1; // the card the pointer or the keyboard is on
  let keyboard = false; // the last move was by the arrow keys, so the focus follows (where a card can take it)

  const render = () => {
    const raised = up;
    items.forEach((item, i) => {
      item.classList.toggle("is-up", i === raised);
      item.classList.toggle("is-before", raised >= 0 && i < raised);
      item.classList.toggle("is-after", raised >= 0 && i > raised);
      const card = cards[i];
      card.classList.toggle("is-selected", i === selected);
      if (i === selected) card.setAttribute("aria-current", "true");
      else card.removeAttribute("aria-current");
    });
    abouts.forEach((about, i) => (about.hidden = i !== selected));
    dashes.forEach((dash, i) => dash.classList.toggle("on", i === selected));
  };

  const focusedCard = () => cards.findIndex((card) => card.matches(":focus-visible"));

  items.forEach((item, i) => {
    item.addEventListener("pointerenter", (event) => {
      if (event.pointerType === "touch") return;
      keyboard = false;
      up = i;
      selected = i;
      render();
    });
    item.addEventListener("pointerleave", (event) => {
      if (event.pointerType === "touch") return;
      up = focusedCard();
      render();
    });
    cards[i].addEventListener("focus", () => {
      if (!cards[i].matches(":focus-visible") && !phone.matches) return;
      up = i;
      selected = i;
      render();
    });
    cards[i].addEventListener("blur", (event) => {
      if (!items.some((other) => other.contains(event.relatedTarget))) up = -1;
      render();
    });
  });

  const step = (direction, { fromKeys = false } = {}) => {
    selected = (selected + direction + count) % count;
    keyboard = fromKeys && (keyboard || cards.includes(document.activeElement));
    // A card that is not a link cannot take the focus: the one that had it lets go, so only the selected one is up.
    if (keyboard && !cards[selected].matches("a")) document.activeElement.blur();
    up = selected;
    render();
    if (keyboard && cards[selected].matches("a"))
      cards[selected].focus({ preventScroll: true });
    if (phone.matches) {
      items[selected].scrollIntoView({
        inline: "center",
        block: "nearest",
        behavior: lessMotion.matches ? "auto" : "smooth",
      });
    }
  };

  for (const button of work.querySelectorAll("[data-step]")) {
    button.addEventListener("click", () => step(Number(button.dataset.step)));
  }

  /** The work panel is the one on the screen (or has the focus). */
  const onScreen = () => {
    if (work.contains(document.activeElement)) return true;
    const box = work.getBoundingClientRect();
    return box.top < innerHeight / 2 && box.bottom > innerHeight / 2;
  };

  addEventListener("keydown", (event) => {
    if (
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    const target = event.target;
    if (
      target instanceof Element &&
      target.closest("input, textarea, select, [contenteditable]")
    )
      return;
    if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && onScreen()) {
      event.preventDefault();
      step(event.key === "ArrowRight" ? 1 : -1, { fromKeys: true });
    }
  });

  // On a phone the row scrolls sideways: the card in the middle is the selected one.
  const row = work.querySelector(".cards");
  let frame = 0;
  row.addEventListener(
    "scroll",
    () => {
      if (!phone.matches || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const middle = row.getBoundingClientRect().left + row.clientWidth / 2;
        let best = selected;
        let distance = Infinity;
        items.forEach((item, i) => {
          const box = item.getBoundingClientRect();
          const d = Math.abs(box.left + box.width / 2 - middle);
          if (d < distance) [best, distance] = [i, d];
        });
        if (best !== selected) {
          selected = best;
          render();
        }
      });
    },
    { passive: true },
  );

  render();
}
