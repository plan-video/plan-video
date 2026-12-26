/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { toast } from "somoto";
import { useWorld } from "@plan.video/koota-solid";
import { Chars, getTextLook, setPlayhead } from "@plan.video/runtime";

import { LightGround, TextStyleLook } from "@/components/editor/text-style-look";
import { TextPresetLook } from "@/components/editor/title-look";
import { Field, FieldGroup, Segmented, SwitchRow, fieldControlBase } from "@/components/publish/controls";
import { createOwnStyleEditor, ownStyleName } from "@/components/clips/own-style-editor";
import { PresetGrid, PresetTile } from "@/components/ui/preset-tile";
import { useAuth } from "@/context/auth";
import { useProject } from "@/context/project";
import { sceneOf } from "@/engine/clip-sound";
import { addHook, addHookSounds, hasHookSounds, hookMotion, removeHookSounds, sceneHook, setHookMotion, showHook, wearHookLook, wornHookLook } from "@/engine/hook";
import { useDerived, useEditor } from "@/engine/hooks";
import { useLibrary } from "@/engine/library";
import { hookStyles, type TitleWear } from "@/engine/title-styles";
import { HOOK_LOOKS, HOOK_MOTIONS } from "@/lib/clip-studio";
import { OWN_PICK, loadClipTemplates, myTextStyles, rememberStyle, type TextStyleRow } from "@/lib/clip-templates";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import { ownLook, writtenLook } from "@/lib/text-styles";

import { HookCameraField } from "./hook-camera";
import { CreateStyleTile, OwnStyleTile } from "./own-style-tiles";
import { StyleFilter } from "./style-filter";

import type { TextLook } from "@plan.video/runtime";
import type { CaptionFilter } from "@/lib/caption-templates";
import type { HookMotion } from "@/lib/post-builder";

const MOST_CHARACTERS = 80;
const WAIT = msg("Wait for it");

type Choice = TitleWear & { pick: string };

const pickOf = (wear: TitleWear): string => wear.preset ?? `look ${wear.look}`;
/** Clip Studio's own looks for a hook: new clips can start in one of these, or in the person's own. */
const FOR_CLIPS = new Set(HOOK_LOOKS.map(({ look }) => pickOf({ look })));

// Kept while the editor is open, so the tab comes back as it was left.
const [filter, setFilter] = createSignal<CaptionFilter>("all");

const ownChoice = (row: TextStyleRow): Choice => ({ look: writtenLook(row.style), pick: OWN_PICK + row.id });

/** The words over the video's first seconds: what they say, how they look and how they come in. */
export function HookPanel() {
  const world = useWorld();
  const editor = useEditor();
  const auth = useAuth();
  const project = useProject();
  const library = useLibrary();
  createEffect(() => loadClipTemplates(auth.user()?.id));

  const hook = useDerived(() => sceneHook(world));
  const text = useDerived(() => hook()?.get(Chars)?.value ?? "");
  const motion = useDerived(() => (hook() ? hookMotion(world, hook()!) : null));
  const sounds = useDerived(() => hasHookSounds(world));
  const [gettingSounds, setGettingSounds] = createSignal(false);

  const choices = createMemo((): Choice[] => [...myTextStyles().map(ownChoice), ...hookStyles("all").map((wear) => ({ ...wear, pick: pickOf(wear) }))]);
  const shown = createMemo(() => hookStyles(filter()));
  const worn = useDerived(() => (hook() ? (wornHookLook(world, hook()!, choices())?.pick ?? null) : null));

  const add = (words: string, wear?: TitleWear) => {
    const added = addHook(world, words, wear);
    if (!added) toast(t("Open a project first."));
    return added;
  };

  const write = (words: string) => {
    const current = hook();
    if (current) editor.editText(current, words);
    else if (words.trim()) add(words);
  };

  const pick = (choice: Choice) => {
    if (project.clip()) {
      if (choice.pick.startsWith(OWN_PICK)) rememberStyle({ title: choice.pick });
      else if (choice.look && FOR_CLIPS.has(choice.pick)) rememberStyle({ title: choice.look });
    }
    const current = hook();
    if (!current) {
      const added = add(t("Wait for it"), choice);
      const scene = sceneOf(world);
      if (added && scene) setPlayhead(world, scene, 30);
      return;
    }
    wearHookLook(world, current, choice, choices());
    showHook(world, current);
  };

  const styles = createOwnStyleEditor({ for: "title", picked: worn, onPick: (row) => pick(ownChoice(row)) });

  const move = (next: HookMotion) => {
    const current = hook();
    if (!current || next === motion()) return;
    setHookMotion(world, current, next);
    showHook(world, current);
  };

  const setSounds = async (on: boolean) => {
    const current = hook();
    const lib = library();
    if (!on) return removeHookSounds(world);
    if (!current || !lib || gettingSounds()) return;
    setGettingSounds(true);
    try {
      const { importHookSounds } = await import("@/projects/post");
      const files = await importHookSounds(lib);
      if (!files) throw new Error(t("Check your connection and try again."));
      if (current.isAlive() && !hasHookSounds(world)) addHookSounds(world, current, files);
    } catch (error) {
      toast.error(t("Couldn't add {name}", { name: t("Hook sound") }), { description: (error as Error).message });
    } finally {
      setGettingSounds(false);
    }
  };

  return (
    <div class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-2 pt-1 pb-3 text-xs text-foreground">
      <Field label={t("What the hook says")} trailing={<span class="tabular-nums">{text().length}/{MOST_CHARACTERS}</span>}>
        <textarea
          class={cx(fieldControlBase, "min-h-14 resize-none py-1.5 text-xs")}
          maxLength={MOST_CHARACTERS}
          placeholder={t("Wait for it")}
          value={text()}
          onInput={(event) => write(event.currentTarget.value)}
          onKeyDown={(event) => event.stopPropagation()}
        />
      </Field>
      <Show when={hook()}>
        <FieldGroup label={t("Comes in")}>
          <Segmented options={HOOK_MOTIONS} value={motion()} label={t("Comes in")} onChange={move} />
        </FieldGroup>
        <Show when={motion() === "drop"}>
          <SwitchRow label={t("Sound effects")} checked={sounds() || gettingSounds()} disabled={gettingSounds()} onChange={(on) => void setSounds(on)} />
        </Show>
      </Show>
      <HookCameraField />
      <FieldGroup label={t("Style")}>
        <StyleFilter value={filter()} label={t("Style")} onChange={setFilter} />
        <PresetGrid dense>
          <Show when={filter() === "all"}>
            <CreateStyleTile onClick={styles.create} />
            <For each={myTextStyles()}>
              {(row) => {
                const sample = <HookSample look={ownLook(row.style)} />;
                return (
                  <OwnStyleTile title={ownStyleName(row)} aspect="16 / 9" selected={worn() === OWN_PICK + row.id} onClick={() => pick(ownChoice(row))} onEdit={() => styles.edit(row)}>
                    {() => sample}
                  </OwnStyleTile>
                );
              }}
            </For>
          </Show>
          <For each={shown()}>
            {({ name, ...wear }) => {
              const choice: Choice = { ...wear, pick: pickOf(wear) };
              const { preset } = wear;
              if (preset) {
                return (
                  <PresetTile title={name} aspect="16 / 9" selected={worn() === choice.pick} onClick={() => pick(choice)}>
                    {(playing) => (
                      <>
                        <LightGround />
                        <TextPresetLook preset={preset} words={t(WAIT)} playing={playing} />
                      </>
                    )}
                  </PresetTile>
                );
              }
              const sample = <HookSample look={getTextLook(wear.look)!} />;
              return (
                <PresetTile title={name} aspect="16 / 9" selected={worn() === choice.pick} onClick={() => pick(choice)}>
                  {() => sample}
                </PresetTile>
              );
            }}
          </For>
        </PresetGrid>
      </FieldGroup>
      {styles.dialog()}
    </div>
  );
}

/** A still, for a tile to make once and not again each time it's hovered. */
function HookSample(props: { look: TextLook }) {
  return (
    <>
      <LightGround />
      <TextStyleLook style={{ ...props.look, name: "", sample: WAIT }} />
    </>
  );
}
