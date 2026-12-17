/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, test } from "vitest";

import { readDocs, sectionsOf } from "@/lib/docs-search";

describe("read_docs", () => {
  test.each([
    ["how do I repeat a post", "scheduling"],
    ["why did my post fail", "failed-posts"],
    ["how many posts on the free plan", "faq"],
    ["cancel my subscription", "plans-and-billing"],
    ["invite my team", "workspaces"],
    ["change time zone", "preferences"],
    ["is my youtube video a short", "youtube"],
    ["is there a mobile app", "faq"],
    ["can I schedule tweets", "x"],
  ])("finds %s on %s", async (query, page) => {
    expect((await readDocs({ query })).results.slice(0, 2).map((result) => result.page)).toContain(page);
  });

  test("answers an FAQ question on its own", async () => {
    const { results } = await readDocs({ query: "does scheduling hurt my reach" });
    expect(results[0]).toMatchObject({ page: "faq", section: "Posting › Will scheduling hurt my reach?" });
    expect(results[0].text).not.toContain("Which networks");
  });

  test("keeps people away from the developer pages", async () => {
    const { results } = await readDocs({ query: "tiktok developer app client key" });
    expect(results.every((result) => !result.page.endsWith("-app"))).toBe(true);
    await expect(readDocs({ page: "tiktok-app" })).rejects.toThrow(/no docs page/);
  });

  test("reads only the bundled pages", async () => {
    for (const page of ["../../server.env", "/etc/passwd", "__proto__", "constructor"]) {
      await expect(readDocs({ page })).rejects.toThrow(/no docs page/);
    }
  });

  test("reads a whole page, however it's named, and links it", async () => {
    const page = await readDocs({ page: "/docs/Failed-Posts" });
    expect(page.results[0]).toMatchObject({ page: "failed-posts", url: "/docs/failed-posts" });
    expect(page.results[0].text).toContain("## ");
    expect((await readDocs({ page: "introduction" })).results[0].url).toBe("/docs");
  });

  test("lists the pages when nothing matches", async () => {
    const none = await readDocs({ query: "zzzqqq" });
    expect(none.results).toEqual([]);
    expect(none.pages).toContain("scheduling");
  });

  test("splits on headings and questions outside code only", () => {
    const sections = sectionsOf("p", 'Intro\n## One\nText\n```\n## not a heading\n```\n### Sub\nMore\n  <Accordion title="Why?">\n  Because\n  </Accordion>');
    expect(sections.map((section) => section.heading)).toEqual(["", "One", "One › Sub", "One › Why?"]);
    expect(sections[1].text).toContain("## not a heading");
  });
});
