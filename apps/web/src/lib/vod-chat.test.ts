/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { commentsOf, nextChatAt } from "./vod-chat";

const answer = (nodes: unknown[]) => [{ data: { video: { comments: { edges: nodes.map((node) => ({ node })) } } } }];

describe("reading Twitch's chat replay", () => {
  it("keeps who wrote what and when, with emotes as pictures", () => {
    const [message] = commentsOf(
      answer([
        {
          id: "a",
          contentOffsetSeconds: 1495,
          commenter: { displayName: "Ponooch", login: "ponooch" },
          message: {
            userColor: "#ff7f50",
            fragments: [{ text: "BANGG " }, { text: "Kappa", emote: { emoteID: "25" } }],
            userBadges: [{ setID: "", version: "" }, { setID: "subscriber", version: "3" }, { setID: "moderator", version: "1" }],
          },
        },
      ]),
    );
    expect(message).toEqual({
      id: "a",
      t: 1495,
      text: "BANGG Kappa",
      name: "Ponooch",
      color: "#ff7f50",
      badges: [],
      emotes: { Kappa: "https://static-cdn.jtvnw.net/emoticons/v2/25/static/dark/3.0" },
      video: {
        id: "a",
        t: 1495,
        name: "Ponooch",
        login: "ponooch",
        color: "#FF7F50",
        badges: ["subscriber/3", "moderator/1"],
        parts: [{ text: "BANGG " }, { text: "Kappa", emote: "25" }],
      },
    });
  });

  it("leaves out messages Twitch sent without an id or a time, and answers that aren't chat", () => {
    expect(commentsOf(answer([{ contentOffsetSeconds: 3 }, { id: "b" }, { id: "c", contentOffsetSeconds: 4, message: null }])).map((one) => one.id)).toEqual(["c"]);
    expect(commentsOf({ errors: [{ message: "service timeout" }] })).toEqual([]);
    expect(commentsOf(null)).toEqual([]);
  });

  it("reads on from a page's last second, past a second too busy for one page, and over a quiet stretch", () => {
    expect(nextChatAt([{ t: 1495 }, { t: 1513.4 }], 1495)).toBe(1513);
    expect(nextChatAt([{ t: 1500.2 }, { t: 1500.9 }], 1500)).toBe(1501);
    expect(nextChatAt([], 1500)).toBe(1520);
  });
});

