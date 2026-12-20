/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The Assistant's read_docs tool. Loaded only when it's called, as it carries every page.

import { DapiError } from "@plan.video/dapi";

import { DOCS_URL } from "@/lib/site-links";

const SOURCES = import.meta.glob<string>("../content/docs/*.md", { query: "?raw", import: "default", eager: true });

/** The Developers tab: for people hosting plan.video, and a "connect TikTok" search shouldn't land on making a TikTok app. */
const DEVELOPER_PAGES = new Set([
  "open-source", "architecture", "local-development", "repository",
  "self-hosting", "supabase", "services", "website", "configuration",
  "network-apps", "tiktok-app", "youtube-app", "x-app", "linkedin-app", "bluesky-app", "meta-app", "twitch-app",
  "contributing", "translations", "license",
]);
/** The docs' home is /docs itself. */
const HOME = "introduction";

const MAX_RESULTS = 4;
const MAX_SECTION = 4000;
/** What one search returns in all, so a few searches don't fill the chat's length limit. */
const MAX_FOUND = 10000;
const MAX_PAGE = 24000;
/** Heading and page words count this many times a word of the text. */
const TITLE_WEIGHT = 3;

const STOP = new Set(
  "a an and any are as at be by can could did do does for from get got has have how i if in into is it its many me much my no not of on or our so than that the their them then there these they this to was we what when where which who why will with would you your".split(" "),
);

type Section = { page: string; heading: string; text: string; terms: Map<string, number>; length: number };

const stem = (word: string) => (word.length <= 3 ? word : word.endsWith("ies") ? `${word.slice(0, -3)}y` : word.replace(/(?:ing|ed|es|s|e)$/, ""));

export function terms(text: string): string[] {
  // Every page says plan.video, and "plan" would match it.
  return (text.toLowerCase().replace(/plan\.video/g, " ").normalize("NFKD").replace(/\p{M}/gu, "").match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => !STOP.has(word)).map(stem);
}

/** Words people ask with, to the ones the docs use. */
const ASKED_AS: Record<string, string> = {
  mobile: "phone", iphone: "phone", android: "phone", ios: "phone", ipad: "phone", smartphone: "phone",
  twitter: "x", tweet: "x post", insta: "instagram", ig: "instagram", yt: "youtube", fb: "facebook",
  queue: "auto-schedule", subscription: "plan billing", subscribe: "plan", unsubscribe: "cancel plan", pricing: "price", cost: "price",
  subtitle: "caption", login: "sign in", password: "sign in", teammate: "team member", colleague: "team member",
};
const ALSO = new Map(Object.entries(ASKED_AS).map(([word, means]) => [stem(word), terms(means)]));

/** Link targets and icon names would otherwise match words nobody wrote. */
const indexable = (text: string) => text.replace(/\]\([^)]*\)/g, "]").replace(/\b(?:href|icon|color|network|cover)="[^"]*"/g, "");

const docsUrl = (page: string) => (page === HOME ? DOCS_URL : `${DOCS_URL}/${page}`);

export function pagesFrom(sources: Record<string, string>): Map<string, string> {
  const pages = new Map<string, string>();
  for (const [path, text] of Object.entries(sources)) {
    const page = /([^/]+)\.md$/.exec(path)?.[1];
    if (page && !DEVELOPER_PAGES.has(page)) pages.set(page, text.trim());
  }
  return pages;
}

/** One section per ## or ### heading or accordion, plus the page's opening. */
export function sectionsOf(page: string, text: string): Section[] {
  const sections: Section[] = [];
  let parent = "";
  let heading = "";
  let lines: string[] = [];
  let fenced = false;
  const close = () => {
    const body = lines.join("\n").trim();
    if (body) {
      const counts = new Map<string, number>();
      const words = terms(indexable(body));
      for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
      const titled = terms(`${page.replace(/-/g, " ")} ${heading}`);
      for (const word of titled) counts.set(word, (counts.get(word) ?? 0) + TITLE_WEIGHT);
      sections.push({ page, heading, text: body, terms: counts, length: words.length + titled.length * TITLE_WEIGHT });
    }
    lines = [];
  };
  for (const line of text.split("\n")) {
    if (line.startsWith("```")) fenced = !fenced;
    const match = fenced ? null : /^(##|###) (.+)$/.exec(line);
    // Each FAQ-style question stands alone, or a short one drowns in its neighbours.
    const question = fenced ? null : /^\s*<Accordion title="([^"]+)"/.exec(line);
    if (!match && !question) {
      lines.push(line);
      continue;
    }
    close();
    if (question) {
      heading = `${parent ? `${parent} › ` : ""}${question[1]}`;
      lines.push(line);
      continue;
    }
    if (match![1] === "##") parent = match![2].trim();
    heading = match![1] === "##" ? parent : `${parent} › ${match![2].trim()}`;
  }
  close();
  return sections;
}

const clip = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max).replace(/\s+\S*$/, "")}\n\n[…]`);

/** BM25 over every section, best first. */
export function search(sections: Section[], query: string, limit = MAX_RESULTS): Section[] {
  const wanted = [...new Set(terms(query).flatMap((word) => [word, ...(ALSO.get(word) ?? [])]))];
  if (!wanted.length || !sections.length) return [];
  const average = sections.reduce((sum, section) => sum + section.length, 0) / sections.length;
  const idf = new Map(
    wanted.map((word) => {
      const holding = sections.filter((section) => section.terms.has(word)).length;
      return [word, Math.log(1 + (sections.length - holding + 0.5) / (holding + 0.5))];
    }),
  );
  const scored = sections
    .map((section) => {
      let score = 0;
      for (const word of wanted) {
        const count = section.terms.get(word) ?? 0;
        if (count) score += (idf.get(word)! * count * 2.2) / (count + 1.2 * (0.25 + (0.75 * section.length) / average));
      }
      return { section, score };
    })
    .filter((one) => one.score > 0)
    .sort((a, b) => b.score - a.score);
  // Far behind the best match is noise, not a second answer.
  const best = scored[0]?.score ?? 0;
  return scored.filter((one) => one.score >= best * 0.35).slice(0, limit).map((one) => one.section);
}

let index: { pages: Map<string, string>; sections: Section[] } | null = null;

function docs() {
  if (!index) {
    const pages = pagesFrom(SOURCES);
    index = { pages, sections: [...pages].flatMap(([page, text]) => sectionsOf(page, text)) };
  }
  return index;
}

export async function readDocs(args: { query?: string; page?: string }) {
  const { pages, sections } = docs();
  if (args.page) {
    const page = args.page.trim().toLowerCase().replace(/^\/?docs\/?/, "").replace(/\.md$/, "") || HOME;
    const text = pages.get(page);
    if (!text) throw new DapiError("not-found", `There is no docs page named ${args.page}. The pages are: ${[...pages.keys()].join(", ")}.`);
    return { results: [{ page, url: docsUrl(page), section: "", text: clip(text, MAX_PAGE) }] };
  }
  if (!args.query?.trim()) throw new DapiError("invalid-input", "Pass query, to search the docs, or page, to read one page.");
  const results = [];
  let room = MAX_FOUND;
  for (const section of search(sections, args.query)) {
    if (room < 500) break;
    const text = clip(section.text, Math.min(MAX_SECTION, room));
    room -= text.length;
    results.push({ page: section.page, url: docsUrl(section.page), section: section.heading, text });
  }
  return { results, ...(results.length ? {} : { pages: [...pages.keys()] }) };
}
