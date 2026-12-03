/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createSignal } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { Button } from "@/components/ui/button";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";

import { PickTime } from "./pick-time";

import type { ClipStream } from "@/lib/clip-studio";

/** A new clip, picked by hand on the platform's own frames. */
export function AddClip(props: { stream: ClipStream; onAdd(at: number, length: number): void }) {
  const [pick, setPick] = createSignal(false);

  return (
    <>
      <Button
        variant="secondary"
        class={cx("gap-1.5 pr-2.5 pl-2 max-md:w-7 max-md:px-0", pick() && "bg-secondary-hover")}
        aria-label={t("Add a clip")}
        onClick={() => setPick(true)}
      >
        <Icon name="plus-add" class="size-4" />
        <span class="max-md:sr-only">{t("Add a clip")}</span>
      </Button>
      <PickTime video={props.stream.video} open={pick()} onOpenChange={setPick} onAdd={props.onAdd} />
    </>
  );
}
