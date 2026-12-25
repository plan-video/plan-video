/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Social stickers: a network's logo and the person's name. Each is drawn from its time alone, so the library's
// tiles, the frames that go on the timeline and the still one are the same picture.

import { msg, t } from "@/lib/i18n";

import {
  DARK,
  box,
  brand,
  bump,
  clamp,
  clipped,
  easeBoth,
  easeIn,
  easeOut,
  fillBox,
  ground,
  icon,
  inkOf,
  inkOn,
  logo,
  logos,
  mix,
  networkOf,
  part,
  pointer,
  posed,
  rowWidth,
  shadowed,
  spring,
  tick,
  widthOf,
  write,
  type Context,
  type Font,
  type Ground,
  type LogoLook,
  type Network,
  type Pose,
  type StickerNetwork,
} from "./social-sticker-pen";

export { STICKER_NETWORKS, networkTile, type StickerNetwork } from "./social-sticker-pen";

/** What its button says, before and after it's pressed. */
function ask(networks: Network[]): [string, string] {
  const id = networks.length === 1 ? networks[0]!.id : undefined;
  if (id === "youtube") return [t("Subscribe"), t("Subscribed")];
  if (id === "discord") return [t({ message: "Join", context: "a server" }), t({ message: "Joined", context: "a server" })];
  return [t("Follow"), t("Following")];
}

export const MOST_STICKER_LETTERS = 30;

export type StickerWords = { name: string; networks: StickerNetwork[] };

/** A name as it's typed or saved, without the "@" each sticker decides on. */
export const stickerName = (name: string): string => name.trim().replace(/^@+/, "").slice(0, MOST_STICKER_LETTERS).trim();

export const STICKER_SECONDS = 5;
/** Less than this and there's no time to come in, be read and leave. */
export const LEAST_STICKER_SECONDS = 2.5;
const OUT = 0.5;

/** All of it has come in and nothing is pressed yet: what a tile shows at rest, and a still one always. */
export const STICKER_REST = 1.2;

/** When all of it is there. */
export const stickerLanded = (seconds: number) => ({ from: STICKER_REST, to: seconds - OUT - 0.1 });

type Clock = {
  /** When it's gone: its last frame, so nothing is cut off on the way out. */
  seconds: number;
  /** When it starts to leave. */
  leave: number;
  /** When its button is pressed. */
  press: number;
};

type Drawn = { width: number; height: number; draw(ctx: Context, time: number): void };
type Make = (words: { name: string; networks: Network[]; clock: Clock }, measure: Context) => Drawn;

export type SocialSticker = {
  id: string;
  label: string;
  fonts: Font[];
  make: Make;
  /** The name isn't on it. */
  nameless?: boolean;
};

/** The sticker with these words. Its fonts have to be loaded first, or it's measured and drawn in a fallback. */
export function drawnSticker(sticker: SocialSticker, words: StickerWords, measure: Context, seconds = STICKER_SECONDS): Drawn {
  const leave = seconds - OUT;
  return sticker.make({ name: words.name, networks: words.networks.map(networkOf), clock: { seconds: seconds - 1 / 30, leave, press: Math.max(STICKER_REST + 0.2, leave * 0.5) } }, measure);
}

const INTER: Font = { family: "Inter", weight: 700 };
const INTER_MEDIUM: Font = { family: "Inter", weight: 500 };
const TIGHT: Font = { family: "Inter Tight", weight: 800 };
const TIGHT_MEDIUM: Font = { family: "Inter Tight", weight: 500 };
const FIGTREE: Font = { family: "Figtree", weight: 700 };
const FIGTREE_MEDIUM: Font = { family: "Figtree", weight: 500 };
const GEOLOGICA: Font = { family: "Geologica", weight: 700 };
const MONTSERRAT: Font = { family: "Montserrat", weight: 800 };
const URBANIST: Font = { family: "Urbanist", weight: 700 };
const UNBOUNDED: Font = { family: "Unbounded", weight: 700 };
const ANTON: Font = { family: "Anton", weight: 400 };
const SLANTED: Font = { family: "Barlow Condensed Italic", weight: 800 };
const LILITA: Font = { family: "Lilita One", weight: 400 };
const TITAN: Font = { family: "Titan One", weight: 400 };
const SERIF: Font = { family: "Instrument Serif Italic", weight: 400 };

/** Room round a sticker for its shadow and for coming in from. */
export const PAD = 44;
const WHITE = "#FFFFFF";
const RED = "#F0263C";
const QUIET = "#6B6E78";

/** From nothing to there and back again: `late` after the start, gone `early` after the rest starts to leave. */
const there = (clock: Clock, time: number, late = 0, long = 0.55, early = 0) => easeOut(part(time, late, late + long)) * (1 - easeIn(part(time, clock.leave + early, clock.leave + early + 0.32)));
/** The same with a little life in how it lands. */
const popped = (clock: Clock, time: number, late = 0, early = 0.1, past = 1.2) => spring(part(time, late, late + 0.42), past) * (1 - easeIn(part(time, clock.leave + early, clock.leave + early + 0.32)));

/** Up into place and off again, whole. */
function rise(clock: Clock, time: number, late = 0): Pose {
  const come = part(time, late, late + 0.55);
  const go = easeIn(part(time, clock.leave + 0.05, clock.seconds));
  return { y: (1 - easeOut(come)) * 24 + go * 16, scale: mix(0.94, 1, easeOut(come)), alpha: Math.min(come * 2.4, 1 - go) };
}

const PLAIN_SCRIPTS = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{N}\p{P}\p{S}\p{Zs}]*$/u;
/** Letters that can be drawn apart. Joined scripts and emoji made of several parts stay whole. */
const lettersOf = (words: string): string[] => (PLAIN_SCRIPTS.test(words) ? [...words] : [words]);

const pageOf = (network: Network, name: string) => network.page(name.replace(/\s+/g, ""));

/** The networks by name, in one line. */
const places = (networks: Network[]) => networks.slice(0, 3).map((network) => network.label).join(" · ") + (networks.length > 3 ? ` +${networks.length - 3}` : "");
const where = (networks: Network[], name: string) => (networks.length === 1 ? pageOf(networks[0]!, name) : places(networks));
const invite = (networks: Network[]) => (networks.length === 1 ? t("{action} on {network}", { action: ask(networks)[0], network: networks[0]!.label }) : places(networks));

/** Words and marks straight on the video. */
const onVideo = (ctx: Context, draw: () => void) => shadowed(ctx, 16, 2, 0.66, draw);
/** Something with a ground of its own. */
const lifted = (ctx: Context, draw: () => void) => shadowed(ctx, 24, 8, 0.24, draw);

/** Cut off at an edge it slides out from. */
function behind(ctx: Context, x: number, y: number, width: number, height: number, draw: () => void) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, width, height);
  ctx.clip();
  draw();
  ctx.restore();
}

type PillLook = { on: Ground; font: Font; size: number; logo: LogoLook; logoSize: number; radius?: number; enter: "unfold" | "rise" | "pop" };

/** The logos and the name on one ground. */
const pill = (look: PillLook): Make => ({ name, networks, clock }, measure) => {
  const high = 116;
  const { logoSize } = look;
  const radius = look.radius ?? high / 2;
  const inset = (high - logoSize) / 2;
  const row = rowWidth(networks.length, logoSize, 16);
  const wide = inset + row + 24 + widthOf(measure, name, look.font, look.size) + 44;
  const shut = inset * 2 + row;
  const middle = PAD + high / 2;
  return {
    width: wide + PAD * 2,
    height: high + PAD * 2,
    draw(ctx, time) {
      const lead = networks[0]!;
      const unfolds = look.enter === "unfold";
      const open = unfolds ? easeBoth(part(time, 0.24, 0.8)) * (1 - easeBoth(part(time, clock.leave - 0.1, clock.leave + 0.24))) : 1;
      const now = mix(shut, wide, open);
      const x = PAD + (wide - now) / 2;
      const pose = look.enter === "rise" ? rise(clock, time) : { scale: popped(clock, time, 0, unfolds ? 0.14 : 0.1) };
      posed(ctx, PAD + wide / 2, middle, pose, () => {
        // Glass lets a shadow under it through.
        if (look.on === "glass") ground(ctx, look.on, lead, x, PAD, now, high, radius);
        else lifted(ctx, () => ground(ctx, look.on, lead, x, PAD, now, high, radius));
        logos(ctx, networks, x + inset, middle, logoSize, 16, look.logo === "own" && look.on === "brand" ? { color: lead.on } : look.logo);
        const words = () => write(ctx, name, look.font, look.size, x + inset + row + 24, middle, { color: inkOn(look.on, lead) });
        if (open < 1) clipped(ctx, x, PAD, now - 20, high, radius, () => posed(ctx, x, middle, { alpha: open ** 2 }, words));
        else words();
      });
    },
  };
};

/** A line drawn round the logos and the name. */
const outline: Make = ({ name, networks, clock }, measure) => {
  const [high, logoSize, size] = [116, 60, 52];
  const row = rowWidth(networks.length, logoSize, 16);
  const wide = 34 + row + 22 + widthOf(measure, name, INTER, size) + 44;
  const middle = PAD + high / 2;
  return {
    width: wide + PAD * 2,
    height: high + PAD * 2,
    draw(ctx, time) {
      const round = easeBoth(part(time, 0, 0.8)) * (1 - easeBoth(part(time, clock.leave, clock.leave + 0.42)));
      if (round > 0) {
        const long = 2 * (wide - high) + Math.PI * high;
        onVideo(ctx, () => {
          ctx.save();
          box(ctx, PAD, PAD, wide, high, high / 2);
          if (round < 1) ctx.setLineDash([long * round, long * 2]);
          ctx.lineWidth = 5;
          ctx.lineCap = "round";
          ctx.strokeStyle = WHITE;
          ctx.stroke();
          ctx.restore();
        });
      }
      const up = there(clock, time, 0.3);
      posed(ctx, PAD + wide / 2, middle, { alpha: up, y: (1 - up) * 14 }, () =>
        onVideo(ctx, () => {
          logos(ctx, networks, PAD + 34, middle, logoSize, 16, "own");
          write(ctx, name, INTER, size, PAD + 34 + row + 22, middle, { color: WHITE });
        }),
      );
    },
  };
};

type BareLook = { font: Font; size: number; logo: LogoLook; logoSize: number; caps?: boolean; enter: "slide" | "up" | "letters" | "fade"; alpha?: number };

/** The logos and the name straight on the video. */
const bare = (look: BareLook): Make => ({ name, networks, clock }, measure) => {
  // Not the language's capitals: a name isn't one of its words.
  const said = look.caps ? name.toUpperCase() : name;
  const { font, size, logoSize } = look;
  const high = Math.max(logoSize, size * 1.3);
  const row = rowWidth(networks.length, logoSize, logoSize * 0.24);
  const left = PAD + row + logoSize * 0.3;
  const words = widthOf(measure, said, font, size);
  const letters = lettersOf(said);
  const lefts = letters.map((_, i) => widthOf(measure, letters.slice(0, i).join(""), font, size));
  const step = Math.min(0.035, 0.4 / letters.length);
  const middle = PAD + high / 2;
  return {
    width: left + words + PAD,
    height: high + PAD * 2,
    draw(ctx, time) {
      const { alpha = 1 } = look;
      const name = () => write(ctx, said, font, size, left, middle, { color: WHITE });
      if (look.enter === "fade") {
        const up = easeOut(part(time, 0, 0.7)) * (1 - easeIn(part(time, clock.leave, clock.seconds)));
        return posed(ctx, left, middle, { alpha: up * alpha }, () =>
          onVideo(ctx, () => {
            logos(ctx, networks, PAD, middle, logoSize, logoSize * 0.24, look.logo);
            name();
          }),
        );
      }
      logos(ctx, networks, PAD, middle, logoSize, logoSize * 0.24, look.logo, (i) => ({ scale: popped(clock, time, i * 0.05) }));
      if (look.enter === "letters") {
        letters.forEach((letter, i) => {
          const up = there(clock, time, 0.16 + i * step, 0.45, i * step * 0.4);
          posed(ctx, left, middle, { alpha: up, y: (1 - up) * 26 }, () => onVideo(ctx, () => write(ctx, letter, font, size, left + lefts[i]!, middle, { color: WHITE })));
        });
        return;
      }
      const up = there(clock, time, 0.18, 0.6);
      if (up === 1) return onVideo(ctx, name);
      const at: Pose = look.enter === "slide" ? { x: -(1 - up) * (words * 0.35 + 40), alpha: up } : { y: (1 - up) * high };
      behind(ctx, look.enter === "slide" ? left - 12 : 0, look.enter === "slide" ? 0 : middle - high / 2, left + words + PAD, look.enter === "slide" ? high + PAD * 2 : high, () => posed(ctx, left, middle, at, () => onVideo(ctx, name)));
    },
  };
};

/** The logo on its tile, and a bar that slides out from behind it. */
const slide: Make = ({ name, networks, clock }, measure) => {
  const [logoSize, high, size] = [116, 96, 54];
  const row = rowWidth(networks.length, logoSize, 14);
  const wide = widthOf(measure, name, MONTSERRAT, size) + 68;
  const middle = PAD + logoSize / 2;
  const left = PAD + row + 14;
  return {
    width: left + wide + PAD,
    height: logoSize + PAD * 2,
    draw(ctx, time) {
      const open = there(clock, time, 0.26, 0.6);
      if (open > 0.02) {
        lifted(ctx, () => fillBox(ctx, WHITE, left, middle - high / 2, wide * open, high, 24));
        clipped(ctx, left, middle - high / 2, wide * open, high, 24, () => write(ctx, name, MONTSERRAT, size, left + 34 - (1 - open) * wide * 0.5, middle, { color: DARK }));
      }
      logos(ctx, networks, PAD, middle, logoSize, 14, "tile", (i) => ({ scale: popped(clock, time, i * 0.06, 0.14) }));
    },
  };
};

/** One bar in two halves: the network's colour, then the name on white. */
const split: Make = ({ name, networks, clock }, measure) => {
  const [high, logoSize, size, radius] = [112, 60, 52, 22];
  const row = rowWidth(networks.length, logoSize, 20);
  const first = row + 52;
  const wide = first + widthOf(measure, name, INTER, size) + 72;
  const middle = PAD + high / 2;
  return {
    width: wide + PAD * 2,
    height: high + PAD * 2,
    draw(ctx, time) {
      const lead = networks[0]!;
      const shown = easeBoth(part(time, 0, 0.7)) * (1 - easeBoth(part(time, clock.leave, clock.seconds)));
      if (shown <= 0) return;
      lifted(ctx, () => fillBox(ctx, WHITE, PAD, PAD, wide * shown, high, radius));
      clipped(ctx, PAD, PAD, wide * shown, high, radius, () => {
        fillBox(ctx, WHITE, PAD, PAD, wide, high, 0);
        fillBox(ctx, lead.color, PAD, PAD, first, high, 0);
        logos(ctx, networks, PAD + 26, middle, logoSize, 20, { color: lead.on });
        write(ctx, name, INTER, size, PAD + first + 34, middle, { color: DARK });
      });
    },
  };
};

/** The logo, a line, the name and where to find it. */
const link: Make = ({ name, networks, clock }, measure) => {
  const [logoSize, high, gap] = [96, 120, 20];
  const under = where(networks, name);
  const words = Math.max(widthOf(measure, name, TIGHT, 66), widthOf(measure, under, TIGHT_MEDIUM, 34));
  const row = rowWidth(networks.length, logoSize, gap);
  const line = PAD + row + 28;
  const left = line + 6 + 28;
  const middle = PAD + high / 2;
  return {
    width: left + words + PAD,
    height: high + PAD * 2,
    draw(ctx, time) {
      const tall = high * easeBoth(part(time, 0, 0.4)) * (1 - easeIn(part(time, clock.leave + 0.24, clock.seconds)));
      const out = there(clock, time, 0.22, 0.6);
      const lower = there(clock, time, 0.32, 0.6);
      behind(ctx, 0, 0, line, high + PAD * 2, () => posed(ctx, line, middle, { x: (1 - out) * (row + 40), alpha: out * 2 }, () => onVideo(ctx, () => logos(ctx, networks, PAD, middle, logoSize, gap, "own"))));
      onVideo(ctx, () => fillBox(ctx, WHITE, line, middle - tall / 2, 6, tall, 3));
      behind(ctx, line + 6, 0, words + 34 + PAD, high + PAD * 2, () => {
        posed(ctx, left, middle, { x: -(1 - out) * (words * 0.6 + 40), alpha: out * 2 }, () => onVideo(ctx, () => write(ctx, name, TIGHT, 66, left, middle - 24, { color: WHITE })));
        posed(ctx, left, middle, { x: -(1 - lower) * (words * 0.6 + 40), alpha: Math.min(lower * 2, 0.92) }, () => onVideo(ctx, () => write(ctx, under, TIGHT_MEDIUM, 34, left, middle + 38, { color: WHITE })));
      });
    },
  };
};

/** A white card: what to do, over the name. */
const find: Make = ({ name, networks, clock }, measure) => {
  const [high, tile] = [140, 96];
  const over = networks.length === 1 ? t("Find me on {network}", { network: networks[0]!.label }) : places(networks);
  const words = Math.max(widthOf(measure, name, FIGTREE, 52), widthOf(measure, over, FIGTREE_MEDIUM, 32));
  const row = rowWidth(networks.length, tile, 14);
  const wide = 22 + row + 26 + words + 44;
  const left = PAD + 22 + row + 26;
  const middle = PAD + high / 2;
  return {
    width: wide + PAD * 2,
    height: high + PAD * 2,
    draw(ctx, time) {
      posed(ctx, PAD + wide / 2, middle, rise(clock, time), () => {
        lifted(ctx, () => fillBox(ctx, WHITE, PAD, PAD, wide, high, 38));
        logos(ctx, networks, PAD + 22, middle, tile, 14, "tile", (i) => ({ scale: spring(part(time, 0.12 + i * 0.05, 0.5 + i * 0.05)) }));
        const [first, second] = [easeOut(part(time, 0.18, 0.7)), easeOut(part(time, 0.26, 0.78))];
        posed(ctx, left, middle, { x: (1 - first) * 26, alpha: first }, () => write(ctx, over, FIGTREE_MEDIUM, 32, left, middle - 30, { color: QUIET }));
        posed(ctx, left, middle, { x: (1 - second) * 26, alpha: second }, () => write(ctx, name, FIGTREE, 52, left, middle + 22, { color: DARK }));
      });
    },
  };
};

/** A small label of the network over the name in a box, like a lower third on the news. */
const label: Make = ({ name, networks, clock }, measure) => {
  const [small, high, size] = [60, 104, 60];
  const over = places(networks);
  const logoSize = 32;
  const row = rowWidth(networks.length, logoSize, 14);
  const top = 22 + row + 16 + widthOf(measure, over, INTER, 28) + 26;
  const wide = widthOf(measure, name, INTER, size) + 64;
  const across = Math.max(top, wide);
  return {
    width: across + PAD * 2,
    height: small + high + PAD * 2,
    draw(ctx, time) {
      const lead = networks[0]!;
      const upper = there(clock, time, 0.2, 0.55);
      const lower = there(clock, time, 0, 0.55, 0.08);
      const y = PAD + small;
      if (lower > 0) {
        lifted(ctx, () => fillBox(ctx, WHITE, PAD, y, wide * lower, high, 0));
        behind(ctx, PAD, y, wide * lower, high, () => write(ctx, name, INTER, size, PAD + 32 - (1 - lower) * 60, y + high / 2, { color: DARK }));
      }
      if (upper > 0)
        behind(ctx, PAD, PAD, top, small, () =>
          posed(ctx, PAD, y, { y: (1 - upper) * small }, () => {
            fillBox(ctx, lead.color, PAD, PAD, top, small, 0);
            logos(ctx, networks, PAD + 22, PAD + small / 2, logoSize, 14, { color: lead.on });
            write(ctx, over, INTER, 28, PAD + 22 + row + 16, PAD + small / 2, { color: lead.on });
          }),
        );
    },
  };
};

/** The name with a line of the network's colour drawn under it. */
const underline: Make = ({ name, networks, clock }, measure) => {
  const [size, logoSize] = [76, 76];
  const row = rowWidth(networks.length, logoSize, 18);
  const words = widthOf(measure, name, URBANIST, size);
  const left = PAD + row + 24;
  const middle = PAD + 46;
  const y = PAD + 104;
  return {
    width: left + words + PAD,
    height: 116 + PAD * 2,
    draw(ctx, time) {
      const lead = networks[0]!;
      const up = there(clock, time, 0.1, 0.55);
      posed(ctx, left, middle, { alpha: up, y: (1 - up) * 22 }, () => onVideo(ctx, () => {
        logos(ctx, networks, PAD, middle, logoSize, 18, "own");
        write(ctx, name, URBANIST, size, left, middle, { color: WHITE });
      }));
      const long = left + words - PAD;
      const drawn = easeBoth(part(time, 0.35, 0.95));
      const gone = easeBoth(part(time, clock.leave, clock.leave + 0.35));
      if (drawn > gone) onVideo(ctx, () => fillBox(ctx, lead.alone, PAD + long * gone, y, long * (drawn - gone), 9, 4.5));
    },
  };
};

/** The name on a box of the network's colour, swept in. */
const swept: Make = ({ name, networks, clock }, measure) => {
  const [high, size, logoSize] = [104, 62, 92];
  const row = rowWidth(networks.length, logoSize, 18);
  const left = PAD + row + 26;
  const wide = widthOf(measure, name, TIGHT, size) + 48;
  const middle = PAD + high / 2;
  return {
    width: left + wide + PAD,
    height: high + PAD * 2,
    draw(ctx, time) {
      const lead = networks[0]!;
      const from = easeBoth(part(time, clock.leave, clock.leave + 0.4));
      const to = easeBoth(part(time, 0.15, 0.7));
      if (to > from) {
        behind(ctx, left + wide * from, 0, wide * (to - from), high + PAD * 2, () => {
          brand(ctx, lead, left, PAD, wide, high, 14);
          write(ctx, name, TIGHT, size, left + 24, middle, { color: lead.on });
        });
      }
      onVideo(ctx, () => logos(ctx, networks, PAD, middle, logoSize, 18, "own", (i) => ({ scale: popped(clock, time, i * 0.05) })));
    },
  };
};

function lean(ctx: Context, x: number, y: number, width: number, height: number, slant: number) {
  ctx.beginPath();
  ctx.moveTo(x + slant, y);
  ctx.lineTo(x + slant + width, y);
  ctx.lineTo(x + width, y + height);
  ctx.lineTo(x, y + height);
  ctx.closePath();
}

/** Slanted slabs, like a match's scoreboard. */
const slant: Make = ({ name, networks, clock }, measure) => {
  const [high, tilt, logoSize] = [112, 24, 66];
  const shout = name.toUpperCase();
  const row = rowWidth(networks.length, logoSize, 22);
  const front = row + 64;
  const wide = widthOf(measure, shout, SLANTED, 86) + 78;
  const nameX = PAD + front + 8;
  const tail = nameX + wide + 8;
  return {
    width: tail + 18 + tilt + PAD,
    height: high + PAD * 2,
    draw(ctx, time) {
      const lead = networks[0]!;
      const cy = PAD + high / 2;
      const slab = (x: number, width: number, shown: number, color: string, draw?: () => void) => {
        if (shown <= 0) return;
        lean(ctx, x, PAD, width * shown, high, tilt);
        ctx.fillStyle = inkOf(ctx, color, x, PAD, width, high);
        ctx.fill();
        if (!draw) return;
        ctx.save();
        ctx.clip();
        draw();
        ctx.restore();
      };
      slab(PAD, front, there(clock, time, 0, 0.45, 0.14), lead.color, () => logos(ctx, networks, PAD + (front + tilt - row) / 2, cy, logoSize, 22, { color: lead.on }));
      const main = there(clock, time, 0.14, 0.5, 0.08);
      slab(nameX, wide, main, WHITE, () => write(ctx, shout, SLANTED, 86, nameX + 46 - (1 - main) * 120, cy, { color: DARK }));
      slab(tail, 18, there(clock, time, 0.34, 0.4), lead.color);
    },
  };
};

/** Fat outlined letters that pop in one after another. */
const pop: Make = ({ name, networks, clock }, measure) => {
  const [size, logoSize, line] = [100, 100, 11];
  const letters = lettersOf(name);
  const lefts = letters.map((_, i) => widthOf(measure, letters.slice(0, i).join(""), LILITA, size));
  const widths = letters.map((letter) => widthOf(measure, letter, LILITA, size));
  const row = rowWidth(networks.length, logoSize, 26);
  const left = PAD + row + 28;
  const middle = PAD + 66;
  const step = Math.min(0.04, 0.45 / letters.length);
  return {
    width: left + widthOf(measure, name, LILITA, size) + PAD,
    height: 132 + PAD * 2,
    draw(ctx, time) {
      // The outlines first, so none covers its neighbour's letter.
      for (const filled of [false, true]) {
        if (!filled) logos(ctx, networks, PAD, middle, logoSize, 26, { color: DARK, outline: { color: DARK, width: line } }, (i) => ({ scale: popped(clock, time, i * 0.05) }));
        else logos(ctx, networks, PAD, middle, logoSize, 26, "own", (i) => ({ scale: popped(clock, time, i * 0.05) }));
        letters.forEach((letter, i) => {
          const x = left + lefts[i]!;
          posed(ctx, x + widths[i]! / 2, middle, { scale: popped(clock, time, 0.12 + i * step, i * step * 0.4, 1.8) }, () =>
            write(ctx, letter, LILITA, size, x, middle, filled ? { color: WHITE } : { color: DARK, outline: { color: DARK, width: line } }),
          );
        });
      }
    },
  };
};

/** Cut out with a white edge, like one peeled off a sheet. */
const cutout: Make = ({ name, networks, clock }, measure) => {
  const [size, logoSize, line] = [88, 100, 15];
  const row = rowWidth(networks.length, logoSize, 26);
  const wide = row + 24 + widthOf(measure, name, TITAN, size);
  const tilt = 2;
  const high = 132 + wide * Math.sin((tilt * Math.PI) / 180);
  const middle = PAD + high / 2;
  const left = PAD + 8 + row + 24;
  return {
    width: wide + 16 + PAD * 2,
    height: high + PAD * 2,
    draw(ctx, time) {
      const come = part(time, 0, 0.36);
      const go = easeIn(part(time, clock.leave + 0.1, clock.seconds));
      const lead = networks[0]!;
      posed(ctx, PAD + 8 + wide / 2, middle, { scale: mix(0.86, 1, spring(come, 0.8)) * (1 - go * 0.1), rotate: -tilt, alpha: Math.min(come * 3, 1 - go) }, () => {
        lifted(ctx, () => {
          logos(ctx, networks, PAD + 8, middle, logoSize, 26, { color: WHITE, outline: { color: WHITE, width: line } });
          write(ctx, name, TITAN, size, left, middle, { color: WHITE, outline: { color: WHITE, width: line } });
        });
        logos(ctx, networks, PAD + 8, middle, logoSize, 26, "paper");
        write(ctx, name, TITAN, size, left, middle, { color: lead.deep });
      });
    },
  };
};

/** The name typed out, straight on the video. */
const typed: Make = ({ name, networks, clock }, measure) => {
  const [size, logoSize] = [64, 68];
  const letters = lettersOf(name);
  const row = rowWidth(networks.length, logoSize, 16);
  const left = PAD + row + 24;
  const words = widthOf(measure, name, INTER, size);
  const middle = PAD + 42;
  return {
    width: left + words + 16 + PAD,
    height: 84 + PAD * 2,
    draw(ctx, time) {
      const count = Math.round((part(time, 0.35, 1) - part(time, clock.leave - 0.1, clock.leave + 0.28)) * letters.length);
      const now = letters.slice(0, Math.max(0, count)).join("");
      const caret = part(time, 0.2, 0.3) * (1 - part(time, clock.leave + 0.26, clock.leave + 0.36));
      const typing = time < 1.05 || time > clock.leave - 0.1;
      onVideo(ctx, () => {
        logos(ctx, networks, PAD, middle, logoSize, 16, "own", (i) => ({ scale: popped(clock, time, i * 0.05, 0.14) }));
        write(ctx, now, INTER, size, left, middle, { color: WHITE });
        if (caret > 0 && (typing || time % 1 < 0.55)) fillBox(ctx, WHITE, left + widthOf(ctx, now, INTER, size) + 7, middle - 33, 5, 66, 2.5);
      });
    },
  };
};

/** A page's address typed into a browser's bar. */
const address: Make = ({ name, networks, clock }, measure) => {
  const [high, size, logoSize] = [104, 44, 56];
  const page = networks.length === 1 ? pageOf(networks[0]!, name) : `@${name}`;
  const letters = lettersOf(page);
  const row = rowWidth(networks.length, logoSize, 14);
  const wide = 34 + row + 22 + widthOf(measure, page, INTER_MEDIUM, size) + 30 + 34 + 38;
  const middle = PAD + high / 2;
  return {
    width: wide + PAD * 2,
    height: high + PAD * 2,
    draw(ctx, time) {
      const now = letters.slice(0, Math.round(part(time, 0.3, 1.05) * letters.length)).join("");
      posed(ctx, PAD + wide / 2, middle, rise(clock, time), () => {
        lifted(ctx, () => fillBox(ctx, WHITE, PAD, PAD, wide, high, 30));
        logos(ctx, networks, PAD + 34, middle, logoSize, 14, "paper");
        const left = PAD + 34 + row + 22;
        write(ctx, now, INTER_MEDIUM, size, left, middle, { color: DARK });
        if (time < 1.1) fillBox(ctx, DARK, left + widthOf(ctx, now, INTER_MEDIUM, size) + 5, middle - 25, 4, 50, 2);
        icon(ctx, "lock", PAD + wide - 38 - 17, middle, 34, "#A4A7B0");
      });
    },
  };
};

/** The name typed into a search bar. */
const search: Make = ({ name, networks, clock }, measure) => {
  const [high, size, logoSize, go] = [116, 50, 56, 84];
  const letters = lettersOf(name);
  const row = rowWidth(networks.length, logoSize, 14);
  const wide = Math.max(540, 36 + row + 22 + widthOf(measure, name, FIGTREE_MEDIUM, size) + 40 + go + 16);
  const middle = PAD + high / 2;
  const goX = PAD + wide - 16 - go / 2;
  return {
    width: wide + PAD * 2,
    height: high + PAD * 2 + 20,
    draw(ctx, time) {
      const lead = networks[0]!;
      const now = letters.slice(0, Math.round(part(time, 0.35, 1.05) * letters.length)).join("");
      posed(ctx, PAD + wide / 2, middle, rise(clock, time), () => {
        lifted(ctx, () => fillBox(ctx, WHITE, PAD, PAD, wide, high, high / 2));
        logos(ctx, networks, PAD + 36, middle, logoSize, 14, "paper");
        const left = PAD + 36 + row + 22;
        write(ctx, now, FIGTREE_MEDIUM, size, left, middle, { color: DARK });
        if (time < 1.1) fillBox(ctx, DARK, left + widthOf(ctx, now, FIGTREE_MEDIUM, size) + 5, middle - 28, 4, 56, 2);
        posed(ctx, goX, middle, { scale: 1 - 0.12 * bump(time, clock.press - 0.06, clock.press + 0.2) }, () => {
          fillBox(ctx, lead.color, goX - go / 2, middle - go / 2, go, go, go / 2);
          ctx.beginPath();
          ctx.arc(goX - 4, middle - 4, 14, 0, Math.PI * 2);
          ctx.moveTo(goX + 7, middle + 7);
          ctx.lineTo(goX + 18, middle + 18);
          ctx.lineWidth = 6.5;
          ctx.lineCap = "round";
          ctx.strokeStyle = lead.on;
          ctx.stroke();
        });
      });
      pointer(ctx, time, clock.press, goX + 6, middle + 14);
    },
  };
};

/** The words on a button that changes when it's pressed, one giving way to the other. */
function buttonWords(ctx: Context, networks: Network[], pressed: number, font: Font, size: number, cx: number, cy: number, inks: [string, string]) {
  const [before, after] = ask(networks);
  posed(ctx, cx, cy, { alpha: 1 - pressed * 2 }, () => write(ctx, before, font, size, cx, cy, { color: inks[0], align: "center" }));
  posed(ctx, cx, cy, { alpha: pressed * 2 - 1 }, () => write(ctx, after, font, size, cx, cy, { color: inks[1], align: "center" }));
}

const askWidth = (measure: Context, networks: Network[], font: Font, size: number) => Math.max(...ask(networks).map((words) => widthOf(measure, words, font, size)));

/** The logo, the name and a button that gets pressed. */
const follow = (on: "dark" | "white" | "brand"): Make => ({ name, networks, clock }, measure) => {
  const [high, logoSize, size] = [124, 84, 48];
  const row = rowWidth(networks.length, logoSize, 12);
  const button = askWidth(measure, networks, INTER, 36) + 72;
  const wide = 20 + row + 24 + widthOf(measure, name, INTER, size) + 36 + button + 22;
  const middle = PAD + high / 2;
  const buttonX = PAD + wide - 22 - button;
  return {
    width: wide + PAD * 2,
    height: high + PAD * 2 + 16,
    draw(ctx, time) {
      const lead = networks[0]!;
      const pressed = part(time, clock.press, clock.press + 0.16);
      const [fill, words] = on === "white" ? [lead.color, lead.on] : [WHITE, DARK];
      const [fillAfter, wordsAfter] = on === "white" ? ["#E9EAED", DARK] : on === "dark" ? ["#34363C", WHITE] : ["rgba(0,0,0,0.26)", WHITE];
      posed(ctx, PAD + wide / 2, middle, rise(clock, time), () => {
        lifted(ctx, () => ground(ctx, on, lead, PAD, PAD, wide, high, high / 2));
        logos(ctx, networks, PAD + 20, middle, logoSize, 12, on === "brand" ? { color: lead.on } : "disc", on === "brand" ? () => ({ scale: 0.72 }) : undefined);
        write(ctx, name, INTER, size, PAD + 20 + row + 24, middle, { color: inkOn(on, lead) });
        posed(ctx, buttonX + button / 2, middle, { scale: 1 - 0.07 * bump(time, clock.press - 0.06, clock.press + 0.2) }, () => {
          fillBox(ctx, pressed > 0.5 ? fillAfter : fill, buttonX, middle - 39, button, 78, 39);
          buttonWords(ctx, networks, pressed, INTER, 36, buttonX + button / 2, middle, [words, wordsAfter]);
        });
      });
      pointer(ctx, time, clock.press, buttonX + button * 0.64, middle + 16);
    },
  };
};

/** Only the button. Pressed, it says so, with a ring going out from it. */
const button: Make = ({ networks, clock }, measure) => {
  const [side, high, size, logoSize] = [70, 124, 52, 60];
  const row = rowWidth(networks.length, logoSize, 14);
  const [before, after] = ask(networks).map((words) => widthOf(measure, words, INTER, size)) as [number, number];
  const wide = 42 + row + 24 + Math.max(before, after) + 50;
  const middle = side + high / 2;
  const cx = side + wide / 2;
  return {
    width: wide + side * 2,
    height: high + side * 2,
    draw(ctx, time) {
      const lead = networks[0]!;
      const pressed = part(time, clock.press, clock.press + 0.16);
      // As wide as what it says.
      const words = mix(before, after, easeBoth(pressed));
      const now = 42 + row + 24 + words + 50;
      const x = cx - now / 2;
      const age = part(time, clock.press + 0.04, clock.press + 0.6);
      if (age > 0 && age < 1) {
        const out = easeOut(age) * 24;
        posed(ctx, cx, middle, { alpha: 1 - age }, () => {
          box(ctx, x - out, side - out, now + out * 2, high + out * 2, high);
          ctx.lineWidth = 7 * (1 - age) + 1;
          ctx.strokeStyle = inkOf(ctx, lead.alone, side, side, wide, high);
          ctx.stroke();
        });
      }
      posed(ctx, cx, middle, { scale: popped(clock, time) * (1 - 0.07 * bump(time, clock.press - 0.08, clock.press + 0.2)) }, () => {
        lifted(ctx, () => brand(ctx, lead, x, side, now, high, high / 2));
        logos(ctx, networks, x + 42, middle, logoSize, 14, { color: lead.on });
        buttonWords(ctx, networks, pressed, INTER, size, x + 42 + row + 24 + words / 2, middle, [lead.on, lead.on]);
      });
      pointer(ctx, time, clock.press, cx + wide * 0.28, middle + 24);
    },
  };
};

/** Rings from its top, dying down. */
const ring = (time: number, from: number) => Math.sin((time - from) * 26) * 20 * (1 - part(time, from, from + 0.9)) * (time > from ? 1 : 0);

/** A button, then the bell beside it. */
const bell: Make = ({ networks, clock }, measure) => {
  const [high, size] = [112, 48];
  const words = askWidth(measure, networks, FIGTREE, size);
  const wide = words + 92;
  const middle = PAD + high / 2;
  const bellX = PAD + wide + 18 + high / 2;
  return {
    width: wide + 18 + high + PAD * 2,
    height: high + PAD * 2 + 16,
    draw(ctx, time) {
      const lead = networks[0]!;
      const [first, second] = [clock.press - 0.35, clock.press + 0.45];
      const pressed = part(time, first, first + 0.16);
      const rung = part(time, second, second + 0.12);
      posed(ctx, PAD + wide / 2, middle, { scale: popped(clock, time) * (1 - 0.07 * bump(time, first - 0.08, first + 0.2)) }, () => {
        lifted(ctx, () => (pressed > 0.5 ? fillBox(ctx, WHITE, PAD, PAD, wide, high, high / 2) : brand(ctx, lead, PAD, PAD, wide, high, high / 2)));
        buttonWords(ctx, networks, pressed, FIGTREE, size, PAD + wide / 2, middle, [lead.on, DARK]);
      });
      posed(ctx, bellX, middle, { scale: popped(clock, time, 0.12) * (1 - 0.1 * bump(time, second - 0.08, second + 0.2)) }, () => {
        lifted(ctx, () => (rung > 0.5 ? brand(ctx, lead, bellX - high / 2, PAD, high, high, high / 2) : fillBox(ctx, WHITE, bellX - high / 2, PAD, high, high, high / 2)));
        ctx.save();
        ctx.translate(bellX, middle - 26);
        ctx.rotate((ring(time, second) * Math.PI) / 180);
        icon(ctx, "bell", 0, 26, 56, rung > 0.5 ? lead.on : DARK);
        ctx.restore();
      });
      pointer(ctx, time, first, PAD + wide * 0.7, middle + 20);
    },
  };
};

/** Like, follow and the bell, each filling in when it's pressed. */
const trio: Make = ({ networks, clock }) => {
  const [size, gap] = [128, 26];
  const middle = PAD + size / 2;
  const wide = rowWidth(3, size, gap);
  return {
    width: wide + PAD * 2,
    height: size + PAD * 2,
    draw(ctx, time) {
      const lead = networks[0]!;
      (["thumb", "heart", "bell"] as const).forEach((name, i) => {
        const cx = PAD + size / 2 + i * (size + gap);
        const press = clock.press - 0.4 + i * 0.4;
        const pressed = part(time, press, press + 0.24);
        posed(ctx, cx, middle, { scale: popped(clock, time, i * 0.08, i * 0.05) * (1 + 0.1 * bump(time, press - 0.02, press + 0.3)) }, () => {
          lifted(ctx, () => fillBox(ctx, WHITE, cx - size / 2, PAD, size, size, size / 2));
          if (pressed > 0) posed(ctx, cx, middle, { scale: easeOut(pressed) }, () => fillBox(ctx, lead.color, cx - size / 2, PAD, size, size, size / 2));
          posed(ctx, cx, middle, { rotate: name === "bell" ? ring(time, press) : name === "thumb" ? -14 * bump(time, press, press + 0.4) : 0 }, () => icon(ctx, name, cx, name === "heart" ? middle + 3 : middle, 62, pressed > 0.3 ? lead.on : DARK));
        });
      });
    },
  };
};

/** A picture with a plus on it that turns into a tick, the name under it. */
const plus: Make = ({ name, networks, clock }, measure) => {
  const [size, badge, text, gap] = [152, 56, 46, 30];
  const row = rowWidth(networks.length, size, gap);
  const across = Math.max(row, widthOf(measure, name, INTER, text));
  const cx = PAD + across / 2;
  const middle = PAD + size / 2;
  const below = PAD + size + 62;
  return {
    width: across + PAD * 2,
    height: size + 62 + 24 + PAD * 2,
    draw(ctx, time) {
      networks.forEach((network, i) => {
        const x = cx - row / 2 + size / 2 + i * (size + gap);
        const press = clock.press + i * 0.12;
        const pressed = part(time, press, press + 0.22);
        posed(ctx, x, middle, { scale: popped(clock, time, i * 0.06) }, () => {
          lifted(ctx, () => fillBox(ctx, WHITE, x - size / 2, PAD, size, size, size / 2));
          logo(ctx, network, x, middle, size - 14, "disc");
        });
        const y = PAD + size - 4;
        posed(ctx, x, y, { scale: popped(clock, time, 0.3 + i * 0.06, 0) * (1 + 0.16 * bump(time, press, press + 0.3)) }, () => {
          fillBox(ctx, WHITE, x - badge / 2 - 5, y - badge / 2 - 5, badge + 10, badge + 10, badge);
          fillBox(ctx, pressed > 0.5 ? "#16A34A" : "#FE2C55", x - badge / 2, y - badge / 2, badge, badge, badge / 2);
          if (pressed > 0.5) tick(ctx, x, y, 28, WHITE, easeOut(part(time, press + 0.1, press + 0.36)));
          else posed(ctx, x, y, { rotate: pressed * 180, scale: 1 - pressed }, () => icon(ctx, "plus", x, y, 34, WHITE));
        });
      });
      const up = there(clock, time, 0.24);
      posed(ctx, cx, below, { alpha: up, y: (1 - up) * 18 }, () => onVideo(ctx, () => write(ctx, name, INTER, text, cx, below, { color: WHITE, align: "center" })));
    },
  };
};

/** Where the links are. */
const bio: Make = ({ clock }, measure) => {
  const [high, size] = [112, 50];
  const words = t("Link in bio");
  const wide = 40 + 48 + 22 + widthOf(measure, words, INTER, size) + 48;
  const middle = PAD + high / 2;
  return {
    width: wide + PAD * 2,
    height: high + PAD * 2,
    draw(ctx, time) {
      const nudge = 1 + 0.05 * (bump(time, clock.press, clock.press + 0.4) + bump(time, clock.press + 0.5, clock.press + 0.9));
      posed(ctx, PAD + wide / 2, middle, { scale: popped(clock, time) * nudge }, () => {
        lifted(ctx, () => fillBox(ctx, WHITE, PAD, PAD, wide, high, high / 2));
        icon(ctx, "link", PAD + 40 + 24, middle, 48, "#2563EB");
        write(ctx, words, INTER, size, PAD + 40 + 48 + 22, middle, { color: DARK });
      });
    },
  };
};

/** A phone's notification dropping in. */
const notice: Make = ({ name, networks, clock }, measure) => {
  const [high, size] = [148, 100];
  const line = invite(networks);
  const now = t("now");
  const row = rowWidth(networks.length, size, 12);
  const words = Math.max(widthOf(measure, name, FIGTREE, 42) + 40 + widthOf(measure, now, FIGTREE_MEDIUM, 28), widthOf(measure, line, FIGTREE_MEDIUM, 36));
  const wide = Math.max(600, 24 + row + 26 + words + 36);
  const left = PAD + 24 + row + 26;
  const middle = PAD + high / 2;
  return {
    width: wide + PAD * 2,
    height: high + PAD * 2,
    draw(ctx, time) {
      const come = part(time, 0, 0.6);
      const go = easeIn(part(time, clock.leave + 0.05, clock.seconds));
      posed(ctx, PAD + wide / 2, middle, { y: -(1 - spring(come, 0.9)) * 36 - go * 30, alpha: Math.min(come * 3, 1 - go), scale: mix(0.92, 1, easeOut(come)) }, () => {
        lifted(ctx, () => fillBox(ctx, "#F6F6F8", PAD, PAD, wide, high, 42));
        logos(ctx, networks, PAD + 24, middle, size, 12, "tile");
        write(ctx, name, FIGTREE, 42, left, middle - 24, { color: DARK });
        write(ctx, line, FIGTREE_MEDIUM, 36, left, middle + 28, { color: QUIET });
        write(ctx, now, FIGTREE_MEDIUM, 28, PAD + wide - 34 - widthOf(ctx, now, FIGTREE_MEDIUM, 28), middle - 25, { color: "#9A9CA5" });
      });
    },
  };
};

/** The logo says the name, after a moment of typing. */
const bubble: Make = ({ name, networks, clock }, measure) => {
  const [logoSize, high, size] = [104, 112, 54];
  const row = rowWidth(networks.length, logoSize, 12);
  const wide = widthOf(measure, name, FIGTREE, size) + 80;
  const left = PAD + row + 26;
  const middle = PAD + high / 2;
  return {
    width: left + wide + PAD,
    height: high + PAD * 2,
    draw(ctx, time) {
      const said = easeOut(part(time, 0.68, 1.05));
      const now = mix(144, wide, said);
      posed(ctx, left, PAD + high, { scale: popped(clock, time, 0.18, 0, 0.7) }, () => {
        lifted(ctx, () => {
          ctx.beginPath();
          ctx.roundRect(left, PAD, now, high, [44, 44, 44, 12]);
          ctx.fillStyle = WHITE;
          ctx.fill();
        });
        if (said <= 0)
          for (let i = 0; i < 3; i++) {
            ctx.beginPath();
            ctx.arc(left + 40 + i * 32, middle - 8 * Math.max(0, Math.sin(time * 14 - i * 0.9)), 9.5, 0, Math.PI * 2);
            ctx.fillStyle = "#B4B6BE";
            ctx.fill();
          }
        else clipped(ctx, left, PAD, now, high, 44, () => posed(ctx, left + 40, middle, { alpha: said, x: (1 - said) * -16 }, () => write(ctx, name, FIGTREE, size, left + 40, middle, { color: DARK })));
      });
      logos(ctx, networks, PAD, PAD + high - logoSize / 2, logoSize, 12, "disc", (i) => ({ scale: popped(clock, time, i * 0.05, 0.14) }));
    },
  };
};

/** A picture with their first letter, and the network in its corner. */
function portrait(ctx: Context, network: Network, name: string, cx: number, cy: number, size: number, paper: string) {
  const first = lettersOf(name)[0] ?? "";
  brand(ctx, network, cx - size / 2, cy - size / 2, size, size, size / 2);
  if (first.length <= 2) write(ctx, first.toUpperCase(), FIGTREE, size * 0.46, cx, cy, { color: network.on, align: "center" });
  const small = size * 0.4;
  const [x, y] = [cx + size * 0.36, cy + size * 0.36];
  fillBox(ctx, paper, x - small / 2 - 5, y - small / 2 - 5, small + 10, small + 10, small);
  logo(ctx, network, x, y, small, "disc");
}

/** An account as a network suggests one, with its button. */
const suggested = (on: "white" | "dark"): Make => ({ name, networks, clock }, measure) => {
  const [high, size] = [152, 104];
  const under = networks.length === 1 ? `@${name.replace(/\s+/g, "")}` : places(networks);
  const words = Math.max(widthOf(measure, name, FIGTREE, 46), widthOf(measure, under, FIGTREE_MEDIUM, 34));
  const button = askWidth(measure, networks, FIGTREE, 36) + 68;
  const wide = 26 + size + 32 + words + 44 + button + 28;
  const left = PAD + 26 + size + 32;
  const middle = PAD + high / 2;
  const buttonX = PAD + wide - 28 - button;
  return {
    width: wide + PAD * 2,
    height: high + PAD * 2,
    draw(ctx, time) {
      const lead = networks[0]!;
      const pressed = part(time, clock.press, clock.press + 0.16);
      const paper = on === "white" ? WHITE : "#141518";
      posed(ctx, PAD + wide / 2, middle, rise(clock, time), () => {
        lifted(ctx, () => ground(ctx, on, lead, PAD, PAD, wide, high, 40));
        portrait(ctx, lead, name, PAD + 26 + size / 2, middle, size, paper);
        write(ctx, name, FIGTREE, 46, left, middle - 23, { color: inkOn(on, lead) });
        write(ctx, under, FIGTREE_MEDIUM, 34, left, middle + 28, { color: on === "white" ? QUIET : "#9EA1AB" });
        posed(ctx, buttonX + button / 2, middle, { scale: 1 - 0.07 * bump(time, clock.press - 0.06, clock.press + 0.2) }, () => {
          const [fill, ink] = on === "white" ? [DARK, WHITE] : [WHITE, DARK];
          fillBox(ctx, pressed > 0.5 ? (on === "white" ? "#E9EAED" : "#34363C") : fill, buttonX, middle - 38, button, 76, 38);
          buttonWords(ctx, networks, pressed, FIGTREE, 36, buttonX + button / 2, middle, [ink, on === "white" ? DARK : WHITE]);
        });
      });
      pointer(ctx, time, clock.press, buttonX + button * 0.64, middle + 14);
    },
  };
};

/** A profile: the picture, the name, where it is and a wide button. */
const profile: Make = ({ name, networks, clock }, measure) => {
  const [size, button] = [140, 84];
  const under = where(networks, name);
  const wide = Math.max(440, widthOf(measure, name, FIGTREE, 54) + 80, widthOf(measure, under, FIGTREE_MEDIUM, 32) + 80, askWidth(measure, networks, FIGTREE, 38) + 140);
  const high = 40 + size + 156 + button + 28;
  const cx = PAD + wide / 2;
  const top = PAD + 40 + size;
  const buttonY = PAD + high - 28 - button;
  return {
    width: wide + PAD * 2,
    height: high + PAD * 2,
    draw(ctx, time) {
      const lead = networks[0]!;
      const pressed = part(time, clock.press, clock.press + 0.16);
      posed(ctx, cx, PAD + high / 2, rise(clock, time), () => {
        lifted(ctx, () => fillBox(ctx, WHITE, PAD, PAD, wide, high, 48));
        posed(ctx, cx, PAD + 40 + size / 2, { scale: spring(part(time, 0.1, 0.52)) }, () => portrait(ctx, lead, name, cx, PAD + 40 + size / 2, size, WHITE));
        write(ctx, name, FIGTREE, 54, cx, top + 58, { color: DARK, align: "center" });
        write(ctx, under, FIGTREE_MEDIUM, 32, cx, top + 110, { color: QUIET, align: "center" });
        posed(ctx, cx, buttonY + button / 2, { scale: 1 - 0.04 * bump(time, clock.press - 0.06, clock.press + 0.2) }, () => {
          if (pressed > 0.5) fillBox(ctx, "#E9EAED", PAD + 28, buttonY, wide - 56, button, 28);
          else fillBox(ctx, lead.color, PAD + 28, buttonY, wide - 56, button, 28);
          buttonWords(ctx, networks, pressed, FIGTREE, 38, cx, buttonY + button / 2, [lead.on, DARK]);
        });
      });
      pointer(ctx, time, clock.press, cx + 90, buttonY + button / 2 + 10);
    },
  };
};

/** On air: a red LIVE with its dot pulsing, then the name. */
const live: Make = ({ name, networks, clock }, measure) => {
  const [high, size, logoSize] = [112, 50, 60];
  const said = t("LIVE");
  const tag = 26 + 20 + 14 + widthOf(measure, said, INTER, 38) + 28;
  const row = rowWidth(networks.length, logoSize, 16);
  const wide = 18 + tag + 26 + row + 20 + widthOf(measure, name, INTER, size) + 42;
  const middle = PAD + high / 2;
  const left = PAD + 18 + tag + 26;
  return {
    width: wide + PAD * 2,
    height: high + PAD * 2,
    draw(ctx, time) {
      const lead = networks[0]!;
      posed(ctx, PAD + wide / 2, middle, rise(clock, time), () => {
        lifted(ctx, () => ground(ctx, "dark", lead, PAD, PAD, wide, high, 32));
        fillBox(ctx, RED, PAD + 18, PAD + 18, tag, high - 36, 18);
        const dot = PAD + 18 + 26 + 10;
        const pulse = (Math.max(0, time - STICKER_REST) % 1.2) / 1.2;
        const disc = (radius: number, alpha: number) => {
          ctx.beginPath();
          ctx.arc(dot, middle, radius, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255,255,255,${alpha})`;
          ctx.fill();
        };
        disc(10 + easeOut(pulse) * 9, 0.45 * (1 - pulse) * clamp(pulse * 8));
        disc(10, 1);
        write(ctx, said, INTER, 38, dot + 10 + 14, middle, { color: WHITE });
        logos(ctx, networks, left, middle, logoSize, 16, "own");
        write(ctx, name, INTER, size, left + row + 20, middle, { color: WHITE });
      });
    },
  };
};

/** Every logo on one bar, the name after them. */
const dock = (on: "white" | "dark"): Make => ({ name, networks, clock }, measure) => {
  const [high, size, gap] = [132, 88, 14];
  const row = rowWidth(networks.length, size, gap);
  const wide = 22 + row + 30 + 3 + 30 + widthOf(measure, name, GEOLOGICA, 46) + 40;
  const line = PAD + 22 + row + 30;
  const middle = PAD + high / 2;
  return {
    width: wide + PAD * 2,
    height: high + PAD * 2,
    draw(ctx, time) {
      const lead = networks[0]!;
      const step = Math.min(0.07, 0.35 / networks.length);
      posed(ctx, PAD + wide / 2, middle, rise(clock, time), () => {
        lifted(ctx, () => ground(ctx, on, lead, PAD, PAD, wide, high, 36));
        logos(ctx, networks, PAD + 22, middle, size, gap, "tile", (i) => ({ scale: spring(part(time, 0.12 + i * step, 0.5 + i * step), 1.6), y: -9 * bump(time, clock.press + i * step, clock.press + 0.34 + i * step) }));
        fillBox(ctx, on === "white" ? "#E3E4E8" : "#34363C", line, middle - 32, 3, 64, 1.5);
        const up = easeOut(part(time, 0.3, 0.85));
        posed(ctx, line, middle, { alpha: up, x: (1 - up) * 20 }, () => write(ctx, name, GEOLOGICA, 46, line + 33, middle, { color: inkOn(on, lead) }));
      });
    },
  };
};

/** Every logo in a row over the name. */
const row = (look: LogoLook, font: Font, size: number, ruled = false): Make => ({ name, networks, clock }, measure) => {
  const [logoSize, gap] = look === "tile" ? [116, 22] : [88, 34];
  const all = rowWidth(networks.length, logoSize, gap);
  const across = Math.max(widthOf(measure, name, font, size), all);
  const cx = PAD + across / 2;
  const below = PAD + logoSize + (ruled ? 80 : 66);
  return {
    width: across + PAD * 2,
    height: below + size * 0.6 + PAD,
    draw(ctx, time) {
      const step = Math.min(0.08, 0.35 / networks.length);
      const draw = () => logos(ctx, networks, cx - all / 2, PAD + logoSize / 2, logoSize, gap, look, (i) => ({ scale: popped(clock, time, i * step, i * step * 0.4), y: -12 * bump(time, clock.press + i * step, clock.press + 0.36 + i * step) }));
      if (look === "tile") lifted(ctx, draw);
      else onVideo(ctx, draw);
      if (ruled) {
        const long = Math.min(across, 260) * easeBoth(part(time, 0.25, 0.8)) * (1 - easeBoth(part(time, clock.leave, clock.leave + 0.35)));
        if (long > 1) onVideo(ctx, () => fillBox(ctx, WHITE, cx - long / 2, PAD + logoSize + 24, long, 4, 2));
      }
      const up = there(clock, time, 0.3);
      posed(ctx, cx, below, { alpha: up, y: (1 - up) * 20 }, () => onVideo(ctx, () => write(ctx, name, font, size, cx, below, { color: WHITE, align: "center" })));
    },
  };
};

/** One line for each network. */
const list: Make = ({ name, networks, clock }, measure) => {
  const [high, gap, size, logoSize] = [84, 16, 46, 84];
  const wide = logoSize + 24 + widthOf(measure, name, INTER, size);
  return {
    width: wide + PAD * 2,
    height: rowWidth(networks.length, high, gap) + PAD * 2,
    draw(ctx, time) {
      const step = Math.min(0.09, 0.4 / networks.length);
      networks.forEach((network, i) => {
        const cy = PAD + high / 2 + i * (high + gap);
        const up = there(clock, time, i * step, 0.5, i * step * 0.4);
        posed(ctx, PAD, cy, { x: -(1 - up) * 30, alpha: up }, () =>
          onVideo(ctx, () => {
            logo(ctx, network, PAD + logoSize / 2, cy, logoSize, "tile");
            write(ctx, name, INTER, size, PAD + logoSize + 24, cy, { color: WHITE });
          }),
        );
      });
    },
  };
};

/** A white card with each network's page. */
const links: Make = ({ name, networks, clock }, measure) => {
  const [line, size, logoSize, side] = [84, 38, 56, 34];
  const pages = networks.map((network) => pageOf(network, name));
  const wide = side + logoSize + 24 + Math.max(...pages.map((page) => widthOf(measure, page, INTER_MEDIUM, size))) + side + 8;
  const high = networks.length * line + 36;
  return {
    width: wide + PAD * 2,
    height: high + PAD * 2,
    draw(ctx, time) {
      const step = Math.min(0.08, 0.35 / networks.length);
      posed(ctx, PAD + wide / 2, PAD + high / 2, rise(clock, time), () => {
        lifted(ctx, () => fillBox(ctx, WHITE, PAD, PAD, wide, high, 34));
        networks.forEach((network, i) => {
          const cy = PAD + 18 + line * (i + 0.5);
          if (i) fillBox(ctx, "#ECEDF0", PAD + side + logoSize + 24, cy - line / 2 - 1, wide - side * 2 - logoSize - 24, 2, 0);
          const up = easeOut(part(time, 0.14 + i * step, 0.64 + i * step));
          posed(ctx, PAD, cy, { x: (1 - up) * 24, alpha: up }, () => {
            logo(ctx, network, PAD + side + logoSize / 2, cy, logoSize, "tile");
            write(ctx, pages[i]!, INTER_MEDIUM, size, PAD + side + logoSize + 24, cy, { color: DARK });
          });
        });
      });
    },
  };
};

/** Slabs stacked behind the name, the logos on top. */
const stack: Make = ({ name, networks, clock }, measure) => {
  const [high, logoSize, step] = [128, 80, 12];
  const row = rowWidth(networks.length, logoSize, 18);
  const wide = Math.max(widthOf(measure, name, UNBOUNDED, 50) + 96, row + 60, 300);
  const top = PAD + logoSize + 24;
  const x = PAD + step * 2;
  return {
    width: wide + PAD * 2 + step * 2,
    height: top + high + step * 2 + PAD,
    draw(ctx, time) {
      const lead = networks[0]!;
      [0.5, 0.26, 0].forEach((shade, i) => {
        const by = step * (2 - i);
        posed(ctx, x + wide / 2 - by, top + high / 2 + by, { scale: popped(clock, time, i * 0.07, 0.08 + (2 - i) * 0.03, 0.5) }, () => {
          fillBox(ctx, lead.color, x - by, top + by, wide, high, 28, shade);
          box(ctx, x - by + 2, top + by + 2, wide - 4, high - 4, 26);
          ctx.lineWidth = 4;
          ctx.strokeStyle = lead.on === WHITE ? "rgba(255,255,255,0.26)" : "rgba(0,0,0,0.2)";
          ctx.stroke();
          if (i === 2) write(ctx, name, UNBOUNDED, 50, x + wide / 2, top + high / 2, { color: lead.on, align: "center" });
        });
      });
      const late = Math.min(0.07, 0.3 / networks.length);
      onVideo(ctx, () => logos(ctx, networks, x + wide / 2 - row / 2, top - 18 - logoSize / 2, logoSize, 18, "tile", (i) => ({ scale: popped(clock, time, 0.3 + i * late, 0), y: -10 * bump(time, clock.press + i * late, clock.press + 0.36 + i * late) })));
    },
  };
};

/** In the order they're shown. */
export const SOCIAL_STICKERS: readonly SocialSticker[] = [
  { id: "plain", label: msg("Plain"), fonts: [INTER], make: bare({ font: INTER, size: 70, logo: "own", logoSize: 80, enter: "slide" }) },
  { id: "pill", label: msg("White pill"), fonts: [INTER], make: pill({ on: "white", font: INTER, size: 52, logo: "paper", logoSize: 60, enter: "unfold" }) },
  { id: "pill-dark", label: msg("Dark pill"), fonts: [INTER], make: pill({ on: "dark", font: INTER, size: 52, logo: "own", logoSize: 60, enter: "rise" }) },
  { id: "pill-color", label: msg("Color pill"), fonts: [GEOLOGICA], make: pill({ on: "brand", font: GEOLOGICA, size: 52, logo: "own", logoSize: 60, enter: "unfold" }) },
  { id: "follow", label: msg("Follow button"), fonts: [INTER], make: follow("dark") },
  { id: "follow-white", label: msg("White follow button"), fonts: [INTER], make: follow("white") },
  { id: "app", label: msg("App icon"), fonts: [MONTSERRAT], make: bare({ font: MONTSERRAT, size: 66, logo: "tile", logoSize: 96, enter: "slide" }) },
  { id: "slide", label: msg("Slide-out bar"), fonts: [MONTSERRAT], make: slide },
  { id: "link", label: msg("Name and link"), fonts: [TIGHT, TIGHT_MEDIUM], make: link },
  { id: "glass", label: msg("Glass pill"), fonts: [INTER], make: pill({ on: "glass", font: INTER, size: 52, logo: "own", logoSize: 60, enter: "rise" }) },
  { id: "white", label: msg("All white"), fonts: [URBANIST], make: bare({ font: URBANIST, size: 72, logo: { color: WHITE }, logoSize: 76, enter: "letters" }) },
  { id: "outline", label: msg("Outlined pill"), fonts: [INTER], make: outline },
  { id: "find", label: msg("Find me on"), fonts: [FIGTREE, FIGTREE_MEDIUM], make: find },
  { id: "notice", label: msg("Phone notification"), fonts: [FIGTREE, FIGTREE_MEDIUM], make: notice },
  { id: "button", label: msg("Big button"), fonts: [INTER], make: button, nameless: true },
  { id: "bell", label: msg("Button and bell"), fonts: [FIGTREE], make: bell, nameless: true },
  { id: "trio", label: msg("Like, follow, bell"), fonts: [], make: trio, nameless: true },
  { id: "bio", label: msg("Link in bio"), fonts: [INTER], make: bio, nameless: true },
  { id: "suggested", label: msg("Account card"), fonts: [FIGTREE, FIGTREE_MEDIUM], make: suggested("white") },
  { id: "suggested-dark", label: msg("Dark account card"), fonts: [FIGTREE, FIGTREE_MEDIUM], make: suggested("dark") },
  { id: "profile", label: msg("Profile"), fonts: [FIGTREE, FIGTREE_MEDIUM], make: profile },
  { id: "plus", label: msg("Picture with a plus"), fonts: [INTER], make: plus },
  { id: "live", label: msg("Live now"), fonts: [INTER], make: live },
  { id: "bubble", label: msg("Speech bubble"), fonts: [FIGTREE], make: bubble },
  { id: "search", label: msg("Search bar"), fonts: [FIGTREE_MEDIUM], make: search },
  { id: "address", label: msg("Address bar"), fonts: [INTER_MEDIUM], make: address },
  { id: "dock", label: msg("Logo bar"), fonts: [GEOLOGICA], make: dock("white") },
  { id: "dock-dark", label: msg("Dark logo bar"), fonts: [GEOLOGICA], make: dock("dark") },
  { id: "row", label: msg("Logos over the name"), fonts: [MONTSERRAT], make: row("tile", MONTSERRAT, 62) },
  { id: "row-white", label: msg("White logos over the name"), fonts: [URBANIST], make: row({ color: WHITE }, URBANIST, 58, true) },
  { id: "list", label: msg("One line each"), fonts: [INTER], make: list },
  { id: "links", label: msg("Links card"), fonts: [INTER_MEDIUM], make: links },
  { id: "split", label: msg("Two-part bar"), fonts: [INTER], make: split },
  { id: "label", label: msg("Name with a label"), fonts: [INTER], make: label },
  { id: "underline", label: msg("Underlined"), fonts: [URBANIST], make: underline },
  { id: "swept", label: msg("Color box"), fonts: [TIGHT], make: swept },
  { id: "typed", label: msg("Typed out"), fonts: [INTER], make: typed },
  { id: "caps", label: msg("Tall capitals"), fonts: [ANTON], make: bare({ font: ANTON, size: 104, logo: "own", logoSize: 100, caps: true, enter: "up" }) },
  { id: "serif", label: msg("Elegant"), fonts: [SERIF], make: bare({ font: SERIF, size: 96, logo: { color: WHITE }, logoSize: 68, enter: "letters" }) },
  { id: "follow-color", label: msg("Color follow button"), fonts: [INTER], make: follow("brand") },
  { id: "stack", label: msg("Stacked blocks"), fonts: [UNBOUNDED], make: stack },
  { id: "slant", label: msg("Scoreboard"), fonts: [SLANTED], make: slant },
  { id: "pop", label: msg("Popping letters"), fonts: [LILITA], make: pop },
  { id: "cutout", label: msg("Cut-out sticker"), fonts: [TITAN], make: cutout },
  { id: "watermark", label: msg("Watermark"), fonts: [INTER], make: bare({ font: INTER, size: 40, logo: { color: WHITE }, logoSize: 42, enter: "fade", alpha: 0.6 }) },
];
