# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at http://mozilla.org/MPL/2.0/.

"""Writes the Latin subsets of the web app's Inter and JetBrains Mono.

Each typeface is declared twice in apps/web/src/index.css: a small Latin file
for the characters the site writes in, and the whole font for everything else,
split by unicode-range so a page downloads the whole font only when it shows a
character outside LATIN that the font has: an emoji or a Japanese character would
otherwise fetch 340 KB that can't draw it. Both fonts are under the SIL Open Font License without
a Reserved Font Name, so the subsets keep their names.

It also cuts Inter's Latin file down to single weights, 400 and 500, keeping the
optical-size axis and only the features the app uses. They are declared after the
variable face, so regular and medium text use them; index.html preloads the 400,
which is all the home page's first paint needs (about 40 KB instead of 110).

Run after replacing a font, then copy the printed ranges into index.css:

    pip install fonttools brotli
    python3 scripts/subset-fonts.py
"""

from io import BytesIO
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

FONTS = Path(__file__).resolve().parent.parent / "apps" / "web" / "src" / "assets" / "fonts"

# Basic Latin and Latin-1, as Google Fonts' "latin" subset, with the punctuation,
# arrows, keyboard symbols (⌘ ⌥ ⇧ ⌃ ⌫), box drawing and shapes the app writes.
LATIN = [
    (0x0000, 0x00FF), (0x0131, 0x0131), (0x0152, 0x0153), (0x02BB, 0x02BC),
    (0x02C6, 0x02C6), (0x02DA, 0x02DA), (0x02DC, 0x02DC), (0x0304, 0x0304),
    (0x0308, 0x0308), (0x0329, 0x0329), (0x2000, 0x209F), (0x20AC, 0x20AC),
    (0x2122, 0x2122), (0x2190, 0x21FF), (0x2212, 0x2212), (0x2215, 0x2215),
    (0x2300, 0x23FF), (0x2500, 0x257F), (0x25A0, 0x25FF), (0x2700, 0x27BF),
    (0xFEFF, 0xFEFF), (0xFFFD, 0xFFFD),
]

# (whole font, its Latin subset, the whole font again as WOFF2 where it isn't one)
JOBS = [
    ("Inter-Variable.woff2", "Inter-Variable-Latin.woff2", None),
    ("Inter-Italic-Variable.woff2", "Inter-Italic-Variable-Latin.woff2", None),
    ("JetBrainsMono-VariableFont.ttf", "JetBrainsMono-Variable-Latin.woff2", "JetBrainsMono-Variable.woff2"),
]


# Single weights cut from the Latin Inter, and the OpenType features they keep.
WEIGHTS = [400, 500]
WEIGHT_FEATURES = ["kern", "liga", "calt", "ccmp", "locl", "mark", "mkmk", "tnum", "case", "rlig", "dlig", "zero", "frac", "sups", "subs"]


def css_range(ranges):
    return ", ".join(f"U+{a:04X}" if a == b else f"U+{a:04X}-{b:04X}" for a, b in ranges)


def rest(ranges, font):
    """The characters of `font` that LATIN leaves out, for the whole font's unicode-range. Gaps of up to 8 it can't draw are kept in, for a shorter list."""
    latin = {code for a, b in ranges for code in range(a, b + 1)}
    out = []
    for code in sorted(set(font.getBestCmap()) - latin):
        if out and code - out[-1][1] <= 9 and not latin & set(range(out[-1][1], code)):
            out[-1][1] = code
        else:
            out.append([code, code])
    return out


def main():
    unicodes = [code for a, b in LATIN for code in range(a, b + 1)]
    for source, latin, whole in JOBS:
        options = subset.Options()
        options.flavor = "woff2"
        options.layout_features = ["*"]
        options.name_IDs = ["*"]
        options.name_languages = ["*"]
        options.notdef_outline = True
        font = TTFont(FONTS / source)
        subsetter = subset.Subsetter(options)
        subsetter.populate(unicodes=unicodes)
        subsetter.subset(font)
        font.flavor = "woff2"
        font.save(FONTS / latin)
        print(f"{latin}: {(FONTS / latin).stat().st_size // 1024} KB (from {(FONTS / source).stat().st_size // 1024} KB)")
        if whole:
            font = TTFont(FONTS / source)
            font.flavor = "woff2"
            font.save(FONTS / whole)
            print(f"{whole}: {(FONTS / whole).stat().st_size // 1024} KB")
    for weight in WEIGHTS:
        out = FONTS / f"Inter-{weight}-Latin.woff2"
        cut = BytesIO()
        instantiateVariableFont(TTFont(FONTS / "Inter-Variable-Latin.woff2"), {"wght": weight}).save(cut)
        # Read back from bytes: subsetting the instance in memory trips over its lazily loaded gvar table.
        font = TTFont(BytesIO(cut.getvalue()))
        options = subset.Options()
        options.flavor = "woff2"
        options.layout_features = WEIGHT_FEATURES
        subsetter = subset.Subsetter(options)
        subsetter.populate(unicodes=[code for table in font["cmap"].tables for code in table.cmap])
        subsetter.subset(font)
        font.flavor = "woff2"
        font.save(out)
        print(f"{out.name}: {out.stat().st_size // 1024} KB")
    print(f"\nLatin files:  unicode-range: {css_range(LATIN)};")
    for source, _, _ in JOBS:
        print(f"{source}:  unicode-range: {css_range(rest(LATIN, TTFont(FONTS / source)))};")


if __name__ == "__main__":
    main()
