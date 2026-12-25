/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, type JSX } from "solid-js";
import { useWorld } from "@plan.video/koota-solid";
import { Name } from "@plan.video/runtime";

import { VolumeRow } from "@/components/clips/inspector-parts";
import { CleanupControls } from "@/components/editor/sound-controls";
import { sceneSounds, setShare, shareOf, type SceneSounds } from "@/engine/clip-sound";
import { useDerived } from "@/engine/hooks";
import { t } from "@/lib/i18n";

import type { Entity } from "koota";

const same = (a: Entity[], b: Entity[]) => a.length === b.length && a.every((entity, i) => entity === b[i]);

/** How loud everything heard in the video plays. */
export function MixPanel() {
  const world = useWorld();
  const sounds = useDerived((): SceneSounds => sceneSounds(world), (a, b) => same(a.original, b.original) && same(a.added, b.added));
  const original = () => sounds().original;
  const added = () => sounds().added;

  return (
    <div class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-2 pt-1 pb-3 text-sm text-foreground">
      <Show when={original().length}>
        <Part title={t("Original audio")}>
          <Loudness label={t("Volume")} clips={original()} />
          <CleanupControls clips={original()} />
        </Part>
      </Show>
      <Show when={added().length}>
        <Part title={t("Added sounds")}>
          <For each={added()}>{(clip) => <Added clip={clip} />}</For>
        </Part>
      </Show>
      <Show when={!original().length && !added().length}>
        <p class="px-4 py-5 text-center text-xs text-balance text-muted-foreground">{t("Nothing in this video has sound yet.")}</p>
      </Show>
    </div>
  );
}

function Part(props: { title: string; children: JSX.Element }) {
  return (
    <section class="flex flex-col gap-3 border-border not-first:border-t not-first:pt-4">
      <h3 class="text-xs font-medium">{props.title}</h3>
      {props.children}
    </section>
  );
}

function Added(props: { clip: Entity }) {
  const name = useDerived(() => props.clip.get(Name)?.value ?? "");
  return <Loudness label={name() || t("Audio")} clips={[props.clip]} />;
}

function Loudness(props: { label: string; clips: Entity[] }) {
  const world = useWorld();
  const share = useDerived(() => (props.clips[0]?.isAlive() ? shareOf(props.clips[0]) : 0));
  return (
    <VolumeRow
      label={props.label}
      value={share()}
      muted={t("Muted")}
      onChange={(next) => {
        for (const clip of props.clips) setShare(world, clip, next);
      }}
    />
  );
}
