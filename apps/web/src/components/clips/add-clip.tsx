/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createSignal } from "solid-js";

import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";

import { LIST_TOOL } from "./clip-list";
import { PickTime } from "./pick-time";

import type { ClipStream } from "@/lib/clip-studio";

/** A new clip, picked by hand on the platform's own frames. */
export function AddClip(props: { stream: ClipStream; onAdd(at: number, length: number): void }) {
  const [pick, setPick] = createSignal(false);

  return (
    <>
      <button type="button" class={cx(LIST_TOOL, pick() && "bg-accent text-foreground")} aria-label={t("Add a clip")} title={t("Add a clip")} onClick={() => setPick(true)}>
        <PlaneIcon name="plus" class="size-3.5" />
      </button>
      <PickTime video={props.stream.video} open={pick()} onOpenChange={setPick} onAdd={props.onAdd} />
    </>
  );
}
