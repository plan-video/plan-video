/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Typed words read aloud, put on the timeline at the playhead, with captions of them.

import { Show, createSignal } from "solid-js";
import { toast } from "somoto";
import { useWorld } from "@plan.video/koota-solid";
import { Captions } from "@plan.video/reconciler";
import { Caption, getSceneAncestor } from "@plan.video/runtime";
import { GENERATED_DIR, isPartialAsset, type Asset, type AssetLibrary } from "@plan.video/assets";

import { setSidebarTab } from "@/agent-chat";
import { newCaptionWords } from "@/components/sidebar-right/inspector/caption-types";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Switch, SwitchControl, SwitchInput, SwitchLabel, SwitchThumb } from "@/components/ui/switch";
import { VoiceList } from "@/components/voice/voice-picker";
import { showUpgradeDialog } from "@/components/upgrade-dialog";
import { useEditor } from "@/engine/hooks";
import { insertAsset } from "@/engine/insert-asset";
import { useLibrary } from "@/engine/library";
import { insertTarget } from "@/engine/new-scene";
import { captionBrandStyle } from "@/lib/caption-brand";
import { applyCaptionLook } from "@/lib/caption-look";
import { DEFAULT_CAPTION_TEMPLATE } from "@/lib/caption-templates";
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
  const [entity] = editor.insertElement(scene, () => <Captions src={asset.path} preset={DEFAULT_CAPTION_TEMPLATE.preset} words={newCaptionWords(DEFAULT_CAPTION_TEMPLATE.preset)} />);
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

  const add = async () => {
    const words = text().replace(/\s+/g, " ").trim();
    const lib = library();
    if (!words || making()) return;
    if (!lib) return void toast(t("Open a project first."));
    const { start, scene } = insertTarget(world);
    setMaking(true);
    try {
      const spoken = await speak(words, voice());
      const asset = await voiceAsset(lib, voice(), words, spoken);
      const target = scene();
      if (!target) return;
      if (!insertAsset(world, asset, { parent: target, start })) {
        toast(t("Couldn't place the voiceover"), { description: t("It is in your assets: drag it onto the timeline.") });
        return;
      }
      setText("");
      if (!captioned() || spoken.words.length === 0) return;
      if (hasCaptions(world, target)) {
        toast(t("Voiceover added"), {
          description: t("The video has captions already. Redo them in the Captions tab to include the voiceover."),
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
    <div class="min-h-0 flex-1 overflow-y-auto px-2 pb-3 text-xs text-foreground">
      <div class="flex flex-col rounded-lg bg-input transition-shadow has-[textarea:focus]:inset-ring-1 has-[textarea:focus]:inset-ring-ring">
        <textarea
          class="field-sizing-content max-h-72 min-h-24 w-full resize-none bg-transparent px-3 pt-2.5 pb-1 text-sm leading-5 text-foreground outline-none placeholder:text-muted-foreground"
          maxLength={MOST_VOICE_CHARACTERS}
          placeholder={t("Type what the voice says")}
          aria-label={t("What the voice says")}
          value={text()}
          onInput={(event) => setText(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void add();
          }}
        />
        <div class="flex flex-wrap items-center gap-x-3 gap-y-2 p-2 pl-3">
          <Switch checked={captioned()} onChange={setCaptioned} class="mr-auto flex items-center gap-2" style={{ "--switch-track": "var(--secondary-pressing)" }}>
            <SwitchInput />
            <SwitchControl variant="compact" class="cursor-pointer">
              <SwitchThumb variant="compact" />
            </SwitchControl>
            <SwitchLabel class="cursor-pointer text-xs font-normal">{t("Add captions")}</SwitchLabel>
          </Switch>
          <Show when={text()}>
            <span class="text-muted-foreground tabular-nums">{text().length}/{MOST_VOICE_CHARACTERS}</span>
          </Show>
          <Button variant={text().trim() ? "default" : "secondary"} class="px-3" disabled={!text().trim() || making()} onClick={() => void add()}>
            <Show when={making()} fallback={t("Add at the playhead")}>
              <Icon name="spinner-loader" class="size-4 animate-spin" />
              {t("Making the voice…")}
            </Show>
          </Button>
        </div>
      </div>
      <h3 class="px-1 pt-4 pb-2 font-450">{t("Voice")}</h3>
      <VoiceList
        value={voice()}
        onChange={(id) => {
          setVoice(id);
          rememberVoice(id);
        }}
      />
    </div>
  );
}
