/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import TrashIcon from "lucide-solid/icons/trash";
import { For, Show, createMemo, createSignal, type JSX } from "solid-js";
import { toast } from "somoto";
import { TranscriptionRequest, isGenerating } from "@plan.video/runtime";

import { ToolButton } from "@/components/canvas/toolbar";
import { useAutoCaptions } from "@/components/genai/use-auto-captions";
import { Segmented } from "@/components/publish/controls";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { useDerived, useEditor } from "@/engine/hooks";
import { CAPTION_FILTERS, captionTemplatesFor, type CaptionFilter } from "@/lib/caption-templates";
import { t } from "@/lib/i18n";

import { CaptionStyles } from "./caption-styles";
import { pickedCaptionStyle, useSceneCaptions } from "./scene-captions";
import { TranscriptList } from "./transcript-list";

import type { Entity } from "koota";

export { openTranscriptLine } from "./transcript-list";

export function useCaptionVideo() {
  const { scene, captions } = useSceneCaptions();
  const { captionScene } = useAutoCaptions();
  const caption = () => {
    const active = scene();
    if (!active) return void toast(t("Add a video first"));
    void captionScene(active, pickedCaptionStyle() ?? undefined);
  };
  return { captions, caption };
}

export function CaptionsPanel() {
  const editor = useEditor();
  const { captions, caption } = useCaptionVideo();

  return (
    <div class="flex min-h-0 flex-1 flex-col text-xs text-foreground">
      <Show
        when={captions()}
        keyed
        fallback={
          <>
            <div class="shrink-0 px-2">
              <Button class="w-full" onClick={caption}>
                {t("Auto-caption the whole video")}
              </Button>
            </div>
            <p class="px-6 pt-8 text-center text-balance text-muted-foreground">{t("Once the video has captions, everything said in it is listed here.")}</p>
          </>
        }
      >
        {(entity) => (
          <Writing entity={entity} onRemove={() => editor.remove(entity)}>
            <TranscriptList entity={entity} onRedo={caption} onRemove={() => editor.remove(entity)} />
          </Writing>
        )}
      </Show>
    </div>
  );
}

// Kept while the editor is open, so the tab comes back as it was left.
const [filter, setFilter] = createSignal<CaptionFilter>("all");

export function CaptionStylesPanel() {
  const { captions, caption } = useCaptionVideo();
  const shown = createMemo(() => captionTemplatesFor(filter()));
  let scroller!: HTMLDivElement;

  return (
    <div class="flex min-h-0 flex-1 flex-col text-xs text-foreground">
      <div class="shrink-0 px-2 pt-1 pb-2">
        <Segmented
          class="max-w-96"
          fit
          options={CAPTION_FILTERS}
          value={filter()}
          label={t("Caption styles")}
          onChange={(next) => {
            setFilter(next);
            scroller.scrollTop = 0;
          }}
        />
      </div>
      <div ref={scroller} class="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <CaptionStyles templates={shown()} own={filter() === "all"} />
      </div>
      {/* With a style picked and no captions to wear it yet. */}
      <Show when={!captions() && pickedCaptionStyle()}>
        <div class="shrink-0 p-2">
          <Button class="w-full" onClick={caption}>
            {t("Auto-caption the whole video")}
          </Button>
        </div>
      </Show>
    </div>
  );
}

/** How wide each line still to come is drawn, in percent. */
const LINES_TO_COME = [82, 58, 91, 46, 74, 63, 88, 52];

/** While the words are being written, the list they'll be in, with its lines still empty. */
function Writing(props: { entity: Entity; onRemove(): void; children: JSX.Element }) {
  const writing = useDerived(() => props.entity.isAlive() && (props.entity.has(TranscriptionRequest) || isGenerating(props.entity)));
  return (
    <Show when={writing()} fallback={props.children}>
      {/* Saved words count as being written for a moment as they load: late enough not to flash then. */}
      <div class="animate-in fade-in-0 fill-mode-both delay-200 duration-200 motion-reduce:animate-none">
        <div class="mb-1.5 flex h-7 items-center gap-1.5 pr-2 pl-3" role="status">
          <Icon name="spinner-loader" class="size-5 shrink-0 animate-spin text-muted-foreground" />
          <span class="min-w-0 flex-1 truncate">{t("Writing your captions…")}</span>
          <ToolButton label={t("Remove captions")} onClick={props.onRemove}>
            <TrashIcon class="size-3.5" stroke-width={2} />
          </ToolButton>
        </div>
        <div class="px-2 mask-b-from-0%" aria-hidden="true">
          <For each={LINES_TO_COME}>
            {(width) => (
              <div class="grid h-8 grid-cols-[2.5rem_minmax(0,1fr)] items-center gap-2 px-2">
                <span class="h-2 w-7 rounded-full bg-accent" />
                <span class="h-2 rounded-full bg-accent" style={{ width: `${width}%` }} />
              </div>
            )}
          </For>
        </div>
      </div>
    </Show>
  );
}
