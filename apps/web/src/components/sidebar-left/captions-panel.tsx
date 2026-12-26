/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import AudioLinesIcon from "lucide-solid/icons/audio-lines";
import CaptionsIcon from "lucide-solid/icons/captions";
import PencilLineIcon from "lucide-solid/icons/pencil-line";
import TrashIcon from "lucide-solid/icons/trash";
import XIcon from "lucide-solid/icons/x";
import { For, Show, createMemo, createSignal, type JSX } from "solid-js";
import { toast } from "somoto";
import { useWorld } from "@plan.video/koota-solid";
import { TranscriptionRequest, isGenerating } from "@plan.video/runtime";

import { ToolButton } from "@/components/canvas/toolbar";
import { hearingClips, useAutoCaptions } from "@/components/genai/use-auto-captions";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { useDerived, useEditor } from "@/engine/hooks";
import { selectedClips } from "@/lib/caption-parts";
import { captionTemplatesFor, type CaptionFilter } from "@/lib/caption-templates";
import { t } from "@/lib/i18n";

import { LineWriter, lineWriterOpen, setLineWriterOpen } from "./caption-line-writer";
import { CaptionStyles } from "./caption-styles";
import { pickedCaptionStyle, useSceneCaptions } from "./scene-captions";
import { StyleFilter } from "./style-filter";
import { TranscriptList } from "./transcript-list";

import type { Entity } from "koota";

export { openTranscriptLine } from "./transcript-list";

export function useCaptionVideo() {
  const world = useWorld();
  const { scene, captions } = useSceneCaptions();
  const { captionScene } = useAutoCaptions();
  const caption = () => {
    const active = scene();
    if (!active) return void toast(t("Add a video first"));
    void captionScene(active, pickedCaptionStyle() ?? undefined);
  };
  const captionSelected = () => {
    const active = scene();
    if (!active) return void toast(t("Add a video first"));
    const clips = selectedClips(world, active);
    if (clips.length === 0) return void toast(t("Select a clip with sound on the timeline first"));
    void captionScene(active, pickedCaptionStyle() ?? undefined, clips);
  };
  const writeLines = () => {
    if (!scene()) return void toast(t("Add a video first"));
    setLineWriterOpen(true);
  };
  return { scene, captions, caption, captionSelected, writeLines };
}

export function CaptionsPanel() {
  const editor = useEditor();
  const world = useWorld();
  const { scene, captions, caption, captionSelected, writeLines } = useCaptionVideo();
  const selected = useDerived(() => {
    const active = scene();
    return active ? selectedClips(world, active).length : 0;
  });
  const hearing = () => hearingClips(scene());

  return (
    <div class="flex min-h-0 flex-1 flex-col text-xs text-foreground">
      <Show
        when={captions()}
        keyed
        fallback={
          <Show when={!hearing()} fallback={<WritingLines onStop={() => hearing()?.stop()} />}>
            <div class="grid shrink-0 gap-1.5 px-2">
              <Button class="w-full gap-1.5" onClick={caption}>
                <CaptionsIcon class="size-3.5" />
                {t("Auto-caption the whole video")}
              </Button>
              <Button variant="secondary" class="w-full gap-1.5" classList={{ "text-muted-foreground": selected() === 0 }} onClick={captionSelected}>
                <AudioLinesIcon class="size-3.5" />
                {selected() > 1 ? t("Caption only the selected clips") : t("Caption only the selected clip")}
              </Button>
              <Button variant="secondary" class="w-full gap-1.5" onClick={writeLines}>
                <PencilLineIcon class="size-3.5" />
                {t("Write captions yourself")}
              </Button>
            </div>
            <Show
              when={lineWriterOpen()}
              fallback={<p class="px-6 pt-8 text-center text-balance text-muted-foreground">{t("Once the video has captions, everything said in it is listed here.")}</p>}
            >
              <div class="px-2 pt-1.5">
                <LineWriter transcript={[]} offset={0} />
              </div>
              <p class="px-6 pt-4 text-center text-balance text-muted-foreground">{t("Each line goes in where the playhead is.")}</p>
            </Show>
          </Show>
        }
      >
        {(entity) => (
          <Writing entity={entity} onRemove={() => editor.remove(entity)}>
            <Show when={hearing()}>
              <WritingStatus onStop={() => hearing()?.stop()} />
            </Show>
            <TranscriptList entity={entity} selected={selected()} busy={!!hearing()} onRedo={caption} onCaptionSelected={captionSelected} onRemove={() => editor.remove(entity)} />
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
        <StyleFilter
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
      <WritingLines onRemove={props.onRemove} />
    </Show>
  );
}

type WayOut = { onStop(): void } | { onRemove(): void };

function WritingLines(props: WayOut) {
  return (
    // Saved words count as being written for a moment as they load: late enough not to flash then.
    <div class="animate-in fade-in-0 fill-mode-both delay-200 duration-200 motion-reduce:animate-none">
      <WritingStatus {...props} />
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
  );
}

function WritingStatus(props: WayOut) {
  return (
    <div class="mb-1.5 flex h-7 shrink-0 items-center gap-1.5 pr-2 pl-3" role="status">
      <Icon name="spinner-loader" class="size-5 shrink-0 animate-spin text-muted-foreground" />
      <span class="min-w-0 flex-1 truncate">{t("Writing your captions…")}</span>
      {"onStop" in props ? (
        <ToolButton label={t("Stop")} onClick={props.onStop}>
          <XIcon class="size-3.5" stroke-width={2} />
        </ToolButton>
      ) : (
        <ToolButton label={t("Remove captions")} onClick={props.onRemove}>
          <TrashIcon class="size-3.5" stroke-width={2} />
        </ToolButton>
      )}
    </div>
  );
}
