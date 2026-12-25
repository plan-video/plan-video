/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useBeforeLeave } from "@solidjs/router";
import { createSignal, onMount } from "solid-js";
import { Portal } from "solid-js/web";

import { isEditorPath } from "@/hooks/use-project-route";
import { t } from "@/lib/i18n";

/**
 * Whether the editor is on its way. The router keeps the page being left on screen, unchanged, until the editor is
 * ready, so each way into it is held until the opening screen has painted. `covered`: the page shows one of its own.
 */
export function createEditorOpening(covered: () => boolean) {
  const [opening, setOpening] = createSignal(false);
  let painted = false;
  useBeforeLeave((event) => {
    if (event.defaultPrevented || painted || typeof event.to !== "string" || !isEditorPath(event.to)) return;
    if (!opening() && covered()) return;
    event.preventDefault();
    setOpening(true);
    requestAnimationFrame(() =>
      setTimeout(() => {
        painted = true;
        event.retry();
      }),
    );
  });
  return [opening, setOpening] as const;
}

/** Looks like the screen a clip opens with; its bar moves on the compositor, as the editor's start holds up the page. */
export function EditorOpening() {
  let bar!: HTMLDivElement;
  const [begun, setBegun] = createSignal(false);
  onMount(() => {
    // Laid out empty first, so it moves from there.
    void bar.offsetWidth;
    setBegun(true);
  });
  return (
    <Portal>
      <div class="fixed inset-0 z-50 grid place-items-center bg-(--plane-canvas) p-6 text-foreground animate-in fade-in-0 duration-150 motion-reduce:animate-none">
        <div class="w-64 max-w-full">
          <p role="status" class="text-center text-sm font-medium">
            {t("Opening the editor…")}
          </p>
          <div aria-hidden="true" class="mt-4 h-1 overflow-hidden rounded-full bg-foreground/10">
            <div
              ref={bar}
              class="h-full origin-left rounded-full bg-primary transition-transform duration-[5s] ease-out motion-reduce:transition-none"
              style={{ transform: `scaleX(${begun() ? 0.92 : 0})` }}
            />
          </div>
        </div>
      </div>
    </Portal>
  );
}
