/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Strong words and slurs only: mild ones (damn, hell, crap) stay, so captions still read as said.

/** Hidden wherever they sit in a word: "fucking", "bullshit", "motherfucker". */
const INSIDE = ["fuck", "shit", "cunt", "bitch", "nigger", "nigga", "faggot", "scheisse", "scheiße", "arschloch", "hurensohn", "wichser", "kurwa", "pierdol", "skurwysyn", "vaffanculo", "gilipollas", "godverdomme", "klootzak", "caralho", "siktir", "orospu"];

/** Hidden only as the whole word, since they sit inside harmless ones ("class", "cocktail", "Dickens"). */
const WHOLE = new Set([
  "ass", "asses", "asshole", "assholes", "dumbass", "jackass", "badass", "arse", "arsehole",
  "dick", "dicks", "dickhead", "cock", "cocks", "cocksucker", "pussy", "pussies", "twat", "wanker", "prick", "pricks",
  "bastard", "bastards", "whore", "whores", "slut", "sluts", "fag", "fags", "retard", "retards", "retarded",
  "piss", "pissed", "tit", "tits", "titties",
  "kut", "tering", "tyfus", "hoer", "lul",
  "fick", "ficken", "fotze",
  "puta", "putas", "puto", "putos", "mierda", "joder", "coño", "cabron", "cabrón", "pendejo", "pendeja", "verga",
  "putain", "merde", "connard", "connasse", "salope", "enculé", "encule",
  "porra", "foda", "foder", "fodase", "merda", "buceta", "viado",
  "cazzo", "stronzo", "minchia", "puttana",
  "amk", "piç", "yarrak",
  "chuj", "jebać", "jebac", "pizda",
]);

/** Harmless words that hold an `INSIDE` one. */
const SAFE = new Set(["scunthorpe", "shitake", "cocktail"]);

/** For scripts written without spaces: hidden where they appear, the rest of the run kept. */
const RUNS = ["씨발", "시발", "개새끼", "병신", "他妈的", "傻逼", "操你妈"];

export function isSwear(word: string): boolean {
  const bare = word.toLowerCase().replace(/['’]/g, "");
  if (SAFE.has(bare)) return false;
  return WHOLE.has(bare) || INSIDE.some((part) => bare.includes(part));
}

const mask = (word: string) => word[0] + word.slice(1).replace(/[\p{L}\p{M}]/gu, "*");

/** `text` with each swear word kept to its first letter: "What the fuck?" reads "What the f***?". */
export function hideSwears(text: string): string {
  let out = text.replace(/[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu, (word) => (isSwear(word) ? mask(word) : word));
  for (const run of RUNS) out = out.replaceAll(run, mask(run));
  return out;
}
