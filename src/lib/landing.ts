import type { Catalog } from "./learn/catalog.ts";
import type { IconName } from "./landing-icons.ts";

/** The numbers of Learn, read from the catalogue a visitor sees. */
export interface LearnFacts {
  courses: number;
  lectures: number;
  /** Lectures with a narrated video that the visitor may open. */
  videos: number;
}

export function learnFacts(catalog: Catalog): LearnFacts {
  return {
    courses: catalog.courses.length,
    lectures: catalog.lectures.length,
    videos: catalog.lectures.filter((lecture) => !lecture.locked && lecture.front.video)
      .length,
  };
}

const plural = (n: number, one: string, many: string): string =>
  `${n} ${n === 1 ? one : many}`;

export interface Project {
  id: string;
  name: string;
  /** One line, on the card and under the row. */
  what: string;
  stack: string;
  /** The last word of the card: where it lives, or why there is nothing to open. */
  status: string;
  icon: IconName;
  /** Only where there is something public to open: the card is then a link. */
  href?: string;
  /** The link leaves the site, so it opens in a new tab (Learn is the site's own subdomain and does not). */
  external?: boolean;
}

/**
 * The work, in the order of the row. Learn leads, unless it is hidden (the
 * stealth release): then the row shows nothing of it, and "This site" stands
 * in its place.
 */
export function projects(
  learn: { url: string; facts?: LearnFacts } | undefined,
): Project[] {
  const first: Project = learn
    ? {
        id: "learn",
        name: "Learn",
        what:
          "University-style lectures on AI engineering and the systems under it." +
          (learn.facts
            ? ` ${plural(learn.facts.courses, "course", "courses")}, ${plural(learn.facts.lectures, "lecture", "lectures")}` +
              (learn.facts.videos > 0
                ? `, ${learn.facts.videos} with a narrated video.`
                : ".")
            : ""),
        stack: "Lectures · Video · Astro",
        status: new URL(learn.url).host,
        icon: "book",
        href: `${learn.url}/`,
      }
    : {
        id: "site",
        name: "This site",
        what: "Site and blog in one small server, with posts in SQLite.",
        stack: "Astro · SQLite · Node.js",
        status: "GitHub",
        icon: "site",
        href: "https://github.com/joshua-noel/portfolio",
        external: true,
      };
  return [
    first,
    {
      id: "chaperone",
      name: "Chaperone",
      what: "Coding agents hold no credentials. They ask Chaperone, and a person approves risky actions with a passkey.",
      stack: "Go · SQLite · WebAuthn · MCP · Apache-2.0",
      status: "GitHub · v0.1",
      icon: "key",
      href: "https://github.com/joshua-noel/chaperone",
      external: true,
    },
    {
      id: "startup",
      name: "Stealth startup",
      what: "A marketplace for small shops.",
      stack: "TypeScript · Next.js · PostgreSQL",
      status: "Private pilot",
      icon: "stand",
    },
    {
      id: "sandbox",
      name: "Sandbox for agent runs",
      what: "Each agent run gets its own locked-down virtual machine and a token that dies with the run.",
      stack: "Hyper-V · Linux",
      status: "Private",
      icon: "box",
    },
    {
      id: "skills",
      name: "skills",
      what: "Eighteen planning and workflow skills for coding agents.",
      stack: "Open source · MIT",
      status: "GitHub",
      icon: "cardbox",
      href: "https://github.com/joshua-noel/skills",
      external: true,
    },
  ];
}

export interface Contact {
  name: string;
  detail: string;
  href: string;
  /** Opens in a new tab. */
  external?: boolean;
  /** A brand logo (plain white or black, never altered) or one of our own drawings. */
  picture: { logo: "whatsapp" | "linkedin" | "github" } | { icon: IconName };
}

export const CONTACTS: Contact[] = [
  {
    name: "Email",
    detail: "noelejoshua@gmail.com",
    href: "mailto:noelejoshua@gmail.com",
    picture: { icon: "mail" },
  },
  {
    name: "WhatsApp",
    detail: "+1 (868) 726-0860",
    href: "https://wa.me/18687260860",
    external: true,
    picture: { logo: "whatsapp" },
  },
  {
    name: "LinkedIn",
    detail: "in/noelejoshua",
    href: "https://www.linkedin.com/in/noelejoshua/",
    external: true,
    picture: { logo: "linkedin" },
  },
  {
    name: "GitHub",
    detail: "joshua-noel",
    href: "https://github.com/joshua-noel",
    external: true,
    picture: { logo: "github" },
  },
  { name: "Resume", detail: "PDF", href: "/resume.pdf", picture: { icon: "page" } },
];
