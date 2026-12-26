/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show } from "solid-js";

import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { downloadsMarked } from "@/lib/paid-tools";
import { offerCleanExports } from "@/lib/watermark";

/** On Free and in the demo: the offer that makes downloads clean. */
export function RemoveWatermark(props: { class?: string }) {
  return (
    <Show when={downloadsMarked()}>
      <button
        type="button"
        class={cx("flex h-7 shrink-0 items-center rounded-md px-2 text-xs font-medium text-muted-foreground outline-none press hover:bg-accent hover:text-foreground focus-ring", props.class)}
        onClick={offerCleanExports}
      >
        {t("Remove watermark")}
      </button>
    </Show>
  );
}
