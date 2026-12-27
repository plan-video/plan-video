/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createSignal } from "solid-js";
import { toast } from "somoto";
import { useWorld } from "@plan.video/koota-solid";

import { EffectTile, ShotGrid } from "@/components/editor/shot-tile";
import { aimedAt } from "@/engine/aim";
import { addEffect, effectDefaults, effectOf, selectedHost, type RETIRED_EFFECTS, type EffectFailure, type EffectKind, type EffectOptions, type FoundEffect } from "@/engine/effects";
import { useDerived, useSelection, useSettled, useTryOut } from "@/engine/hooks";
import { useOwnShots } from "@/engine/own-shots";
import { tryEffect } from "@/engine/try-effects";
import { endTryOut } from "@/engine/try-out";
import { msg, t } from "@/lib/i18n";
import { runAutoZoom } from "./auto-zoom-panel";

import type { EffectTileId } from "@/components/editor/effect-draw";
import type { AimAt } from "@/engine/auto-zoom";
import type { World } from "koota";

type EffectInfo = {
  id: EffectTileId;
  kind: EffectKind;
  label: string;
  summary: string;
  /** What it's added with, when that isn't what was last used. */
  options?: () => EffectOptions[EffectKind];
};

const effect = (kind: EffectKind & EffectTileId, label: string, summary: string): EffectInfo => ({ id: kind, kind, label, summary });

/** Each fills whole rows of ShotGrid. */
const PICTURE: EffectInfo[] = [
  effect("flash", msg("Flash"), msg("The screen goes white for a frame, then clears, like a camera flash.")),
  effect("brightHit", msg("Bright hit"), msg("The game lights up for a moment, for a kill or a big hit.")),
  effect("blurHit", msg("Blur hit"), msg("One blurred, bright frame that snaps back into focus, on a hit or a beat.")),
  effect("blackWhite", msg("Black and white"), msg("Take the colour out of the shot.")),
  effect("slowMotion", msg("Slow motion"), msg("Slow a moment down, then back up to speed.")),
  effect("motionBlur", msg("Motion blur"), msg("Smooth blur on fast movement, in the footage and from zooms and shakes, like a real camera shutter.")),
  effect("fade", msg("Fade"), msg("Fade in from black or white, or fade out to it.")),
  effect("blur", msg("Blur"), msg("Bring the shot into focus, or let it drift out.")),
  effect("glow", msg("Glow"), msg("Soft light around the bright parts of the shot.")),
  effect("vignette", msg("Vignette"), msg("Darken the edges to draw the eye to the middle.")),
  effect("bars", msg("Cinematic bars"), msg("Black bars that slide in for a film look.")),
  effect("rgbSplit", msg("RGB split"), msg("Red and blue edges, like a lens that splits colour.")),
];

const zoom = (id: EffectTileId, on: AimAt, label: string, summary: string): EffectInfo => ({ id, kind: "zoomIn", label, summary, options: () => ({ ...effectDefaults.zoomIn, on }) });

const CAMERA: EffectInfo[] = [
  zoom("faceZoom", "face", msg("Face zoom"), msg("The facecam grows over the game for a reaction, then goes back.")),
  zoom("gameZoom", "game", msg("Game zoom"), msg("Zoom in on the crosshair while the facecam stays put.")),
  zoom("punchIn", "all", msg("Punch in"), msg("Zoom the whole picture in on a moment, then back out.")),
  effect("zoomOut", msg("Zoom out"), msg("Start close, then pull back to the whole picture. Good for an opening.")),
  effect("slowZoom", msg("Slow zoom"), msg("Creep in slowly while something is about to happen, then cut back.")),
  effect("fullFace", msg("Full face"), msg("The facecam fills the screen for a reaction.")),
  effect("autoZoom", msg("Auto zoom"), msg("Punch in wherever your voice lands, across the whole clip.")),
  effect("shake", msg("Shake"), msg("Shake the shot on a hit, a drop or a punchline.")),
];

/** By the tab each is in. */
export const EFFECT_GROUPS: { label: string; effects: EffectInfo[] }[] = [
  { label: msg("Effects"), effects: PICTURE },
  { label: msg("Animate"), effects: CAMERA },
];

const EFFECTS = [...PICTURE, ...CAMERA];

const RETIRED: Record<(typeof RETIRED_EFFECTS)[number], string> = {
  zoomBlur: msg("Zoom blur"),
  handheld: msg("Handheld"),
  pulse: msg("Pulse"),
  glitch: msg("Glitch"),
  lightLeak: msg("Light leak"),
};

const ZOOM_TILES: Record<AimAt, EffectTileId> = { face: "faceZoom", game: "gameZoom", all: "punchIn" };

const tileOf = (found: FoundEffect): string => (found.kind === "zoomIn" ? ZOOM_TILES[found.options.on] : found.kind);

export const effectLabel = (found: FoundEffect): string => EFFECTS.find((info) => info.id === tileOf(found))?.label ?? RETIRED[found.kind as keyof typeof RETIRED] ?? "";

export function effectFailed(reason: EffectFailure) {
  if (reason === "no-scene") toast(t("Open a project first."));
  else if (reason === "too-short") toast(t("Not enough clip left"), { description: t("Move the playhead earlier, or pick a shorter length.") });
  else if (reason === "no-face") toast(t("No facecam to fill the screen with"), { description: t("Put the video in a layout with a facecam first, in Layouts.") });
  else if (reason === "no-video") toast(t("Pick a video clip"), { description: t("Slow motion changes a clip's own speed, so it needs a clip, not a group.") });
  else toast(t("No clip here"), { description: t("Select a clip, or move the playhead over one.") });
}

export async function pickEffect(world: World, { id, kind, options }: EffectInfo): Promise<void> {
  endTryOut(world);
  if (kind === "autoZoom") return void (await runAutoZoom(world));
  const result = addEffect(world, kind, options?.() as never);
  if (!result.ok) return effectFailed(result.reason);
  if (id === "faceZoom" && aimedAt(result.entity) !== "face") {
    toast(t("Zoomed the whole picture"), { description: t("To zoom only the face, put the video in a layout with a facecam first, in Layouts.") });
  }
}

/** Everything that changes the picture but the camera moves, which are in Animate. */
export function EffectsPanel() {
  const world = useWorld();
  const selection = useSelection();
  const onLayer = useDerived(() => selection.nodes().length > 0 && selectedHost(world) !== null);

  return (
    <div class="flex min-h-0 flex-1 flex-col overflow-y-auto text-sm text-foreground">
      <Show when={onLayer()}>
        <p class="px-2 pt-1 pb-2 text-xs text-muted-foreground">{t("Effects you pick go on the selected adjustment layer.")}</p>
      </Show>
      <EffectTiles effects={PICTURE} />
    </div>
  );
}

export function CameraMoves() {
  return <EffectTiles effects={CAMERA} />;
}

function EffectTiles(props: { effects: EffectInfo[] }) {
  const world = useWorld();
  const selection = useSelection();
  const shots = useOwnShots();
  const [busy, setBusy] = createSignal(false);

  const current = useSettled((): string | null => {
    const nodes = selection.nodes();
    const found = nodes.length === 1 ? effectOf(world, nodes[0]!) : null;
    return found && tileOf(found);
  });

  const point = useTryOut<EffectInfo>(({ kind, options }) => tryEffect(world, kind, options?.()));

  const handlePick = async (info: EffectInfo) => {
    if (busy()) return;
    setBusy(true);
    await pickEffect(world, info).finally(() => setBusy(false));
  };

  return (
    <ShotGrid>
      <For each={props.effects}>
        {(info) => (
          <EffectTile
            id={info.id}
            shots={shots()}
            label={t(info.label)}
            title={t(info.summary)}
            selected={current() === info.id}
            onPoint={(on) => point(info, on)}
            onClick={() => void handlePick(info)}
          />
        )}
      </For>
    </ShotGrid>
  );
}
