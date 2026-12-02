/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, createSignal } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";

import { FindMoments } from "./find-moments";
import { PickTime } from "./pick-time";

import type { ClipEdit, ClipStream } from "@/lib/clip-studio";
import type { Heard } from "@/lib/stream-clips";

/** One way in to a new clip: described and found by Find moments, or picked by hand on the platform's own frames. */
export function AddClip(props: { stream: ClipStream; onAdd(at: number, length: number): void; onFound(clip: ClipEdit): void; onHeard(heard: Heard): void }) {
  const [menu, setMenu] = createSignal(false);
  const [finding, setFinding] = createSignal(false);
  const [find, setFind] = createSignal(false);
  const [pick, setPick] = createSignal(false);
  const video = () => props.stream.video;
  let chosen: "find" | "pick" | null = null;

  // Opened while the menu is still fading out, a picker loses focus to it and closes again; so it opens once the menu is gone.
  const menuGone = (event: Event) => {
    if (!chosen) return;
    event.preventDefault();
    const show = chosen === "find" ? setFind : setPick;
    chosen = null;
    setTimeout(() => show(true));
  };

  return (
    <>
      <div class="flex">
        <DropdownMenu placement="bottom-end" open={menu()} onOpenChange={setMenu}>
          <DropdownMenuTrigger
            as={Button}
            variant="secondary"
            class={cx("gap-1.5 pr-2.5 pl-2 max-md:w-7 max-md:px-0", pick() && "bg-secondary-hover")}
            aria-label={t("Add a clip")}
          >
            <Show when={finding()} fallback={<Icon name="plus-add" class="size-4" />}>
              <Icon name="spinner-loader" class="size-4 animate-spin" />
            </Show>
            <span class="max-md:sr-only">{t("Add a clip")}</span>
          </DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent onCloseAutoFocus={menuGone}>
              <DropdownMenuItem tone="neutral" onSelect={() => (chosen = "find")}>
                <Icon name="search" />
                {t("Find moments")}
              </DropdownMenuItem>
              <DropdownMenuItem tone="neutral" onSelect={() => (chosen = "pick")}>
                <Icon name="clock" />
                {t("Pick a time")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </DropdownMenu>
      </div>
      <FindMoments stream={props.stream} open={find()} onOpenChange={setFind} onFinding={setFinding} onAdd={props.onFound} onHeard={props.onHeard} />
      <PickTime video={video()} open={pick()} onOpenChange={setPick} onAdd={props.onAdd} />
    </>
  );
}
