// Two small helpers for a link that stands in for a button (the cards of the landing page, the rows of a post list).

/** A plain click: the primary button and no modifier (those keep their meaning on a link). */
export const plain = (event) =>
  event.button === 0 &&
  !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);

/** Space presses a link that stands in for a button, as it does on a button, while `isButton()` says it is one (when it is a plain link, Space scrolls the page as it does on any page). */
export function spaceClicks(element, isButton = () => true) {
  element.addEventListener("keydown", (event) => {
    if (
      event.key === " " &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      isButton()
    ) {
      event.preventDefault();
      element.click();
    }
  });
}
