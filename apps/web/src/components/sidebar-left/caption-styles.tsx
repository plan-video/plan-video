/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createEffect, createMemo, createSignal, For, onCleanup, Show, type JSX } from "solid-js";
import { Caption, parseColor } from "@plan.video/runtime";

import { createOwnStyleEditor, ownStyleName } from "@/components/clips/own-style-editor";
import { CaptionTemplateLook, captionLoopSeconds, captionStillSeconds } from "@/components/editor/caption-template-look";
import { CAPTION_PRESET_OPTIONS, captionPresetOption } from "@/components/sidebar-right/inspector/caption-types";
import { PresetGrid, PresetTile } from "@/components/ui/preset-tile";
import { useAuth } from "@/context/auth";
import { useProject } from "@/context/project";
import { useDerived, useEditor } from "@/engine/hooks";
import { TEXT_STYLES } from "@/engine/text-presets";
import { captionTemplateOf, wearCaptionTemplate, type CaptionTemplate } from "@/lib/caption-templates";
import { editorCaptionStyle, ownCaptionStyle } from "@/lib/clip-studio";
import { OWN_PICK, loadClipTemplates, myTextStyles, rememberStyle, type TextStyleRow } from "@/lib/clip-templates";
import { t } from "@/lib/i18n";

import { CreateStyleTile, OwnStyleTile } from "./own-style-tiles";
import { pickedCaptionStyle, setPickedCaptionStyle, useSceneCaptions } from "./scene-captions";

const reducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** One clock for every tile, so they play in step; only while the tab is open. */
function useLoopClock(loop: () => number, still: () => number) {
  const [time, setTime] = createSignal(still());
  let begun = 0;
  let frame = requestAnimationFrame(function tick(now) {
    if (!begun) begun = now;
    setTime(((now - begun) / 1000) % loop());
    frame = requestAnimationFrame(tick);
  });
  onCleanup(() => cancelAnimationFrame(frame));
  return time;
}

export function captionStyleName(template: CaptionTemplate): string {
  const look = template.look ? TEXT_STYLES.find((style) => style.id === template.look) : undefined;
  const motion = CAPTION_PRESET_OPTIONS.find((option) => option.name === template.preset);
  return [look?.name, motion?.label].filter((name) => name !== undefined).map((name) => t(name)).join(" · ");
}

/** One of the person's own styles, as captions wear it. */
export function ownCaptionTemplate(row: TextStyleRow): CaptionTemplate {
  const { look, preset, colors } = ownCaptionStyle(row.style);
  return { look, preset, colors };
}

/** Puts a style on the scene's captions, or picks it for when there are some. `pick` is how new clips remember it. */
export function useCaptionStyleChoice() {
  const editor = useEditor();
  const auth = useAuth();
  const project = useProject();
  const { captions } = useSceneCaptions();

  createEffect(() => loadClipTemplates(auth.user()?.id));

  return (template: CaptionTemplate, pick = editorCaptionStyle(template)) => {
    setPickedCaptionStyle(template);
    if (project.clip()) rememberStyle({ captions: pick });
    const entity = captions();
    if (entity) wearCaptionTemplate(editor, entity, template);
  };
}

/** The caption styles as tiles that play: a click puts one on the scene's captions, or picks it for when there are some. `own` puts the person's first. */
export function CaptionStyles(props: { templates: CaptionTemplate[]; own?: boolean }) {
  const choose = useCaptionStyleChoice();
  const { captions } = useSceneCaptions();

  const worn = useDerived(() => {
    const data = captions()?.get(Caption);
    return data ? captionTemplateOf(data.look, captionPresetOption(data.type).name) : null;
  });
  const selected = () => (captions() ? worn() : pickedCaptionStyle());

  const wornOwn = useDerived(() => {
    const data = captions()?.get(Caption);
    const picked = pickedCaptionStyle();
    const wearing = data
      ? { look: data.look, preset: captionPresetOption(data.type).name, color: data.colors[0] }
      : picked && { look: picked.look, preset: picked.preset, color: picked.colors?.[0] && parseColor(picked.colors[0]) };
    if (!wearing?.look) return null;
    const row = myTextStyles().find((entry) => {
      const { look, preset, colors } = ownCaptionTemplate(entry);
      return look === wearing.look && preset === wearing.preset && (!colors || parseColor(colors[0]) === wearing.color);
    });
    return row ? OWN_PICK + row.id : null;
  });
  const chooseOwn = (row: TextStyleRow) => choose(ownCaptionTemplate(row), OWN_PICK + row.id);
  const styles = createOwnStyleEditor({
    for: "captions",
    picked: wornOwn,
    onPick: chooseOwn,
    onDelete: (row) => {
      if (pickedCaptionStyle()?.look === ownCaptionTemplate(row).look) setPickedCaptionStyle(null);
    },
  });

  const words = createMemo(() => t("Pick a style").split(/\s+/).filter(Boolean));
  const loop = () => captionLoopSeconds(words().length);
  const still = () => captionStillSeconds(words().length);
  // Reduced motion: nothing plays by itself, but a pointed-at tile plays on a clock of its own.
  const reduced = reducedMotion();
  const time = reduced ? still : useLoopClock(loop, still);

  const preview = (template: CaptionTemplate): ((playing: boolean) => JSX.Element) => {
    // Made once: the tile plays on the panel's clock, not on hover.
    const look = <CaptionTemplateLook template={template} words={words()} time={time} />;
    return (playing) => {
      if (!reduced) return look;
      const clock = playing ? useLoopClock(loop, still) : still;
      return <CaptionTemplateLook template={template} words={words()} time={clock} />;
    };
  };

  return (
    <>
      <PresetGrid dense>
        <Show when={props.own}>
          <CreateStyleTile onClick={styles.create} />
          <For each={myTextStyles()}>
            {(row) => {
              const look = preview(ownCaptionTemplate(row));
              return (
                <OwnStyleTile title={ownStyleName(row)} aspect="16 / 9" selected={wornOwn() === OWN_PICK + row.id} onClick={() => chooseOwn(row)} onEdit={() => styles.edit(row)}>
                  {look}
                </OwnStyleTile>
              );
            }}
          </For>
        </Show>
        <For each={props.templates}>
          {(template) => {
            const look = preview(template);
            return (
              <PresetTile title={captionStyleName(template)} aspect="16 / 9" selected={selected() === template} onClick={() => choose(template)}>
                {look}
              </PresetTile>
            );
          }}
        </For>
      </PresetGrid>
      {styles.dialog()}
    </>
  );
}
