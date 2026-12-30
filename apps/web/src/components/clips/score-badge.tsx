/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { CARD_COLORS } from "@/lib/card-colors";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";

const LIME = "#dcee8c";
/** Better scores get a better colour, from peach up to green. */
export const scoreColor = (score: number) => (score >= 80 ? CARD_COLORS.green : score >= 65 ? LIME : score >= 50 ? CARD_COLORS.yellow : CARD_COLORS.peach);

/** A clip's Virality, in the corner of its picture. */
export function ScoreBadge(props: { score: number; class?: string }) {
  return (
    <span class={cx("pointer-events-none absolute grid h-6 min-w-7 place-items-center rounded-md px-1.5 text-xs font-bold text-black/85 tabular-nums", props.class)} style={{ "background-color": scoreColor(props.score) }} role="img" aria-label={t("Virality {score}", { score: props.score })}>
      {props.score}
    </span>
  );
}
