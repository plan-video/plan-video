/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The clips Clip Studio found, to add to this project: those of the stream it was made from, or of the last one looked in.

import { For, Match, Show, Switch, createEffect, createMemo, createResource, createSignal } from "solid-js";
import { useNavigate } from "@solidjs/router";
import ChevronDownIcon from "lucide-solid/icons/chevron-down";
import MessageSquareIcon from "lucide-solid/icons/message-square";
import ScissorsIcon from "lucide-solid/icons/scissors";

import { runningScan } from "@/components/clips/background-scan";
import { Still } from "@/components/clips/clip-card";
import { ChannelPicture } from "@/components/clips/channels";
import { StoryboardThumb } from "@/components/clips/clip-list";
import { clipMedia } from "@/components/clips/clip-media";
import { quietTitle } from "@/components/clips/stream-picker";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuGroupLabel, DropdownMenuItem, DropdownMenuPortal, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Icon } from "@/components/ui/icon";
import { agoOf } from "@/components/vods/vod-shared";
import { useAuth } from "@/context/auth";
import { useProject } from "@/context/project";
import { appRoute } from "@/hooks/use-project-route";
import { calmTitle } from "@/lib/calm-title";
import { isChat } from "@/lib/clip-chat";
import { clipLength, keptPieces } from "@/lib/clip-cuts";
import { isViewerClip, loadStreams, pictureMoment, type ClipEdit, type ClipStream } from "@/lib/clip-studio";
import { isUploads } from "@/lib/clip-uploads";
import { cx } from "@/lib/cva";
import { askForAccount, inGuestMode } from "@/lib/guest";
import { intlLocale, t } from "@/lib/i18n";
import { loadStreamChannels, streamChannels } from "@/lib/stream-channels";
import { fetchStretch } from "@/lib/stream-clips";

import { ClipTile, ClipsLoading, type ClipAdder } from "./clip-tile";
import { ClipViewer, type WatchableClip } from "./clip-viewer";
import { MEDIA_GRID, MEDIA_GRID_CLASS, MediaNotice } from "./media-tile";

import type { Asset } from "@plan.video/assets";

const MOST_STREAMS = 20;
const STREAM_ROW = "shrink-0 gap-2! rounded-lg! px-1.5! pointer-coarse:h-10!";

/** Kept while another tab is open. */
const [picked, setPicked] = createSignal<string>();

const shown = (stream: ClipStream) => stream.clips.filter((clip) => !clip.hidden && !clip.file);
// An upload is a project's own video, and a viewer's clip opened alone is under Twitch clips.
const withClips = (streams: ClipStream[]) => streams.filter((stream) => !isUploads(stream.video.id) && !isViewerClip(stream.video.id) && shown(stream).length);
const ADDED = "stream-clip";

/** Whether a project was made from a stream's clip, or has had one added, with that stream still here to list. */
export async function hasStreamClip(userId: string | undefined, projectId: string, assets: Asset[]): Promise<boolean> {
  const streams = withClips(await loadStreams(userId));
  if (streams.some((stream) => stream.clips.some((clip) => clip.project?.key === projectId))) return true;
  return streams.length > 0 && assets.some((asset) => asset.generation?.key.startsWith(`{"type":"${ADDED}"`));
}

const nameOf = (stream: ClipStream) => (isChat(stream.video.id) ? t("Clips from chat") : calmTitle(quietTitle(stream.video.title)) || stream.video.channel || t("Untitled"));
const shortNameOf = (stream: ClipStream) => (!isChat(stream.video.id) && stream.video.channel) || nameOf(stream);

const startOf = (stream: ClipStream) => Date.parse(stream.video.createdAt ?? "") || 0;

const ChatMark = () => (
  <span class="grid size-5 shrink-0 place-items-center">
    <MessageSquareIcon class="size-4 text-muted-foreground" />
  </span>
);

export function StreamClipsPanel(props: { adder: ClipAdder }) {
  const auth = useAuth();
  const project = useProject();
  const navigate = useNavigate();
  const [watching, setWatching] = createSignal<WatchableClip | null>(null);

  createEffect(() => loadStreamChannels(auth.user()?.id));
  const pictureOf = (entry: ClipStream) =>
    streamChannels().find((channel) => channel.source === (entry.video.source ?? "twitch") && channel.name.toLowerCase() === entry.video.channel?.toLowerCase())?.picture ?? null;

  // Read again once a scan ends: its clips are saved just before.
  const [saved] = createResource(
    () => ({ user: auth.user()?.id, scanning: !!runningScan() }),
    ({ user }) => loadStreams(user),
  );
  // Read before it's there, a resource blanks the whole editor: its nearest Suspense is around it.
  const read = () => (saved.state === "ready" || saved.state === "refreshing" ? saved.latest : []);
  const streams = createMemo(() => withClips(read()));
  const stream = createMemo(() => {
    const own = project.clip()?.id;
    return streams().find((entry) => entry.video.id === picked()) ?? streams().find((entry) => own && entry.clips.some((clip) => clip.id === own)) ?? streams()[0];
  });
  const listed = createMemo(() => streams().slice(0, MOST_STREAMS).sort((a, b) => startOf(b) - startOf(a)));
  /** Under whoever streamed them, the streamer with the newest one first. */
  const streamers = createMemo(() => {
    const groups = new Map<string, ClipStream[]>();
    for (const entry of listed()) {
      const key = isChat(entry.video.id) ? entry.video.id : `${entry.video.source ?? "twitch"}:${entry.video.channel.toLowerCase()}`;
      groups.set(key, [...(groups.get(key) ?? []), entry]);
    }
    return [...groups.values()];
  });
  /** With the time of day, when another of that streamer's says the same. */
  const whenOf = (entry: ClipStream) => {
    const ago = agoOf(entry.video.createdAt);
    const twin = ago && listed().some((other) => other !== entry && shortNameOf(other) === shortNameOf(entry) && agoOf(other.video.createdAt) === ago);
    return twin ? `${ago}, ${new Intl.DateTimeFormat(intlLocale(), { timeStyle: "short" }).format(startOf(entry))}` : ago;
  };
  const clips = createMemo(() => {
    const from = stream();
    return from ? shown(from).sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.start - b.start) : [];
  });
  const findClips = () => (inGuestMode() ? askForAccount({ reason: "clips" }) : navigate(appRoute("clips")));

  return (
    <div class="flex min-h-0 flex-1 flex-col text-foreground">
      <Show when={runningScan()}>
        {(scan) => (
          <p class="flex shrink-0 items-center gap-1 px-2 pb-2 text-xs text-muted-foreground" role="status">
            <Icon name="spinner-loader" class="size-5 shrink-0 animate-spin" />
            <span class="min-w-0 truncate">{[t("Finding clips"), quietTitle(scan().video?.title ?? scan().shown?.title ?? "")].filter(Boolean).join(" · ")}</span>
          </p>
        )}
      </Show>
      <Show when={stream()}>
        {(from) => (
          <div class="shrink-0 px-2 pb-3">
            <DropdownMenu placement="bottom-start">
              <DropdownMenuTrigger as="button" type="button" aria-label={`${t("Stream")}: ${nameOf(from())}, ${shortNameOf(from())}`} title={nameOf(from())} class="flex h-7 w-full min-w-0 items-center gap-2 rounded-md bg-input px-2.75 text-xs outline-none transition-colors hover:bg-secondary-hover focus-ring data-expanded:bg-secondary-hover">
                <Show when={!isChat(from().video.id)} fallback={<ChatMark />}>
                  <ChannelPicture channel={{ source: from().video.source ?? "twitch", picture: pictureOf(from()) }} />
                </Show>
                <span class="min-w-0 truncate font-450">{nameOf(from())}</span>
                <span class="shrink-0 text-muted-foreground">{agoOf(from().video.createdAt)}</span>
                <ChevronDownIcon class="ml-auto size-3.5 shrink-0 text-muted-foreground" />
              </DropdownMenuTrigger>
              <DropdownMenuPortal>
                <DropdownMenuContent class="w-(--kb-popper-anchor-width) min-w-56 gap-0! p-1!">
                  <div class="flex max-h-80 flex-col gap-2 overflow-y-auto">
                    <For each={streamers()}>
                      {(group) => (
                        <DropdownMenuGroup class="flex shrink-0 flex-col gap-0.5">
                          <Show when={!isChat(group[0].video.id)}>
                            <DropdownMenuGroupLabel class="my-0 flex h-7 items-center gap-2 px-1.5 text-xs">
                              <ChannelPicture channel={{ source: group[0].video.source ?? "twitch", picture: pictureOf(group[0]) }} />
                              <span class="min-w-0 truncate">{shortNameOf(group[0])}</span>
                            </DropdownMenuGroupLabel>
                          </Show>
                          <For each={group}>
                            {(entry) => {
                              const current = () => entry.video.id === from().video.id;
                              return (
                                <DropdownMenuItem tone="neutral" title={nameOf(entry)} aria-current={current() || undefined} class={cx(STREAM_ROW, !isChat(entry.video.id) && "pl-8.5!", current() && "bg-input!")} onSelect={() => setPicked(entry.video.id)}>
                                  <Show when={isChat(entry.video.id)}>
                                    <ChatMark />
                                  </Show>
                                  <span class="min-w-0 flex-1 truncate font-450">{nameOf(entry)}</span>
                                  <span class="shrink-0 text-muted-foreground">{whenOf(entry)}</span>
                                </DropdownMenuItem>
                              );
                            }}
                          </For>
                        </DropdownMenuGroup>
                      )}
                    </For>
                  </div>
                  <DropdownMenuSeparator class="my-1" />
                  <DropdownMenuItem tone="neutral" class={STREAM_ROW} onSelect={findClips}>
                    <Icon name="plus-add" class="size-5" />
                    {t("Add a stream")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenuPortal>
            </DropdownMenu>
          </div>
        )}
      </Show>
      <div class="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        <Switch>
          <Match when={stream()} keyed>
            {(from) => (
              <ul class={MEDIA_GRID_CLASS} style={MEDIA_GRID}>
                <For each={clips()}>{(clip) => <FoundClip stream={from} clip={clip} adder={props.adder} onWatch={setWatching} />}</For>
              </ul>
            )}
          </Match>
          <Match when={!saved.loading && !runningScan()}>
            <MediaNotice icon={ScissorsIcon} title={t("Find clips in a stream with Clip Studio, and they show up here to add to your video.")}>
              <Button variant="secondary" class="px-3" onClick={findClips}>{t("Find clips")}</Button>
            </MediaNotice>
          </Match>
          <Match when={saved.loading}>
            <ClipsLoading />
          </Match>
        </Switch>
      </div>
      <Show when={watching()} keyed>
        {(clip) => <ClipViewer clip={clip} onClose={() => setWatching(null)} />}
      </Show>
    </div>
  );
}

function FoundClip(props: { stream: ClipStream; clip: ClipEdit; adder: ClipAdder; onWatch(clip: WatchableClip): void }) {
  // Plain values: a clip being watched outlives its tile, when a scan ends and the list is read again.
  const { clip, adder } = props;
  /** One chat made live is read from a clip of its own. */
  const video = clip.video ?? props.stream.video;
  const title = calmTitle(quietTitle(clip.title.trim())) || t("Clip");
  const key = JSON.stringify({ type: ADDED, vod: video.id, range: [clip.range.start, clip.range.end] });
  const still = video.storyboard ? undefined : clip.thumb;
  const picture = () => (
    <>
      <StoryboardThumb board={video.storyboard} seconds={pictureMoment(clip)} still={still} class="absolute inset-0 size-full rounded-none" />
      <Show when={!still || still.startsWith("data:")}>
        <Still vod={video.id} seconds={pictureMoment(clip)} />
      </Show>
    </>
  );
  const adding = () => adder.adding(key);
  const add = () => void adder.add({ key, title, game: video.game, parts: keptPieces(clip), load: (signal) => clipMedia(video, clip, signal) });
  const load = async (signal: AbortSignal) => {
    const { file, offset } = await fetchStretch(video, clip.start, clip.end, { signal, preview: 720 });
    return { file, at: (seconds: number) => offset + seconds - clip.start };
  };

  return (
    <ClipTile
      title={title}
      score={clip.score}
      about={clip.reason}
      seconds={clipLength(clip)}
      picture={picture()}
      adding={adding()}
      used={adder.used(key)}
      onWatch={() => props.onWatch({ title, detail: [shortNameOf(props.stream), agoOf(video.createdAt)].filter(Boolean).join(" · "), picture, parts: keptPieces(clip), load, adding, add })}
      onAdd={add}
    />
  );
}
