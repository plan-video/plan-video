/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Pictures on words, from both ends: a word's picture, and a picture's words.

import { Show, createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";
import { useWorld } from "@plan.video/koota-solid";
import { toast } from "somoto";
import type { Asset } from "@plan.video/assets";

import { setSidebarTab } from "@/agent-chat";
import { pairedPicture, setPairedPicture } from "@/components/editor/editor-view";
import { Segmented } from "@/components/publish/controls";
import { useSceneCaptions } from "@/components/sidebar-left/scene-captions";
import { PictureRow, picturesOn, spanTogether, useWordPictures } from "@/components/sidebar-left/transcript-list";
import { WordPicturePicker } from "@/components/sidebar-left/word-picture-picker";
import { Button } from "@/components/ui/button";
import { ControlRow } from "@/components/ui/control-group";
import { PanelSection } from "@/components/ui/panel-section";
import { useDerived } from "@/engine/hooks";
import { pictureOf, piecesOf, putPictureOnWords, removePictures, showPictureWith, type WordSpan } from "@/engine/word-pictures";
import { listWords, type ListedWord } from "@/lib/caption-edit";
import { msg, t } from "@/lib/i18n";
import { transcriptRows } from "@/lib/transcript-rows";
import { useCaptionTranscript } from "./use-caption-transcript";

import type { Entity } from "koota";

const SHOWN_FOR = [
  { id: "words", label: msg("These words") },
  { id: "line", label: msg("Whole caption") },
] as const;

/** What some picked words say, to type over. */
export function WordText(props: { text: string; onChange(text: string): void }) {
  const [text, setText] = createSignal(props.text);
  createEffect(on(() => props.text, setText, { defer: true }));
  const leave = () => {
    const next = text().trim().replace(/\s+/g, " ");
    if (next && next !== props.text) props.onChange(next);
    else setText(props.text);
  };
  return (
    <input
      type="text"
      value={text()}
      aria-label={t("Text")}
      autocomplete="off"
      class="h-7 w-full rounded-md bg-input px-2 text-xs text-foreground outline-none focus:ring-1 focus:ring-ring"
      onInput={(event) => setText(event.currentTarget.value)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") setText(props.text);
        if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur();
      }}
      onBlur={leave}
    />
  );
}

export function WordPictureSection(props: { entity: Entity; words: ListedWord[]; span: WordSpan }) {
  const world = useWorld();
  const [changing, setChanging] = createSignal(false);
  const pictures = useWordPictures(() => props.entity, () => props.words);
  const picture = createMemo(() => picturesOn(pictures(), props.span)[0]);
  const line = createMemo(() => transcriptRows(props.words).find((row) => props.span.first >= row.first && props.span.first <= row.last));
  const wholeLine = (span: WordSpan) => !!line() && span.first <= line()!.first && span.last >= line()!.last;

  const target = () => {
    const { entity, words, span } = props;
    return (asset: Asset, share?: number) => {
      setChanging(false);
      if (!putPictureOnWords(world, entity, words, span, asset, share)) toast(t("Only pictures can go on words"));
    };
  };

  return (
    <PanelSection title={t("Picture")}>
      <Show
        when={picture()}
        fallback={
          <Button variant="secondary" class="h-7 w-full" aria-expanded={changing()} onClick={() => setChanging((open) => !open)}>
            {t("Add a picture")}
          </Button>
        }
      >
        {(shown) => (
          <>
            <PictureRow picture={shown()} onRemove={() => removePictures(world, picturesOn(pictures(), props.span).map((entry) => entry.entity))}>
              <button type="button" aria-expanded={changing()} class="h-7 shrink-0 rounded-md px-2 text-muted-foreground outline-none transition-colors hover:text-foreground focus-ring" onClick={() => setChanging((open) => !open)}>
                {t("Change")}
              </button>
            </PictureRow>
            <Show when={!wholeLine(props.span)}>
              <ControlRow label={t("Shows for")}>
                <Segmented
                  options={SHOWN_FOR}
                  label={t("Shows for")}
                  value={wholeLine(shown()) ? "line" : "words"}
                  onChange={(next) => {
                    const row = line();
                    if (row) showPictureWith(world, props.entity, props.words, shown().entity, next === "line" ? { first: row.first, last: row.last } : props.span);
                  }}
                />
              </ControlRow>
            </Show>
          </>
        )}
      </Show>
      <Show when={changing()}>
        <WordPicturePicker target={target} />
      </Show>
    </PanelSection>
  );
}

/** For a picture picked in a video with captions: the words it's up for. */
export function PictureWords(props: { selection: Entity[] }) {
  const world = useWorld();
  const { captions } = useSceneCaptions();
  const picture = useDerived(() => (props.selection.length === 1 && pictureOf(world, props.selection[0]!) ? props.selection[0]! : null));
  return (
    <Show when={picture()} keyed>
      {(entity) => (
        <Show when={captions()} keyed>
          {(caption) => <GoesWith picture={entity} caption={caption} />}
        </Show>
      )}
    </Show>
  );
}

function GoesWith(props: { picture: Entity; caption: Entity }) {
  const world = useWorld();
  const { transcript } = useCaptionTranscript(() => props.caption);
  const words = createMemo(() => listWords(transcript() ?? []));
  const pictures = useWordPictures(() => props.caption, words);
  const said = () => {
    const span = spanTogether(piecesOf(world, props.picture), pictures());
    return span && words().slice(span.first, span.last + 1).map((word) => word.text).join(" ");
  };
  // Picking something else in the video ends it.
  onCleanup(() => pairedPicture() === props.picture && setPairedPicture(null));

  return (
    <Show when={words().length > 0}>
      <PanelSection title={t("Goes with")}>
        <div class="flex items-center gap-2 text-xs">
          <span class="min-w-0 flex-1 truncate" classList={{ "text-muted-foreground": !said() }} title={said()}>
            {said() ?? t("No words yet")}
          </span>
          <Button
            variant="secondary"
            class="h-7 shrink-0"
            onClick={() => {
              setSidebarTab("captions");
              setPairedPicture(props.picture);
            }}
          >
            {said() ? t("Change words") : t("Pick words")}
          </Button>
        </div>
      </PanelSection>
    </Show>
  );
}
