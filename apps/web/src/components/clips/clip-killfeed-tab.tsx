/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import ArrowRightToLine from "lucide-solid/icons/arrow-right-to-line";
import { Show, createEffect, createMemo, createSignal, on, untrack } from "solid-js";
import { toast } from "somoto";

import { Icon } from "@/components/ui/icon";
import { SwitchRow, fieldControl } from "@/components/publish/controls";
import { MoreOptions, Row, Segmented } from "@/components/sidebar-left/extension-ui";
import { createKillfeedFeed, EffectToggles, KillList, type KillfeedFeed } from "@/components/sidebar-left/killfeed-feed";
import { SliderRow } from "@/components/ui/slider-row";
import { ANIMATIONS, foundSpec, KillFields, NAMES, ownName, type FeedKill } from "@/components/sidebar-left/killfeed-panel";
import { findKillsInFile } from "@/engine/kill-scan";
import { clipLength, cutAt, toBroadcast, toClipTime } from "@/lib/clip-cuts";
import { KILL_SIZE, clock, killMotion, killPlace, readClock, type ClipEdit, type ClipKill } from "@/lib/clip-studio";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { DEFAULT_KILLFEED, KILLFEED_HEIGHT, KILLFEED_MAX_KILLS, renderKillfeed } from "@/lib/killfeed";
import { killfeedAgent } from "@/lib/killfeed-assets";
import { plain } from "@/lib/killfeed-feed";

import { clipMedia } from "./clip-media";
import { AutoValue } from "./inspector-parts";

import type { StreamVideo } from "@/lib/stream-clips";

type TabProps = {
  video: StreamVideo;
  clip: ClipEdit;
  update(change: (clip: ClipEdit) => void): void;
  /** The playhead, in broadcast seconds. */
  at?: number;
  onSeek?(at: number): void;
};

export const KILLFEED_EXTENSION = "valorant-killfeed";

/** One clip is read at a time; the tab shows how far it is while it stays on that clip. */
const [reading, setReading] = createSignal<{ id: string; progress: number } | null>(null);

/** How far the clip's kills are read, 0 to 1; null when they aren't being read. */
export const killsProgress = (id: string): number | null => (reading()?.id === id ? reading()!.progress : null);

/** Your kills in what the clip shows, at broadcast time, read off the video. `me` names you. */
export async function readClipKills(video: StreamVideo, clip: ClipEdit, onProgress: (progress: number) => void, me?: string): Promise<ClipKill[]> {
  const media = await clipMedia(video, clip);
  // Only what the clip shows: its whole range is several times longer, and the kills are wanted as it opens.
  const found = await findKillsInFile(media.file, media.at(clip.start), media.at(clip.end), onProgress);
  // A highlight shows the kills you get, never your death.
  return found.filter((kill) => !kill.death).map((kill) => ({ ...foundSpec(kill, me), at: kill.at - media.at(0) }));
}

/** Reads the clip's kills off the video and turns its killfeed on when there are some; false when it didn't read. `me` names you. */
export async function findClipKills(video: StreamVideo, clip: ClipEdit, update: TabProps["update"], me?: string): Promise<boolean> {
  if (reading()) return false;
  setReading({ id: clip.id, progress: 0 });
  try {
    const kills = await readClipKills(video, clip, (progress) => setReading({ id: clip.id, progress }), me);
    update((edited) => {
      // Kills added by hand stay when the video shows none.
      if (!kills.length && edited.killfeed?.kills.length) edited.killfeed.looked = true;
      else edited.killfeed = { ...edited.killfeed, on: kills.length > 0, looked: true, kills };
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
  const shown = () => !!props.clip.killfeed?.on;
  const busy = () => reading()?.id === props.clip.id;

  // The list edits a feed of its own. Its own edits come back unchanged; kills changed elsewhere (read, moved on the timeline, another clip) make it again.
  let made: { id: string; feed: KillfeedFeed<FeedKill> } | null = null;
  const feed = createMemo(
    on([() => props.clip.id, () => JSON.stringify(props.clip.killfeed?.kills ?? [])], ([id, saved]) => {
      const kills = props.clip.killfeed?.kills ?? [];
      const last = made?.id === id ? made.feed : null;
      if (!kills.length) return (made = null);
      if (last && untrack(() => JSON.stringify(last.entries())) === saved) return last;
      const next = createKillfeedFeed<FeedKill>(plain(kills[0]!));
      next.replace(plain(kills));
      if (last) next.select(untrack(last.selected));
      made = { id, feed: next };
      return next;
    }),
  );

  // The kill opened in the list is shown in the preview.
  const opened = createMemo(() => (open() && feed() ? feed()!.selected() : null));
  createEffect(
    on(
      opened,
      (index) => {
        const at = index === null ? undefined : untrack(() => feed()?.entries()[index]?.at);
        if (at !== undefined && inClip(at)) props.onSeek?.(at);
      },
      { defer: true },
    ),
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
    if (read && props.clip.id === clip.id) setOpen(false);
  };

  const setKillfeed = (change: Partial<NonNullable<ClipEdit["killfeed"]>>) =>
    props.update((clip) => {
      if (clip.killfeed) Object.assign(clip.killfeed, change);
    });

  const length = () => clipLength(props.clip);
  const inClip = (at: number | undefined) => at !== undefined && at >= props.clip.start && at < props.clip.end && !cutAt(props.clip, at);

  // A kill typed in by hand, at the playhead.
  const addKill = () => {
    const at = inClip(props.at) ? props.at! : toBroadcast(props.clip, 0);
    props.update((clip) => {
      clip.killfeed = { ...clip.killfeed, on: true, looked: true, kills: [...(clip.killfeed?.kills ?? []), { ...plain(DEFAULT_KILLFEED), at }] };
    });
    setOpen(true);
  };

  return (
    <>
      <SwitchRow
        label={t("Killfeed")}
        description={t("Your kills, read off Valorant's killfeed in the video or added by hand.")}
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
              ? t("Detect kills again")
              : t("Auto-detect kills")}
        </span>
      </button>

      <Show when={props.clip.killfeed?.looked && !props.clip.killfeed.kills.length && !busy()}>
        <p class="text-xs text-muted-foreground">{t("No kills found")}</p>
      </Show>

      <Show when={!feed() && !busy()}>
        <button
          type="button"
          class="flex h-8 items-center gap-1.5 self-start rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-ring"
          onClick={addKill}
        >
          <Icon name="plus-add" class="size-4" />
          {t("Add a kill")}
        </button>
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
                  onPlayhead={props.at !== undefined && inClip(props.at) ? () => current().set("at", props.at!) : undefined}
                />
              </Row>
              <Show when={!inClip(current().spec().at)}>
                <p class="text-xs text-muted-foreground">{t("Outside the clip, so it isn't shown.")}</p>
              </Show>
            </KillList>

            <div class="grid grid-cols-2 gap-x-6">
              <SliderRow
                label={t("Size")}
                value={Math.round(killPlace(props.clip).size * 100)}
                min={KILL_SIZE.min * 100}
                max={KILL_SIZE.max * 100}
                step={5}
                values={<AutoValue moved={killPlace(props.clip).size !== 1} value={`${Math.round(killPlace(props.clip).size * 100)}%`} onReset={() => setKillfeed({ size: undefined })} />}
                onChange={(percent) => setKillfeed({ size: Math.round(percent) / 100 })}
              />
              <SliderRow
                label={t("Position")}
                value={Math.round((killPlace(props.clip).y ?? 0.15) * 100)}
                min={0}
                max={95}
                values={
                  <AutoValue
                    moved={killPlace(props.clip).y !== null}
                    value={killPlace(props.clip).y === null ? t("Auto") : `${Math.round(killPlace(props.clip).y! * 100)}%`}
                    onReset={() => setKillfeed({ x: null, y: null })}
                  />
                }
                onChange={(percent) => setKillfeed({ x: killPlace(props.clip).x ?? 0.5, y: Math.round(percent) / 100 })}
              />
            </div>

            <MoreOptions>
              <Row label={t("Names")}>
                <Segmented options={NAMES} value={props.clip.killfeed?.names ?? "players"} onChange={(names) => setKillfeed({ names })} label={t("Names")} />
              </Row>
              <Row label={t("Animation")}>
                <Segmented options={ANIMATIONS} value={killMotion(props.clip).animation} onChange={(animation) => setKillfeed({ animation })} />
              </Row>
              <EffectToggles placement={{ layout: "valorant", ...killMotion(props.clip) }} glow={{ on: killMotion(props.clip).glow, onChange: (glow) => setKillfeed({ glow }) }} onChange={(key, on) => setKillfeed({ [key]: on })} />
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

/** Seconds into the clip, typed the way the trim fields take them; ↑ and ↓ step it a tenth (a second with Shift), the button moves it to the playhead. */
function KillTime(props: { value: number; length: number; onChange(seconds: number): void; onPlayhead?: () => void }) {
  const fit = (seconds: number) => Math.round(Math.min(Math.max(0, props.length - 0.1), Math.max(0, seconds)) * 100) / 100;
  const commit = (input: HTMLInputElement) => {
    const seconds = readClock(input.value);
    if (seconds === null) input.value = clock(props.value, true);
    else props.onChange(fit(seconds));
  };
  return (
    <div class="flex min-w-0 items-center gap-1">
      <input
        type="text"
        class={cx(fieldControl, "min-w-0 flex-1 tabular-nums")}
        value={clock(props.value, true)}
        aria-label={t("Time")}
        onChange={(event) => commit(event.currentTarget)}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter") event.currentTarget.blur();
          else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            props.onChange(fit(props.value + (event.key === "ArrowUp" ? 1 : -1) * (event.shiftKey ? 1 : 0.1)));
          }
        }}
      />
      <button
        type="button"
        title={t("Move to the playhead")}
        aria-label={t("Move to the playhead")}
        disabled={!props.onPlayhead}
        class="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-ring disabled:pointer-events-none disabled:opacity-40"
        onClick={() => props.onPlayhead?.()}
      >
        <ArrowRightToLine class="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
