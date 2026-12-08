/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Typed words read aloud, put on the timeline at the playhead, with captions of them.

import { Show, createSignal } from "solid-js";
import { toast } from "somoto";
import { useWorld } from "@plan.video/koota-solid";
import { Captions } from "@plan.video/reconciler";
import { Caption, Computed, getActiveEntity, getSceneAncestor, isScene, store } from "@plan.video/runtime";
import { GENERATED_DIR, isPartialAsset, type Asset, type AssetLibrary } from "@plan.video/assets";

import { SidebarTabs, setSidebarTab } from "@/agent-chat";
import { Field, FieldGroup, SwitchRow, fieldControlBase } from "@/components/publish/controls";
import { newCaptionWords } from "@/components/sidebar-right/inspector/caption-types";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { VoicePicker } from "@/components/voice/voice-picker";
import { showUpgradeDialog } from "@/components/upgrade-dialog";
import { useDerived, useEditor } from "@/engine/hooks";
import { insertAsset } from "@/engine/insert-asset";
import { useLibrary } from "@/engine/library";
import { captionBrandStyle } from "@/lib/caption-brand";
import { applyCaptionLook } from "@/lib/caption-look";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { segmentWords } from "@/lib/transcript-lines";
import { MOST_VOICE_CHARACTERS, VoiceRefused, lastVoice, rememberVoice, speak, type Spoken } from "@/lib/voiceover";

import type { Entity, World } from "koota";

// Kept while the tab is closed, so words typed aren't lost by looking at another tab.
const [text, setText] = createSignal("");
const [captioned, setCaptioned] = createSignal(true);

/** The same words in the same voice are one asset in the project, made once. */
async function voiceAsset(library: AssetLibrary, voice: string, words: string, spoken: Spoken): Promise<Asset> {
  const key = JSON.stringify({ type: "voiceover", voice, text: words });
  const known = library.generated(key);
  if (known && !isPartialAsset(known)) return known;
  return library.store(spoken.file, { name: spoken.file.name, folder: GENERATED_DIR, generation: { key } });
}

const hasCaptions = (world: World, scene: Entity) => world.query(Caption).some((entity) => getSceneAncestor(entity) === scene);

/** Captions of the voice's words alone, timed on the scene's clock from where it was put. */
async function addCaptions(world: World, editor: ReturnType<typeof useEditor>, library: AssetLibrary, scene: Entity, spoken: Spoken, start: number) {
  const transcript = segmentWords(spoken.words.map((word) => ({ text: word.text, start: start + word.start, end: start + word.end })));
  const asset = await library.store(new Blob([JSON.stringify(transcript)], { type: "application/json" }), {
    name: `${spoken.file.name.replace(/\.[^.]+$/, "")}.json`,
    folder: GENERATED_DIR,
  });
  const [entity] = editor.insertElement(scene, () => <Captions src={asset.path} look="commentary" words={newCaptionWords(undefined)} />);
  const brand = captionBrandStyle();
  if (!entity || !brand) return;
  // As Auto-captions does: a style saved before the words setting existed would put one word at a time back.
  const count = "words" in brand.props ? undefined : newCaptionWords(brand.props.preset as string | undefined);
  applyCaptionLook(world, editor, entity, count === undefined ? brand : { ...brand, props: { ...brand.props, words: count } });
}

export function VoiceoverPanel() {
  const world = useWorld();
  const editor = useEditor();
  const library = useLibrary();
  const [voice, setVoice] = createSignal(lastVoice());
  const [making, setMaking] = createSignal(false);

  const scene = useDerived(() => {
    const active = getActiveEntity(world);
    if (!active) return null;
    return isScene(active) ? active : getSceneAncestor(active);
  });

  const add = async () => {
    const words = text().replace(/\s+/g, " ").trim();
    const target = scene();
    const lib = library();
    if (!words || making()) return;
    if (!target || !lib) return void toast(t("Open a scene first"));
    setMaking(true);
    try {
      const spoken = await speak(words, voice());
      const asset = await voiceAsset(lib, voice(), words, spoken);
      if (!target.isAlive()) return;
      const start = store(world, Computed).localTimeInSeconds[target.id()] ?? 0;
      if (!insertAsset(world, asset, { parent: target, start })) {
        toast(t("Couldn't place the voiceover"), { description: t("It is in your assets: drag it onto a scene.") });
        return;
      }
      setText("");
      if (!captioned() || spoken.words.length === 0) return;
      if (hasCaptions(world, target)) {
        toast(t("Voiceover added"), {
          description: t("This scene has captions already. Redo them in the Captions tab to include the voiceover."),
          action: { label: t("Captions"), onClick: () => setSidebarTab("captions") },
        });
        return;
      }
      await addCaptions(world, editor, lib, target, spoken, start);
    } catch (error) {
      if (error instanceof VoiceRefused && error.asked) return;
      const message = error instanceof Error ? error.message : String(error);
      if (error instanceof VoiceRefused && error.spent) toast(t("The voiceover couldn't be made"), { description: message, action: { label: t("Upgrade"), onClick: showUpgradeDialog } });
      else toast.error(t("The voiceover couldn't be made"), { description: message });
    } finally {
      setMaking(false);
    }
  };

  return (
    <div class="relative flex min-h-0 flex-1 flex-col text-sm text-foreground">
      <div class="flex h-10 shrink-0 items-center gap-2 border-b border-border px-4">
        <div class="flex min-w-0 flex-1 items-center">
          <SidebarTabs />
        </div>
      </div>

      <div class="min-h-0 flex-1 overflow-y-auto">
        <div class="flex flex-col gap-5 p-4">
          <Field label={t("What the voice says")} trailing={<span class="tabular-nums">{text().length}/{MOST_VOICE_CHARACTERS}</span>}>
            <textarea
              class={cx(fieldControlBase, "min-h-28 resize-none py-1.5 text-sm")}
              maxLength={MOST_VOICE_CHARACTERS}
              placeholder={t("Type what the voice says")}
              value={text()}
              onInput={(event) => setText(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void add();
              }}
            />
          </Field>
          <FieldGroup label={t("Voice")} hint={t("Tap a voice to hear it.")}>
            <VoicePicker
              value={voice()}
              onChange={(id) => {
                setVoice(id);
                rememberVoice(id);
              }}
            />
          </FieldGroup>
          <SwitchRow label={t("Add captions")} description={t("Its words show on screen as it speaks.")} checked={captioned()} onChange={setCaptioned} />
        </div>
      </div>

      <div class="flex shrink-0 flex-col gap-2 border-t border-border p-3">
        <Button class="w-full" disabled={!text().trim() || making()} onClick={() => void add()}>
          <Show when={making()} fallback={t("Add at the playhead")}>
            <Icon name="spinner-loader" class="size-4 animate-spin" />
            {t("Making the voice…")}
          </Show>
        </Button>
      </div>
    </div>
  );
}
