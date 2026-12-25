/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/** Words in capitals side by side. */
const SHOUTED = /(?<![\p{L}\p{N}_@#])\p{Lu}[\p{Lu}'’]+(?:\s+\p{Lu}[\p{Lu}'’]*)*(?![\p{L}\p{N}_])/gu;

/** A title without its shouting: "GOLD gun" reads "Gold gun". Short capitals on their own stay, as they're mostly names: "ACE", "VCT". */
export const calmTitle = (title: string) =>
  title.replace(SHOUTED, (run, at: number) => {
    if (!/\p{Lu}{4}/u.test(run)) return run;
    const calm = run.toLowerCase().replace(/(?<!\p{L})i(?!\p{L})/gu, "I");
    return /(^|[.!?:|"“])\s*$/.test(title.slice(0, at)) ? calm.replace(/\p{Ll}/u, (letter) => letter.toUpperCase()) : calm;
  });
