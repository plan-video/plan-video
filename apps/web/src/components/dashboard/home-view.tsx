/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useSearchParams } from "@solidjs/router";
import Clapperboard from "lucide-solid/icons/clapperboard";
import Link2 from "lucide-solid/icons/link";
import SquarePen from "lucide-solid/icons/square-pen";
import Upload from "lucide-solid/icons/upload";
import { For, Show, createMemo, createResource, createSignal, onCleanup, onMount, type JSX } from "solid-js";

import { allPosts, eventsInDays } from "@/components/calendar/store";
import { PostLogos } from "@/components/calendar/post-logos";
import { PLATFORMS, formatDayParts, localDateKey, shiftDay } from "@/components/calendar/utils";
import type { CalendarEvent, StoredEvent } from "@/components/calendar/types";
import { ClipPicker, goodEnough } from "@/components/clips/clip-picker";
import { StoryboardThumb } from "@/components/clips/storyboard-thumb";
import { SourceMark } from "@/components/clips/source-mark";
import { linkSource } from "@/components/clips/sources";
import { UPLOAD_ACCEPT, handOffUploads } from "@/lib/handed-uploads";
import { CardAction, DashboardProjectThumbnail, EachProject } from "@/components/dashboard/shared";
import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { LogoMark } from "@/components/brand/logo";
import { SquirrelAsleep } from "@/components/brand/mascot";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/auth";
import { awaitingApproval } from "@/lib/approval-state";
import { isChat, videoOf } from "@/lib/clip-chat";
import { inMore, isUntouched, loadStreams, type ClipEdit, type ClipStream } from "@/lib/clip-studio";
import { isUploads, needsVideo } from "@/lib/clip-uploads";
import { cx } from "@/lib/cva";
import { intlLocale, rich, t } from "@/lib/i18n";
import { socialConnections } from "@/lib/social-connections";
import { quietTitle, streamPicture } from "@/lib/stream-clips";
import { momentOf } from "@/lib/time-zone";
import type { ProjectRecord } from "@/projects";
import { deliveriesOf, hasFailed, isGoingOut } from "@/components/publish/publisher";

import "./home-view.css";

import { HomeTools } from "./home-tools";
import type { DashboardView } from "./types";
import { parseTimestamp } from "./utils";

type Props = {
  projects: readonly ProjectRecord[];
  clipsOpen: boolean;
  onOpen(view: DashboardView): void;
  onOpenProject(project: ProjectRecord): void;
  onNewProject(): void;
};

const NAME = "truncate text-sm leading-[18px] font-medium text-(--plane-text-primary)";
const FACTS = "truncate text-xs leading-4 text-(--plane-text-tertiary)";
const ROW = "flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left outline-none transition-colors hover:bg-(--plane-layer-transparent-hover) focus-ring";
const ROW_BUTTON =
  "inline-flex h-7 shrink-0 items-center rounded-md bg-(--plane-layer-2) px-2.5 text-sm font-medium text-(--plane-text-primary) shadow-[inset_0_0_0_1px_var(--plane-border-subtle-1)] outline-none transition-colors hover:bg-(--plane-layer-2-hover) focus-ring";
const PILL =
  "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium text-(--plane-text-tertiary) outline-none transition-colors hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary) focus-ring";

const momentOfEvent = (event: Pick<CalendarEvent, "day" | "start" | "allDay">) => momentOf(event.day, event.allDay ? "00:00" : event.start)?.getTime() ?? 0;

function useNow() {
  const [now, setNow] = createSignal(Date.now());
  const timer = setInterval(() => setNow(Date.now()), 60_000);
  onCleanup(() => clearInterval(timer));
  return now;
}

/** One of the page's sections: its title, a way to see more, and what's in it. */
function Panel(props: { title: string; action?: { label: string; onClick(): void }; children: JSX.Element }) {
  return (
    <section class="flex min-w-0 flex-col rounded-lg bg-(--plane-surface-1)">
      <div class="flex h-10 shrink-0 items-center gap-3 pr-1.5 pl-3.5">
        <h2 class="text-sm font-semibold text-(--plane-text-primary)">{props.title}</h2>
        <Show when={props.action}>
          {(action) => (
            <button
              type="button"
              class="ml-auto inline-flex h-7 items-center gap-0.5 rounded-md pr-1 pl-2 text-xs text-(--plane-text-tertiary) outline-none transition-colors hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary) focus-ring"
              onClick={() => action().onClick()}
            >
              {action().label}
              <PlaneIcon name="chevron-right" class="size-3.5" />
            </button>
          )}
        </Show>
      </div>
      {props.children}
    </section>
  );
}

function Thumb(props: { src: string; class?: string }) {
  return (
    <span class={cx("block shrink-0 overflow-hidden rounded-md bg-(--plane-layer-3) shadow-[inset_0_0_0_1px_var(--plane-border-subtle-1)]", props.class)}>
      <img src={props.src} alt="" draggable={false} class="size-full object-cover" />
    </span>
  );
}

function NextLine(props: { onClick(): void; children: JSX.Element }) {
  return (
    <button
      type="button"
      class="flex min-h-8 max-w-full items-center gap-2.5 rounded-md px-2.5 py-1 text-left text-sm text-(--plane-text-tertiary) outline-none transition-colors hover:bg-(--plane-layer-transparent-hover) focus-ring"
      onClick={() => props.onClick()}
    >
      {props.children}
      <PlaneIcon name="chevron-right" class="size-3.5 shrink-0" />
    </button>
  );
}

/** A post that can't go out until someone acts: the post itself, what's wrong, and the one button that fixes it. */
function NeedsRow(props: { post: StoredEvent; line: JSX.Element; action: { label: string; onClick(): void }; danger?: boolean }) {
  return (
    <div class={cx("flex min-w-0 items-center gap-3 rounded-md py-2 pr-3 pl-2", props.danger && "dash-home-alert")}>
      <Show
        when={props.post.thumbnail}
        fallback={
          <span class={cx("grid h-11 w-[33px] shrink-0 place-items-center rounded-[6px]", props.danger ? "bg-(--dash-home-danger-tile) text-(--plane-danger-text)" : "bg-(--plane-layer-3) text-(--plane-text-tertiary)")}>
            <PlaneIcon name={props.danger ? "alert" : "clock"} class="size-4" />
          </span>
        }
      >
        {(src) => (
          <span class="relative shrink-0">
            <Thumb src={src()} class="h-11 w-[33px] rounded-[6px]" />
            <span
              class={cx(
                "absolute -right-1.5 -bottom-1.5 grid size-[18px] place-items-center rounded-full shadow-[0_0_0_2px_var(--plane-surface-1)]",
                props.danger ? "bg-(--plane-danger-text) text-white" : "bg-(--plane-layer-3) text-(--plane-text-secondary)",
              )}
            >
              <PlaneIcon name={props.danger ? "alert" : "clock"} class="size-3" />
            </span>
          </span>
        )}
      </Show>
      <span class="ml-1 flex min-w-0 flex-1 flex-col">
        <span class={NAME}>{props.post.title || t("Untitled post")}</span>
        <span class={FACTS}>{props.line}</span>
      </span>
      <PostLogos platforms={props.post.platforms} max={4} class="max-md:hidden" />
      <button type="button" class={ROW_BUTTON} onClick={() => props.action.onClick()}>
        {props.action.label}
      </button>
    </div>
  );
}

/** A place with no stream or project in it yet. */
function EmptySlot(props: { class?: string }) {
  return (
    <span class={cx("grid place-items-center rounded-md bg-(--plane-layer-3)/70 text-(--plane-text-placeholder)", props.class)} aria-hidden="true">
      <SquirrelAsleep width={30} class="opacity-60" />
    </span>
  );
}

/* The page */

export function DashboardHomeView(props: Props) {
  const auth = useAuth();
  const [, setParams] = useSearchParams();
  const now = useNow();

  const today = () => localDateKey(new Date(now()));

  const connected = () => socialConnections().length > 0;
  const hasPosted = () => allPosts().some((post) => post.status !== "draft");
  const settingUp = () => !auth.isGuest() && (!connected() || !hasPosted());
  const newPostButton = () => (
    <button type="button" class={cx(PILL, settingUp() && connected() && "dash-home-next")} onClick={() => props.onOpen("new-post")}>
      <SquarePen class="size-4 shrink-0" />
      <span class="truncate">{t("New post")}</span>
    </button>
  );
  const editVideoButton = () => (
    <button type="button" class={PILL} onClick={() => props.onNewProject()}>
      <Clapperboard class="size-4 shrink-0" />
      <span class="truncate">{t("Edit a video")}</span>
    </button>
  );

  const failed = () => allPosts().filter((post) => hasFailed(post) && !isGoingOut(post));
  const waiting = () => allPosts().filter(awaitingApproval);
  const failure = (post: StoredEvent) => {
    const row = deliveriesOf(post).find(({ delivery }) => delivery.state === "failed");
    if (!row) return { network: "", reason: "" };
    const network = PLATFORMS.find((item) => item.id === row.platform)?.name ?? row.platform;
    return { network, reason: row.delivery.error ? t(row.delivery.error) : "" };
  };

  const upNext = createMemo(() =>
    eventsInDays(Array.from({ length: 31 }, (_, index) => shiftDay(today(), index)))
      .filter((event) => event.status === "scheduled" && !event.paused && momentOfEvent(event) > now())
      .sort((a, b) => momentOfEvent(a) - momentOfEvent(b)),
  );
  const whenLabel = (event: Pick<CalendarEvent, "day" | "start" | "allDay">) => {
    const time = event.allDay ? t("All day") : event.start;
    if (event.day === today()) return t("Today {time}", { time });
    if (event.day === shiftDay(today(), 1)) return t("Tomorrow {time}", { time });
    const { weekdayShort, day } = formatDayParts(event.day);
    return `${weekdayShort} ${day}, ${time}`;
  };

  const [link, setLink] = createSignal("");
  const findClips = () => setParams({ dashboard: "clips", link: link().trim() || undefined, vod: undefined, clip: undefined });
  let uploadInput!: HTMLInputElement;
  let linkInput: HTMLInputElement | undefined;
  const [caught, setCaught] = createSignal(false);

  // A stream link pasted anywhere on the page lands in the box, so Enter finds its clips.
  onMount(() => {
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (!props.clipsOpen || !linkInput || target?.closest("input, textarea, [contenteditable]")) return;
      const text = event.clipboardData?.getData("text/plain").trim() ?? "";
      if (!text || /\s/.test(text) || !linkSource(text)) return;
      event.preventDefault();
      setLink(text);
      linkInput.focus();
      setCaught(true);
      setTimeout(() => setCaught(false), 900);
    };
    document.addEventListener("paste", onPaste);
    onCleanup(() => document.removeEventListener("paste", onPaste));
  });

  const [streams] = createResource(
    () => (props.clipsOpen ? (auth.user()?.id ?? "guest") : undefined),
    (id) => loadStreams(id === "guest" ? undefined : id).catch(() => [] as ClipStream[]),
  );
  const recentStreams = () =>
    (streams() ?? [])
      .filter((stream) => !isUploads(stream.video.id) && !isChat(stream.video.id) && !isUntouched(stream))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 3);

  const canPost = (stream: ClipStream, clip: ClipEdit) => !clip.scheduled && !clip.downloaded && !clip.hidden && !inMore(clip) && !needsVideo(videoOf(stream, clip), clip);
  const readyStreams = createMemo(() =>
    (streams() ?? [])
      .filter((stream) => !isChat(stream.video.id))
      .map((stream) => ({ ...stream, clips: stream.clips.filter((clip) => canPost(stream, clip)).sort((a, b) => (b.score ?? -1) - (a.score ?? -1)) }))
      .filter((stream) => stream.clips.length)
      .sort((a, b) => b.updatedAt - a.updatedAt),
  );
  const ready = () =>
    readyStreams()
      .flatMap((stream) => stream.clips.map((clip) => ({ stream, clip })))
      .sort((a, b) => (b.clip.score ?? -1) - (a.clip.score ?? -1));
  /** The ones the picker shows; all of them when none is good enough, so the way to the rest isn't lost. */
  const good = () => {
    const passing = ready().filter(({ clip }) => goodEnough(clip));
    return passing.length ? passing : ready();
  };
  const [picking, setPicking] = createSignal(false);

  const inAWeek = () => shiftDay(today(), 6);
  const alsoThisWeek = () => upNext().slice(1).filter((post) => post.day <= inAWeek()).length;
  const goesOut = (post: CalendarEvent) => {
    const b = (text: JSX.Element) => <span class="font-medium text-(--plane-text-primary) tabular-nums">{text}</span>;
    if (post.allDay) return rich("Next post: <b>{when}</b>", { b, when: whenLabel(post) });
    if (post.day === today()) return rich("Next post goes out <b>today at {time}</b>", { b, time: post.start });
    if (post.day === shiftDay(today(), 1)) return rich("Next post goes out <b>tomorrow at {time}</b>", { b, time: post.start });
    const { weekdayShort, day } = formatDayParts(post.day);
    return rich("Next post goes out <b>{day} at {time}</b>", { b, day: `${weekdayShort} ${day}`, time: post.start });
  };
  /** What's next, in one line under the link box: the next post, else what it takes to have one. */
  const nextLine = () => {
    const post = upNext()[0];
    if (post)
      return (
        <NextLine onClick={() => setParams({ dashboard: "calendar", date: post.day, view: undefined })}>
          <Show when={post.thumbnail}>{(src) => <img src={src()} alt="" draggable={false} class="size-[22px] shrink-0 rounded-md object-cover" />}</Show>
          <span class="min-w-0">
            {goesOut(post)}
            <Show when={alsoThisWeek()}>{(count) => <span class="max-md:hidden"> · {t("{count, plural, one {# more this week} other {# more this week}}", { count: count() })}</span>}</Show>
          </span>
          <PostLogos platforms={post.platforms} max={4} size="sm" />
        </NextLine>
      );
    if (!connected()) return <NextLine onClick={() => props.onOpen("connections")}>{t("Connect an account to schedule posts")}</NextLine>;
    if (!readyStreams().length) return undefined;
    return (
      <NextLine onClick={() => setPicking(true)}>
        <span class="flex shrink-0">
          <For each={good().slice(0, 3)}>
            {({ stream, clip }, index) => (
              <span class={cx("size-[22px] overflow-hidden rounded-md shadow-[0_0_0_2px_var(--plane-canvas)]", index() && "-ml-[7px]")}>
                <StoryboardThumb board={videoOf(stream, clip).storyboard} seconds={(clip.start + clip.end) / 2} still={clip.thumb ?? streamPicture(stream.video.poster, 320) ?? undefined} class="-ml-[9px] h-[22px] w-auto rounded-none" />
              </span>
            )}
          </For>
        </span>
        <span class="min-w-0">{rich("{count, plural, one {<b># clip</b> is ready to post} other {<b># clips</b> are ready to post}}", { count: good().length, b: (text) => <span class="font-medium text-(--plane-text-primary)">{text}</span> })}</span>
      </NextLine>
    );
  };

  const recentProjects = () =>
    props.projects
      .filter((project) => !project.trashedAt)
      .sort((a, b) => parseTimestamp(b.lastOpenedAt) - parseTimestamp(a.lastOpenedAt))
      .slice(0, 4);
  const ago = (ms: number) => {
    if (!ms) return "";
    const minutes = Math.round((now() - ms) / 60_000);
    const format = new Intl.RelativeTimeFormat(intlLocale(), { numeric: "auto" });
    if (minutes < 60) return format.format(-Math.max(0, minutes), "minute");
    if (minutes < 60 * 24) return format.format(-Math.round(minutes / 60), "hour");
    const days = Math.round((new Date(now()).setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 86_400_000);
    if (days < 7) return format.format(-days, "day");
    if (days < 60) return format.format(-Math.round(days / 7), "week");
    return format.format(-Math.round(days / 30), "month");
  };
  const length = (seconds: number) => {
    const total = Math.round(seconds / 60);
    const hours = Math.floor(total / 60);
    const minutes = total % 60;
    return hours ? `${hours}h ${String(minutes).padStart(2, "0")}m` : `${minutes}m`;
  };

  return (
    <div class="dash-home min-h-0 flex-1 overflow-y-auto bg-(--plane-canvas)">
      <section class="dash-home-hero relative px-8 pt-[clamp(48px,10vh,120px)] max-md:px-4 max-md:pt-10">
        <div class="mx-auto flex max-w-[600px] flex-col items-center text-center">
          <LogoMark class="size-10 text-foreground max-md:size-8" />
          <h1 class="mt-5 text-[36px] leading-[1.1] font-normal tracking-[-0.03em] text-balance text-foreground max-md:mt-4 max-md:text-[28px]">
            {t("What will you make today?")}
          </h1>
          <Show when={auth.isGuest() || settingUp()}>
            <p class="dash-home-sub mt-3 text-[15px] leading-6">
              {settingUp() && connected() ? t("You're connected. Schedule your first post and it goes out by itself.") : t("Find clips in a stream, edit them, and post them everywhere.")}
            </p>
          </Show>
          <div class="mt-8 w-full text-left max-md:mt-6">
            <Show when={props.clipsOpen}>
              <form
                class={cx(
                  "flex h-14 cursor-text items-center gap-2.5 rounded-2xl border border-(--plane-border-subtle-1) bg-(--plane-layer-2) pr-2.5 pl-4.5 transition-[border-color,box-shadow] focus-within:border-(--plane-border-strong)",
                  caught() && "dash-home-caught",
                )}
                onClick={(event) => {
                  if (!(event.target as Element).closest("button, input")) linkInput?.focus();
                }}
                onSubmit={(event) => {
                  event.preventDefault();
                  findClips();
                }}
              >
                <Link2 class="size-[18px] shrink-0 text-(--plane-text-placeholder)" />
                <input
                  ref={linkInput}
                  type="text"
                  inputmode="url"
                  value={link()}
                  onInput={(event) => setLink(event.currentTarget.value)}
                  placeholder={t("Paste a Twitch, Kick or YouTube link")}
                  aria-label={t("Stream link")}
                  spellcheck={false}
                  autocomplete="off"
                  class="h-full min-w-0 flex-1 bg-transparent text-[15px] text-foreground outline-none placeholder:text-(--plane-text-placeholder)"
                />
                <Button type="submit" variant={settingUp() && connected() ? "secondary" : "default"} class="h-9 shrink-0 rounded-lg px-3.5 text-sm max-md:size-[34px] max-md:rounded-full max-md:p-0" aria-label={t("Find clips")}>
                  <span class="max-md:hidden">{t("Find clips")}</span>
                  <Icon name="arrow-top" class="size-4 md:hidden" />
                </Button>
              </form>
            </Show>
            <div class={cx("flex flex-wrap justify-center gap-1", props.clipsOpen && "mt-3.5")}>
              {newPostButton()}
              {editVideoButton()}
              <Show when={props.clipsOpen}>
                <button type="button" class={PILL} onClick={() => uploadInput.click()}>
                  <Upload class="size-4 shrink-0" />
                  <span class="truncate">{t("Upload clips")}</span>
                </button>
                <input
                  ref={uploadInput}
                  type="file"
                  accept={UPLOAD_ACCEPT}
                  multiple
                  class="hidden"
                  onChange={(event) => {
                    const files = [...(event.currentTarget.files ?? [])];
                    event.currentTarget.value = "";
                    if (!files.length) return;
                    handOffUploads(files);
                    props.onOpen("clips");
                  }}
                />
              </Show>
            </div>
            {/* Its place is kept while the clips are read, so the page doesn't move when they come. */}
            <div class={cx("mt-5 flex justify-center empty:hidden", streams.loading && !upNext().length && connected() && "h-8 empty:flex")}>{nextLine()}</div>
          </div>
        </div>
      </section>

      <ClipPicker
        open={picking()}
        title={t("Pick a clip to post")}
        action={t("Edit")}
        streams={readyStreams()}
        onClose={() => setPicking(false)}
        onPick={(clip, stream) => {
          setPicking(false);
          setParams({ dashboard: "clips", vod: stream.video.id, clip: clip.id });
        }}
      />

      <div class="mx-auto flex max-w-[1400px] flex-col gap-2 px-10 pt-5 pb-18 max-md:px-2 max-md:pt-4 max-md:pb-14">
        <Show when={failed().length + waiting().length > 0}>
          <Panel title={t("Needs you")}>
            <div class="grid gap-1.5 px-1.5 pb-1.5 min-[1100px]:grid-cols-2 min-[1100px]:[&>:last-child:nth-child(odd)]:col-span-2">
              <For each={failed().slice(0, 4)}>
                {(post) => (
                  <NeedsRow
                    post={post}
                    danger
                    line={
                      <>
                        <span class="font-medium text-(--plane-danger-text)">{t("Couldn't post to {network}.", { network: failure(post).network })}</span> {failure(post).reason}
                      </>
                    }
                    action={{ label: t("Open"), onClick: () => props.onOpen("failed") }}
                  />
                )}
              </For>
              <For each={waiting().slice(0, 4)}>
                {(post) => (
                  <NeedsRow
                    post={post}
                    line={
                      <>
                        {t("Waiting for approval")}
                        <span class="ml-2 text-(--plane-text-placeholder) tabular-nums">{whenLabel(post)}</span>
                      </>
                    }
                    action={{ label: t("Review"), onClick: () => props.onOpen("approvals") }}
                  />
                )}
              </For>
            </div>
          </Panel>
        </Show>

        <HomeTools clipsOpen={props.clipsOpen} onOpen={props.onOpen} onNewProject={props.onNewProject} />

        <div class={cx("grid gap-2", props.clipsOpen && "min-[1100px]:grid-cols-[minmax(0,3fr)_minmax(0,1fr)]")}>
          <Show when={props.clipsOpen}>
            <Panel title={t("Recent streams")} action={{ label: t("View all"), onClick: () => props.onOpen("clips") }}>
              <div class={cx("grid flex-1 grid-cols-3 gap-2 px-2 pb-3 max-md:auto-cols-[72%] max-md:grid-flow-col max-md:grid-cols-none max-md:overflow-x-auto max-md:[scrollbar-width:none]", streams.loading && "invisible")}>
                <For each={recentStreams()}>
                  {(stream) => (
                    <button
                      type="button"
                      title={stream.video.title}
                      class="group flex min-w-0 flex-col gap-2 rounded-md text-left outline-none focus-ring"
                      onClick={() => setParams({ dashboard: "clips", vod: stream.video.id, clip: undefined })}
                    >
                      <span class="relative block aspect-video overflow-hidden rounded-md bg-(--plane-layer-3)">
                        <Show
                          when={streamPicture(stream.video.poster, 640)}
                          fallback={<Show when={stream.video.source}>{(source) => <SourceMark id={source()} class="absolute top-1/2 left-1/2 size-8 -translate-1/2 rounded-lg" />}</Show>}
                        >
                          {(poster) => <img src={poster()} alt="" loading="lazy" draggable={false} class="size-full object-cover" />}
                        </Show>
                        <Show when={stream.video.seconds > 0}>
                          <span class="absolute right-1.5 bottom-1.5 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] leading-4 font-medium text-white tabular-nums">{length(stream.video.seconds)}</span>
                        </Show>
                        <CardAction label={t("Open")} />
                      </span>
                      <span class="flex min-w-0 flex-col gap-0.5 px-1.5">
                        <span class={NAME}>{quietTitle(stream.video.title) || stream.video.channel}</span>
                        <span class={FACTS}>{[stream.video.channel, t("{count, plural, one {# clip} other {# clips}}", { count: stream.clips.length }), ago(Date.parse(stream.video.createdAt ?? ""))].filter(Boolean).join(" · ")}</span>
                      </span>
                    </button>
                  )}
                </For>
                <For each={Array.from({ length: 3 - recentStreams().length })}>{() => <EmptySlot class="aspect-video h-full w-full max-md:not-first:hidden" />}</For>
              </div>
            </Panel>
          </Show>
          <Show when={props.clipsOpen || recentProjects().length}>
            <Panel title={t("Recent projects")} action={{ label: t("All projects"), onClick: () => props.onOpen("projects") }}>
              <div class={cx("grid grid-cols-1 content-start px-1.5 pb-1.5 empty:hidden", !props.clipsOpen && "min-[1100px]:grid-cols-4")}>
                <EachProject each={recentProjects()}>
                  {(project) => (
                    <button type="button" class={ROW} onClick={() => props.onOpenProject(project())}>
                      <span class="relative block h-11 w-[78px] shrink-0 overflow-hidden rounded-[6px] bg-(--plane-layer-3)">
                        <DashboardProjectThumbnail
                          cover={project().cover}
                          cacheKey={project().dir}
                          fallback={<SquirrelAsleep width={20} class="absolute top-1/2 left-1/2 -translate-1/2 text-(--plane-text-placeholder) opacity-60" />}
                        />
                      </span>
                      <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span class={NAME}>{project().displayName}</span>
                        <span class={cx(FACTS, "first-letter:uppercase")}>{ago(parseTimestamp(project().lastOpenedAt ?? ""))}</span>
                      </span>
                    </button>
                  )}
                </EachProject>
              </div>
              <Show when={props.clipsOpen && recentProjects().length < 4}>
                <EmptySlot class={cx("mx-2 mb-3 min-h-11 flex-1", recentProjects().length ? "max-[1099px]:hidden" : "max-[1099px]:min-h-32")} />
              </Show>
            </Panel>
          </Show>
        </div>
      </div>
    </div>
  );
}
