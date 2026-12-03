/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, createEffect, createMemo, createSignal, on, onMount } from "solid-js";
import { toast } from "somoto";

import { Icon } from "@/components/ui/icon";
import { SwitchRow, fieldControl } from "@/components/publish/controls";
import { MoreOptions, Row, Segmented } from "@/components/sidebar-left/extension-ui";
import { createKillfeedFeed, EffectToggles, KillList } from "@/components/sidebar-left/killfeed-feed";
import { ANIMATIONS, foundSpec, KillFields, NAMES, ownName, type FeedKill } from "@/components/sidebar-left/killfeed-panel";
import { findKillsInFile } from "@/engine/kill-scan";
import { clipLength, cutAt, toBroadcast, toClipTime } from "@/lib/clip-cuts";
import { clock, killMotion, readClock, type ClipEdit, type ClipKill } from "@/lib/clip-studio";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { KILLFEED_HEIGHT, KILLFEED_MAX_KILLS, renderKillfeed } from "@/lib/killfeed";
import { killfeedAgent } from "@/lib/killfeed-assets";
import { plain } from "@/lib/killfeed-feed";

import { clipMedia } from "./clip-media";

import type { StreamVideo } from "@/lib/stream-clips";

type TabProps = {
  video: StreamVideo;
  clip: ClipEdit;
  update(change: (clip: ClipEdit) => void): void;
};

/** One clip is read at a time; the tab shows how far it is while it stays on that clip. */
const [reading, setReading] = createSignal<{ id: string; progress: number } | null>(null);

/** How far the clip's kills are read, 0 to 1; null when they aren't being read. */
export const killsProgress = (id: string): number | null => (reading()?.id === id ? reading()!.progress : null);

/** Reads the clip's kills off the video and turns its killfeed on when there are some; false when it didn't read. `me` names you. */
export async function findClipKills(video: StreamVideo, clip: ClipEdit, update: TabProps["update"], me?: string): Promise<boolean> {
  if (reading()) return false;
  setReading({ id: clip.id, progress: 0 });
  try {
    const media = await clipMedia(video, clip);
    const found = await findKillsInFile(media.file, media.at(clip.range.start), media.at(clip.range.end), (progress) => setReading({ id: clip.id, progress }));
    const kills: ClipKill[] = found.map((kill) => ({ ...foundSpec(kill, me), at: kill.at - media.at(0) }));
    update((edited) => {
      edited.killfeed = { ...edited.killfeed, on: kills.length > 0, looked: true, kills };
    });
    if (!kills.length) toast(t("No kills found"), { description: t("Kills are read from Valorant's killfeed in the top right of the video, so it has to show there.") });
    return true;
  } catch (error) {
    toast.error(t("Could not read the video"), { description: (error as Error).message });
    return false;
  } finally {
    setReading(null);
  }
}

export function KillfeedTab(props: TabProps) {
  const [open, setOpen] = createSignal(false);
  const [version, setVersion] = createSignal(0);
  const shown = () => !!props.clip.killfeed?.on;
  const busy = () => reading()?.id === props.clip.id;

  // The list edits a feed of its own, made again when another clip opens or new kills are read, here or by picking the Killfeed layout.
  const feed = createMemo(
    on([() => props.clip.id, version, () => props.clip.killfeed?.looked], () => {
      const kills = props.clip.killfeed?.kills ?? [];
      if (!kills.length) return null;
      const made = createKillfeedFeed<FeedKill>(plain(kills[0]!));
      made.replace(plain(kills));
      return made;
    }),
  );

  createEffect(
    on(
      () => feed() && JSON.stringify(feed()!.entries()),
      (edited) => {
        if (!edited || edited === JSON.stringify(props.clip.killfeed?.kills ?? [])) return;
        const kills = JSON.parse(edited) as FeedKill[];
        props.update((clip) => {
          if (clip.killfeed) clip.killfeed.kills = kills.map((kill) => ({ ...kill, at: kill.at ?? clip.start }));
        });
      },
    ),
  );

  const find = async () => {
    const { clip } = props;
    const read = await findClipKills(props.video, clip, props.update, feed() ? ownName(feed()!) : undefined);
    if (read && props.clip.id === clip.id) {
      setOpen(false);
      setVersion((n) => n + 1);
    }
  };

  // Read once, the first time a clip's killfeed is looked at.
  onMount(() => {
    if (!props.clip.killfeed?.looked) void find();
  });
  createEffect(
    on(
      () => props.clip.id,
      () => {
        if (!props.clip.killfeed?.looked) void find();
      },
      { defer: true },
    ),
  );

  const setKillfeed = (change: Partial<NonNullable<ClipEdit["killfeed"]>>) =>
    props.update((clip) => {
      if (clip.killfeed) Object.assign(clip.killfeed, change);
    });

  const length = () => clipLength(props.clip);
  const inClip = (at: number | undefined) => at !== undefined && at >= props.clip.start && at < props.clip.end && !cutAt(props.clip, at);

  return (
    <>
      <SwitchRow
        label={t("Killfeed")}
        description={t("Your kills, read off Valorant's killfeed in the stream.")}
        checked={shown()}
        disabled={!props.clip.killfeed?.kills.length}
        onChange={(checked) =>
          props.update((clip) => {
            if (clip.killfeed) clip.killfeed.on = checked;
          })
        }
      />

      <button
        type="button"
        class="flex h-8 w-full min-w-0 items-center justify-center gap-1.5 rounded-md bg-secondary px-2 text-xs text-foreground transition-colors hover:bg-secondary-hover focus-ring disabled:opacity-60"
        disabled={!!reading()}
        onClick={() => void find()}
      >
        <Icon name={busy() ? "spinner-loader" : "search"} class={cx("-ml-1 size-5 shrink-0", busy() && "animate-spin")} />
        <span class="min-w-0 truncate tabular-nums">
          {busy()
            ? t("Reading the video… {percent}%", { percent: Math.round((reading()?.progress ?? 0) * 100) })
            : props.clip.killfeed?.looked
              ? t("Find kills again")
              : t("Find kills in the video")}
        </span>
      </button>

      <Show when={props.clip.killfeed?.looked && !props.clip.killfeed.kills.length && !busy()}>
        <p class="text-xs text-muted-foreground">{t("No kills found")}</p>
      </Show>

      <Show when={feed()}>
        {(current) => (
          <div class="flex flex-col gap-3" classList={{ "opacity-50": !shown() }}>
            <KillList
              feed={current()}
              open={open()}
              onOpenChange={setOpen}
              draw={(entry, scale) => renderKillfeed(props.clip.killfeed?.names === "agents" ? agentsShown(entry) : entry, scale)}
              scale={1 / KILLFEED_HEIGHT}
              at={(entry) => (entry.at === undefined ? undefined : toClipTime(props.clip, entry.at))}
              next={(copy) => {
                copy.kills = Math.min(KILLFEED_MAX_KILLS, copy.kills + 1);
                copy.at = Math.min(props.clip.end - 0.5, (copy.at ?? props.clip.start) + 1);
              }}
            >
              <KillFields feed={current()} names={() => props.clip.killfeed?.names ?? "players"} />
              <Row label={t("Time")}>
                <KillTime
                  value={toClipTime(props.clip, current().spec().at ?? props.clip.start)}
                  length={length()}
                  onChange={(seconds) => current().set("at", toBroadcast(props.clip, seconds))}
                />
              </Row>
              <Show when={!inClip(current().spec().at)}>
                <p class="text-xs text-muted-foreground">{t("Outside the clip, so it isn't shown.")}</p>
              </Show>
            </KillList>

            <MoreOptions>
              <Row label={t("Names")}>
                <Segmented options={NAMES} value={props.clip.killfeed?.names ?? "players"} onChange={(names) => setKillfeed({ names })} label={t("Names")} />
              </Row>
              <Row label={t("Animation")}>
                <Segmented options={ANIMATIONS} value={killMotion(props.clip).animation} onChange={(animation) => setKillfeed({ animation })} />
              </Row>
              <EffectToggles placement={{ layout: "valorant", ...killMotion(props.clip) }} onChange={(key, on) => setKillfeed({ [key]: on })} />
            </MoreOptions>
          </div>
        )}
      </Show>
    </>
  );
}

const agentsShown = (entry: FeedKill): FeedKill => ({
  ...entry,
  killer: { ...entry.killer, name: killfeedAgent(entry.killer.agent)?.name ?? entry.killer.agent },
  victim: { ...entry.victim, name: killfeedAgent(entry.victim.agent)?.name ?? entry.victim.agent },
});

/** Seconds into the clip, typed the way the trim fields take them. */
function KillTime(props: { value: number; length: number; onChange(seconds: number): void }) {
  const commit = (input: HTMLInputElement) => {
    const seconds = readClock(input.value);
    if (seconds === null) input.value = clock(props.value, true);
    else props.onChange(Math.min(Math.max(0, props.length - 0.1), Math.max(0, seconds)));
  };
  return (
    <input
      type="text"
      class={cx(fieldControl, "tabular-nums")}
      value={clock(props.value, true)}
      aria-label={t("Time")}
      onChange={(event) => commit(event.currentTarget)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
}
