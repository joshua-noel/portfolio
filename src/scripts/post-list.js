// A list of posts (src/components/PostList.astro): a click on a closed row opens it in place and closes the open one;
// a click anywhere on the open block is an ordinary click on its link. Without this script the first row is open and
// every row is a link.
import { plain, spaceClicks } from "./click.js";

const posts = [...document.querySelectorAll(".posts .post")];
if (posts.length > 1) {
  /** A closed row stands in for a button that opens it; the open block is an ordinary link. */
  const mark = (post, isOpen) => {
    post.classList.toggle("is-open", isOpen);
    if (isOpen) {
      post.removeAttribute("role");
      post.removeAttribute("aria-expanded");
    } else {
      post.setAttribute("role", "button");
      post.setAttribute("aria-expanded", "false");
    }
  };
  for (const post of posts) {
    mark(post, post.classList.contains("is-open"));
    spaceClicks(post);
    post.addEventListener("click", (event) => {
      if (post.classList.contains("is-open") || !plain(event)) return;
      event.preventDefault();
      for (const other of posts) mark(other, other === post);
    });
  }
}
