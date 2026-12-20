/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Not in the catalog: the dashboard Assistant reads the docs bundled with the app.

import { z } from "zod";
import { defineTool } from "../tool";

export const readDocs = defineTool({
  name: "read_docs",
  title: "plan.video docs",
  description:
    "Search plan.video's help docs, or read one of their pages. Call this before answering how plan.video works or how to do something in it: features, plans and limits, connecting accounts, each network's rules, failed posts, the editor, Clip Studio, agents. Answer from what it returns, and link the page it came from by its url. With query, returns the sections that match best; with page, the whole page.",
  input: z.object({
    query: z.string().max(200).optional().describe("What to look for, in English words the docs would use, such as \"repeat a post\" or \"TikTok photo posts\"."),
    page: z.string().max(60).optional().describe("A page from an earlier result, such as create-a-post, to read all of it."),
  }),
  output: z.object({
    results: z
      .array(
        z.object({
          page: z.string(),
          url: z.string().describe("Where people read it, to link in the reply."),
          section: z.string().describe("The heading it sits under, or empty for the page's opening."),
          text: z.string().describe("Markdown, with the docs' own tags such as <Note> and <Accordion title>."),
        }),
      )
      .describe("Best match first. Empty when nothing matched."),
    pages: z.array(z.string()).optional().describe("Every page, when nothing matched, to pick one to read."),
  }),
});
