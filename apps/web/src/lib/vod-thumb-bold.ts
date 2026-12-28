/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// What the built-in thumbnail fills in by itself for a video: its words, from the stream's title, and who and
// what from the game goes behind them.

import { fillTemplate, type TitleFacts } from "@/lib/vod-rules";

import type { Game } from "./vod-thumbnail";

const BREAKS = /\s*(?:\||->|→|\p{Extended_Pictographic}|\p{Regional_Indicator}|\s[-–—]\s|•|·|~|\/\/)\s*/u;
/** A name, a giveaway's "SUB = NO ADS", an address or a chat command. */
const ADVERT = /[@=]|\.(?:com|gg|tv)\b|https?:|(?:^|\s)!\p{L}/iu;
const MOST_LETTERS = 26;

/** The stream's title in a few words: its first short phrase that isn't a name, a command or an advert, else the game. */
export function shortTitle(facts: TitleFacts): string {
  // A command at the end of a phrase goes alone; one that opens it takes the phrase with it.
  const parts = facts.title
    .replace(/\[[^\]]*\]|\([^)]*\)/g, "|")
    .split(BREAKS)
    .map((part) => part.replace(/(\S)(?:\s+!\p{L}\S*)+$/u, "$1").trim());
  const found = parts.find((part) => {
    const words = part.split(/\s+/).length;
    return words >= 2 && words <= 5 && part.length <= MOST_LETTERS && !ADVERT.test(part) && part.toLowerCase() !== facts.channel.toLowerCase() && /\p{L}{2}/u.test(part);
  });
  return found ?? (facts.game.trim() || facts.title.trim());
}

/** A thumbnail's words filled in: `{short}` is the title in a few words, the rest as titles have them. */
export const fillWords = (template: string, facts: TitleFacts): string => fillTemplate(template.replaceAll("{short}", () => shortTitle(facts)), facts);

/** Words on two lines of about the same length, or the one word there is. */
export function inTwo(text: string): string[] {
  const words = text.split(/\s+/);
  if (words.length < 2) return [text];
  let best: string[] = [];
  let least = Infinity;
  for (let at = 1; at < words.length; at++) {
    const lines = [words.slice(0, at).join(" "), words.slice(at).join(" ")];
    const off = Math.abs(lines[0].length - lines[1].length) + (lines[0].length < 3 ? 6 : 0);
    if (off <= least) [best, least] = [lines, off];
  }
  return best;
}

/** A number that's the same for the same text, to choose by. */
export function seedOf(text: string): number {
  let seed = 2166136261;
  for (let at = 0; at < text.length; at++) seed = Math.imul(seed ^ text.charCodeAt(at), 16777619) >>> 0;
  return seed;
}

const POPULAR: Record<Game, readonly string[]> = {
  lol: ["Ahri", "Akali", "Ezreal", "Irelia", "Jhin", "Jinx", "Kai'Sa", "Katarina", "Lee Sin", "Lux", "Miss Fortune", "Thresh", "Yasuo", "Yone", "Zed"],
  valorant: ["Chamber", "Clove", "Cypher", "Jett", "Neon", "Omen", "Phoenix", "Raze", "Reyna", "Sova", "Viper", "Yoru"],
  deadlock: ["Abrams", "Infernus", "Lash", "Mirage", "Seven", "Shiv", "Vindicta", "Wraith", "Yamato"],
};

/** Those of `list` named in `text`, such as "Tristana vs Jhin", as whole words. */
export function namedIn<T extends { name: string }>(text: string, list: readonly T[]): T[] {
  const words = ` ${text.toLowerCase().replace(/[^\p{L}\p{N}']+/gu, " ")} `;
  return list.filter((one) => words.includes(` ${one.name.toLowerCase().replace(/[^\p{L}\p{N}']+/gu, " ")} `));
}

/** The character a video gets when nobody picked one: named in `text`, else a popular one by `seed`. */
export function popularIn<T extends { name: string }>(game: Game, text: string, list: readonly T[], seed: number): T | null {
  const known = list.filter((one) => POPULAR[game].includes(one.name));
  const from = known.length ? known : list;
  return namedIn(text, list)[0] ?? from[seed % from.length] ?? null;
}
