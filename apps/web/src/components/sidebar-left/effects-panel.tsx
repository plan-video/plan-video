/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createSignal } from "solid-js";
import { toast } from "somoto";
import { useWorld } from "@plan.video/koota-solid";

import { EffectIcon } from "@/components/editor/effect-icon";
import { EffectPreview } from "@/components/editor/effect-preview";
import { PresetGrid, PresetSection, PresetTile } from "@/components/ui/preset-tile";
import { addEffect, effectOf, selectedHost, type EffectFailure, type EffectKind } from "@/engine/effects";
import { useDerived, useSelection, useSettled, useTryOut } from "@/engine/hooks";
import { tryEffect } from "@/engine/try-effects";
import { endTryOut } from "@/engine/try-out";
import { msg, t } from "@/lib/i18n";
import { runAutoZoom } from "./auto-zoom-panel";

import type { World } from "koota";

type EffectInfo = { kind: EffectKind; label: string; summary: string };

export const EFFECT_GROUPS: { label: string; colour: string; effects: EffectInfo[] }[] = [
  {
    label: msg("Camera"),
    colour: "bg-[#2f7fd6]",
    effects: [
      { kind: "zoomIn", label: msg("Zoom in"), summary: msg("Push in on a moment, then back out.") },
      { kind: "autoZoom", label: msg("Auto zoom"), summary: msg("Punch in wherever your voice lands, across the whole clip.") },
      { kind: "slowZoom", label: msg("Slow zoom"), summary: msg("A slow push in or out that keeps a still shot moving.") },
      { kind: "zoomBlur", label: msg("Zoom blur"), summary: msg("A fast zoom with motion blur, for a hit or a reveal.") },
      { kind: "shake", label: msg("Shake"), summary: msg("Shake the shot on a hit, a drop or a punchline.") },
      { kind: "handheld", label: msg("Handheld"), summary: msg("A gentle drift, as if the camera were held by hand.") },
      { kind: "pulse", label: msg("Pulse"), summary: msg("Bump the shot in time with the beat.") },
      { kind: "slowMotion", label: msg("Slow motion"), summary: msg("Slow a moment down, then back up to speed.") },
      { kind: "motionBlur", label: msg("Motion blur"), summary: msg("Smooth blur on fast movement, in the footage and from zooms and shakes, like a real camera shutter.") },
    ],
  },
  {
    label: msg("Moments"),
    colour: "bg-[#d9782d]",
    effects: [
      { kind: "flash", label: msg("Flash"), summary: msg("A flash of white or black, on a beat or a cut.") },
      { kind: "fade", label: msg("Fade"), summary: msg("Fade in from black or white, or fade out to it.") },
      { kind: "glitch", label: msg("Glitch"), summary: msg("Colour split and jumps, like a broken signal.") },
      { kind: "blur", label: msg("Blur"), summary: msg("Bring the shot into focus, or let it drift out.") },
    ],
  },
  {
    label: msg("Looks"),
    colour: "bg-[#7a5bc4]",
    effects: [
      { kind: "rgbSplit", label: msg("RGB split"), summary: msg("Red and blue edges, like a lens that splits colour.") },
      { kind: "glow", label: msg("Glow"), summary: msg("Soft light around the bright parts of the shot.") },
      { kind: "lightLeak", label: msg("Light leak"), summary: msg("Warm light that drifts across, like old film.") },
      { kind: "vignette", label: msg("Vignette"), summary: msg("Darken the edges to draw the eye to the middle.") },
      { kind: "blackWhite", label: msg("Black and white"), summary: msg("Take the colour out of the shot.") },
      { kind: "bars", label: msg("Cinematic bars"), summary: msg("Black bars that slide in for a film look.") },
    ],
  },
];

export const EFFECTS: EffectInfo[] = EFFECT_GROUPS.flatMap((group) => group.effects);

export function effectFailed(reason: EffectFailure) {
  if (reason === "no-scene") toast(t("Open a project first."));
  else if (reason === "too-short") toast(t("Not enough clip left"), { description: t("Move the playhead earlier, or pick a shorter length.") });
  else if (reason === "no-video") toast(t("Pick a video clip"), { description: t("Slow motion changes a clip's own speed, so it needs a clip, not a group.") });
  else toast(t("No clip here"), { description: t("Select a clip, or move the playhead over one.") });
}

export async function pickEffect(world: World, kind: EffectKind): Promise<void> {
  endTryOut(world);
  if (kind === "autoZoom") return void (await runAutoZoom(world));
  const result = addEffect(world, kind);
  if (!result.ok) effectFailed(result.reason);
}

/** The camera moves are in Animate; everything else that changes the picture is in Effects. */
const CAMERA = EFFECT_GROUPS.slice(0, 1);
const PICTURE = EFFECT_GROUPS.slice(1);

export function EffectsPanel() {
  return (
    <div class="flex min-h-0 flex-1 flex-col overflow-y-auto text-sm text-foreground">
      <EffectTiles groups={PICTURE} adjustment />
    </div>
  );
}

export function CameraMoves() {
  return <EffectTiles groups={CAMERA} />;
}

function EffectTiles(props: { groups: typeof EFFECT_GROUPS; adjustment?: boolean }) {
  const world = useWorld();
  const selection = useSelection();
  const [busy, setBusy] = createSignal(false);

  const current = useSettled(() => {
    const nodes = selection.nodes();
    return nodes.length === 1 ? (effectOf(world, nodes[0]!)?.kind ?? null) : null;
  });
  const onLayer = useDerived(() => selection.nodes().length > 0 && selectedHost(world) !== null);

  const { point, missed } = useTryOut<EffectKind>((kind) => tryEffect(world, kind));

  const handlePick = async (kind: EffectKind) => {
    if (busy()) return;
    setBusy(true);
    await pickEffect(world, kind).finally(() => setBusy(false));
  };

  return (
    <div class="flex flex-col gap-4 px-2 pt-1 pb-3">
      <Show when={props.adjustment && onLayer()}>
        <p class="text-xs text-muted-foreground">{t("Effects you pick go on the selected adjustment layer.")}</p>
      </Show>
      <For each={props.groups}>
        {(group) => (
          <PresetSection title={t(group.label)}>
            <PresetGrid dense>
              <For each={group.effects}>
                {(effect) => (
                  <PresetTile
                    framed
                    aspect="1 / 0.95"
                    label={t(effect.label)}
                    title={t(effect.summary)}
                    selected={current() === effect.kind}
                    still={missed() !== effect.kind}
                    onPoint={(on) => point(effect.kind, on)}
                    onClick={() => void handlePick(effect.kind)}
                  >
                    {(playing) => (
                      <Show
                        when={playing}
                        fallback={<span class="absolute inset-0 grid place-items-center"><EffectIcon kind={effect.kind} class={group.colour} /></span>}
                      >
                        <EffectPreview kind={effect.kind} />
                      </Show>
                    )}
                  </PresetTile>
                )}
              </For>
            </PresetGrid>
          </PresetSection>
        )}
      </For>
    </div>
  );
}
