// A list of posts (src/components/PostList.astro): a click on a closed row opens it in place and closes the open one;
// a click anywhere on the open block is an ordinary click on its link. Without this script the first row is open and
// every row is a link.
import { plain, spaceClicks } from "./click.js";

const posts = [...document.querySelectorAll(".posts .post")];
if (posts.length > 1) {
  /**
   * A closed row stands in for a button that opens it, named by its own text (the title and the date); the open block is
   * an ordinary link. Nothing is `aria-expanded`: a row never closes in place (another row opening is what closes it),
   * so a state would only ever say "collapsed" before the click and then vanish with the role.
   */
  const mark = (post, isOpen) => {
    post.classList.toggle("is-open", isOpen);
    if (isOpen) post.removeAttribute("role");
    else post.setAttribute("role", "button");
  };
  for (const post of posts) {
    mark(post, post.classList.contains("is-open"));
    spaceClicks(post, () => !post.classList.contains("is-open"));
    post.addEventListener("click", (event) => {
      if (post.classList.contains("is-open") || !plain(event)) return;
      event.preventDefault();
      for (const other of posts) mark(other, other === post);
    });
  }
}
