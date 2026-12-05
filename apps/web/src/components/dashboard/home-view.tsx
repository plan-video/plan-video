/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useSearchParams } from "@solidjs/router";
import Clapperboard from "lucide-solid/icons/clapperboard";
import Link2 from "lucide-solid/icons/link";
import Scissors from "lucide-solid/icons/scissors";
import SquarePen from "lucide-solid/icons/square-pen";
import Upload from "lucide-solid/icons/upload";
import { For, Show, createMemo, createResource, createSignal, onCleanup, onMount, type JSX } from "solid-js";

import { allPosts, eventsInDays } from "@/components/calendar/store";
import { PostLogos } from "@/components/calendar/post-logos";
import { PLATFORMS, colorHex, formatDayParts, localDateKey, shiftDay } from "@/components/calendar/utils";
import type { CalendarEvent, StoredEvent } from "@/components/calendar/types";
import { SourceMark } from "@/components/clips/source-mark";
import { linkSource } from "@/components/clips/sources";
import { UPLOAD_ACCEPT, handOffUploads } from "@/components/clips/upload-clips";
import { DashboardProjectThumbnail } from "@/components/dashboard/shared";
import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { useAuth } from "@/context/auth";
import { awaitingApproval } from "@/lib/approval-state";
import { isChat } from "@/lib/clip-chat";
import { loadStreams, type ClipEdit, type ClipStream } from "@/lib/clip-studio";
import { isUploads } from "@/lib/clip-uploads";
import { cx } from "@/lib/cva";
import { dashboardTheme } from "@/lib/dashboard-theme";
import { intlLocale, rich, t } from "@/lib/i18n";
import { socialConnections } from "@/lib/social-connections";
import { clockAt, dayKeyAt, momentOf } from "@/lib/time-zone";
import { projectKey, type ProjectRecord } from "@/projects";
import { deliveriesOf, hasFailed, isGoingOut } from "@/components/publish/publisher";
import { nextQueueTimes } from "@/components/publish/queue";
import { useQueueSlots } from "@/components/publish/queue-slots";

import "./home-view.css";

import { HomeTools } from "./home-tools";
import { SkyStars } from "./onboarding-preview";
import type { DashboardView } from "./types";
import { parseTimestamp } from "./utils";

type Props = {
  projects: readonly ProjectRecord[];
  clipsOpen: boolean;
  onOpen(view: DashboardView): void;
  onOpenProject(project: ProjectRecord): void;
  onNewProject(): void;
};

const CARD = "rounded-[14px] bg-(--plane-layer-1) shadow-[inset_0_0_0_1px_var(--plane-border-subtle)]";
const SECTION_TITLE = "text-[14px] leading-5 font-semibold text-(--plane-text-primary)";
const ROW_BUTTON =
  "inline-flex h-[30px] shrink-0 items-center rounded-lg bg-(--plane-layer-2) px-3 text-[13px] font-medium text-(--plane-text-primary) shadow-[inset_0_0_0_1px_var(--plane-border-subtle-1)] outline-none transition-colors hover:bg-(--plane-layer-2-hover) focus-ring";
const BOX_BUTTON =
  "flex h-10 min-w-0 items-center justify-center gap-2 rounded-[10px] bg-(--plane-layer-2) px-3 text-[14px] font-medium text-(--plane-text-primary) shadow-[inset_0_0_0_1px_var(--plane-border-subtle-1)] outline-none transition-colors hover:bg-(--plane-layer-2-hover) focus-ring";

const momentOfEvent = (event: Pick<CalendarEvent, "day" | "start" | "allDay">) => momentOf(event.day, event.allDay ? "00:00" : event.start)?.getTime() ?? 0;

function useNow() {
  const [now, setNow] = createSignal(Date.now());
  const timer = setInterval(() => setNow(Date.now()), 60_000);
  onCleanup(() => clearInterval(timer));
  return now;
}

function SectionHead(props: { title: string; action?: { label: string; onClick(): void } }) {
  return (
    <div class="mb-3 flex items-center justify-between">
      <h2 class={SECTION_TITLE}>{props.title}</h2>
      <Show when={props.action}>
        {(action) => (
          <button
            type="button"
            class="-mr-1 inline-flex items-center gap-0.5 rounded-md py-0.5 pr-1 pl-1.5 text-[13px] text-(--plane-text-tertiary) outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary) focus-ring"
            onClick={() => action().onClick()}
          >
            {action().label}
            <PlaneIcon name="chevron-right" class="size-3.5" />
          </button>
        )}
      </Show>
    </div>
  );
}

/** A post with no picture shows its calendar's colour instead. */
function Thumb(props: { src?: string; color?: string; class?: string }) {
  return (
    <span
      class={cx("block shrink-0 overflow-hidden rounded-md bg-(--plane-layer-3) shadow-[inset_0_0_0_1px_var(--plane-border-subtle-1)]", props.class)}
      style={!props.src && props.color ? { "background-color": `color-mix(in oklch, ${colorHex(props.color)} 30%, var(--plane-layer-2))` } : undefined}
    >
      <Show when={props.src}>{(src) => <img src={src()} alt="" draggable={false} class="size-full object-cover" />}</Show>
    </span>
  );
}

function Panel(props: { title: string; action: { label: string; onClick(): void }; children: JSX.Element }) {
  return (
    <section class="flex min-w-0 flex-col">
      <SectionHead title={props.title} action={props.action} />
      <div class={cx(CARD, "flex min-h-[180px] flex-1 flex-col p-1.5")}>{props.children}</div>
    </section>
  );
}

/** An empty list drawn faded, with the one thing that fills it. */
function Faded(props: { line: string; action: { label: string; onClick(): void }; portrait?: boolean }) {
  return (
    <div class="relative flex-1">
      <div aria-hidden="true" class="pointer-events-none flex flex-col opacity-50 [mask-image:linear-gradient(to_bottom,black,transparent)]">
        <For each={[72, 56, 64]}>
          {(width) => (
            <div class="flex items-center gap-3 px-2 py-1.5">
              <span class={cx("h-11 shrink-0 rounded-[6px] bg-(--plane-layer-3)", props.portrait ? "w-[33px]" : "w-[70px]")} />
              <span class="flex flex-1 flex-col gap-2">
                <i class="h-2 rounded-full bg-(--plane-layer-3)" style={{ width: `${width}%` }} />
                <i class="h-2 w-1/4 rounded-full bg-(--plane-layer-3)" />
              </span>
            </div>
          )}
        </For>
      </div>
      <div class="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center">
        <p class="text-[13px] text-(--plane-text-secondary)">{props.line}</p>
        <button type="button" class={ROW_BUTTON} onClick={() => props.action.onClick()}>
          {props.action.label}
        </button>
      </div>
    </div>
  );
}

/** A post that can't go out until someone acts: the post itself, what's wrong, and the one button that fixes it. */
function NeedsRow(props: { post: StoredEvent; line: JSX.Element; action: { label: string; onClick(): void }; danger?: boolean }) {
  return (
    <div class={cx("flex min-w-0 items-center gap-3 rounded-[14px] py-2 pr-3 pl-2", props.danger ? "dash-home-alert border" : CARD)}>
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
        <span class="truncate text-[14px] leading-5 font-medium text-(--plane-text-primary)">{props.post.title || t("Untitled post")}</span>
        <span class="truncate text-[13px] leading-5 text-(--plane-text-tertiary)">{props.line}</span>
      </span>
      <PostLogos platforms={props.post.platforms} max={4} class="max-md:hidden" />
      <button type="button" class={ROW_BUTTON} onClick={() => props.action.onClick()}>
        {props.action.label}
      </button>
    </div>
  );
}

/* The page */

export function DashboardHomeView(props: Props) {
  const auth = useAuth();
  const [, setParams] = useSearchParams();
  const now = useNow();
  useQueueSlots();

  const today = () => localDateKey(new Date(now()));

  const connected = () => socialConnections().length > 0;
  const hasPosted = () => allPosts().some((post) => post.status !== "draft");
  const settingUp = () => !auth.isGuest() && (!connected() || !hasPosted());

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
      .sort((a, b) => momentOfEvent(a) - momentOfEvent(b))
      .slice(0, 3),
  );
  // Open Auto-schedule times fill the rows posts don't, so an empty week shows where the next post would go.
  type NextRow = { post: CalendarEvent; at: number } | { open: { day: string; time: string }; at: number };
  const nextRows = createMemo((): NextRow[] => {
    now();
    const posts = upNext().map((post) => ({ post, at: momentOfEvent(post) }));
    const open = connected() ? nextQueueTimes(3).map((at) => ({ open: { day: dayKeyAt(at), time: clockAt(at) }, at: at.getTime() })) : [];
    return [...posts, ...open].sort((a, b) => a.at - b.at).slice(0, 3);
  });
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
      .filter((stream) => !isUploads(stream.video.id) && !isChat(stream.video.id))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 4);

  const readyIn = (stream: ClipStream): ClipEdit[] => stream.clips.filter((clip) => !clip.scheduled && !clip.downloaded);
  const ready = () => {
    const list = (streams() ?? []).filter((stream) => !isChat(stream.video.id) && readyIn(stream).length);
    const first = list[0];
    return first ? { count: list.reduce((sum, stream) => sum + readyIn(stream).length, 0), stream: first, clip: readyIn(first)[0]! } : undefined;
  };
  const openClip = (stream: ClipStream, clip?: ClipEdit) => setParams({ dashboard: "clips", vod: stream.video.id, clip: clip?.id });

  const recentProjects = () =>
    props.projects
      .filter((project) => !project.trashedAt)
      .sort((a, b) => parseTimestamp(b.lastOpenedAt) - parseTimestamp(a.lastOpenedAt))
      .slice(0, 3);
  const ago = (ms: number) => {
    if (!ms) return "";
    const minutes = Math.round((now() - ms) / 60_000);
    const format = new Intl.RelativeTimeFormat(intlLocale(), { numeric: "auto" });
    if (minutes < 60) return format.format(-Math.max(0, minutes), "minute");
    if (minutes < 60 * 24) return format.format(-Math.round(minutes / 60), "hour");
    if (minutes < 60 * 24 * 7) return format.format(-Math.round(minutes / 1440), "day");
    return format.format(-Math.round(minutes / 10080), "week");
  };
  const length = (seconds: number) => {
    const total = Math.round(seconds / 60);
    const hours = Math.floor(total / 60);
    const minutes = total % 60;
    return hours ? `${hours}h ${String(minutes).padStart(2, "0")}m` : `${minutes}m`;
  };


  return (
    <div class="dash-home min-h-0 flex-1 overflow-y-auto">
      <section class="dash-home-hero relative px-8 pt-14 max-md:px-4 max-md:pt-10">
        <Show when={dashboardTheme() === "dark"}>
          <div class="absolute inset-0 overflow-hidden">
            <SkyStars />
          </div>
        </Show>
        <div class="relative z-[1] mx-auto flex max-w-[640px] flex-col items-center text-center">
          <h1 class="text-[44px] leading-[50px] font-semibold tracking-[-0.035em] text-white max-md:text-[30px] max-md:leading-9">
            {t("What will you make today?")}
          </h1>
          <p class="dash-home-sub mt-2.5 text-[15px] leading-6">
            <Show when={settingUp()} fallback={t("Find clips in a stream, edit them, and post them everywhere.")}>
              <Show when={connected()} fallback={rich("<link>Connect an account</link> and your posts can go out from here.", { link: (text) => <button type="button" class="font-medium text-white underline decoration-white/40 underline-offset-[3px] outline-none hover:decoration-white focus-ring" onClick={() => props.onOpen("connections")}>{text}</button> })}>
                {t("You're connected. Schedule your first post and it goes out by itself.")}
              </Show>
            </Show>
          </p>
          <div class="dash-home-box mt-[30px] w-full rounded-2xl p-2 text-left max-md:mt-6">
            <Show when={props.clipsOpen}>
              <form
                class={cx(
                  "flex h-[52px] items-center gap-3 rounded-[10px] bg-(--plane-layer-1) pr-1.5 pl-4 shadow-[inset_0_0_0_1px_var(--plane-border-subtle-1)] transition-[box-shadow] focus-within:shadow-[inset_0_0_0_1px_var(--plane-accent-primary)]",
                  caught() && "dash-home-caught",
                )}
                onSubmit={(event) => {
                  event.preventDefault();
                  findClips();
                }}
              >
                <Link2 class="size-[18px] shrink-0 text-(--plane-text-placeholder)" />
                <input
                  ref={linkInput}
                  value={link()}
                  onInput={(event) => setLink(event.currentTarget.value)}
                  placeholder={t("Paste a Twitch, Kick or YouTube link")}
                  aria-label={t("Stream link")}
                  class="h-full min-w-0 flex-1 bg-transparent text-[14px] text-(--plane-text-primary) outline-none placeholder:text-(--plane-text-placeholder)"
                />
                <button
                  type="submit"
                  class="h-[38px] shrink-0 rounded-lg bg-(--plane-accent-primary) px-4 text-[14px] font-medium text-white outline-none transition-colors hover:bg-(--plane-accent-primary-hover) focus-ring"
                >
                  {t("Find clips")}
                </button>
              </form>
            </Show>
            <div class={cx("grid gap-1.5", props.clipsOpen ? "mt-1.5 grid-cols-3" : "grid-cols-2")}>
              <button type="button" class={cx(BOX_BUTTON, settingUp() && connected() && "dash-home-next")} onClick={() => props.onOpen("new-post")}>
                <SquarePen class="size-4 shrink-0 text-(--plane-text-tertiary) max-md:hidden" />
                <span class="truncate">{t("New post")}</span>
              </button>
              <button type="button" class={BOX_BUTTON} onClick={() => props.onNewProject()}>
                <Clapperboard class="size-4 shrink-0 text-(--plane-text-tertiary) max-md:hidden" />
                <span class="truncate">{t("Edit a video")}</span>
              </button>
              <Show when={props.clipsOpen}>
                <button type="button" class={BOX_BUTTON} onClick={() => uploadInput.click()}>
                  <Upload class="size-4 shrink-0 text-(--plane-text-tertiary) max-md:hidden" />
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
          </div>
        </div>
      </section>

      <div class="mx-auto flex max-w-[1400px] flex-col gap-11 px-10 pt-5 pb-18 max-md:gap-9 max-md:px-4 max-md:pt-4 max-md:pb-14">

        <Show when={failed().length + waiting().length > 0}>
          <section>
            <SectionHead title={t("Needs you")} />
            <div class="grid grid-cols-2 gap-3 max-[1100px]:grid-cols-1">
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
          </section>
        </Show>

        <section>
          <SectionHead title={t("Tools")} />
          <HomeTools clipsOpen={props.clipsOpen} onOpen={props.onOpen} onNewProject={props.onNewProject} />
        </section>

        <div class="grid grid-cols-2 gap-6 max-[1100px]:grid-cols-1">
          <Panel title={t("Up next")} action={{ label: t("View calendar"), onClick: () => props.onOpen("calendar") }}>
            <Show
              when={nextRows().length}
              fallback={
                <Show
                  when={connected() && ready()}
                  fallback={
                    <Faded
                      portrait
                      line={connected() ? t("Nothing is scheduled yet.") : t("Connect an account to schedule posts.")}
                      action={connected() ? { label: t("New post"), onClick: () => props.onOpen("new-post") } : { label: t("Connect an account"), onClick: () => props.onOpen("connections") }}
                    />
                  }
                >
                  {(found) => (
                    <Faded
                      portrait
                      line={t("{count, plural, one {# clip in Clip Studio is ready to post.} other {# clips in Clip Studio are ready to post.}}", { count: found().count })}
                      action={{ label: t("Schedule one"), onClick: () => openClip(found().stream, found().clip) }}
                    />
                  )}
                </Show>
              }
            >
              <For each={nextRows()}>
                {(row) =>
                  "post" in row ? (
                    <button
                      type="button"
                      class="flex w-full items-center gap-3 rounded-[10px] px-2 py-1.5 text-left outline-none hover:bg-(--plane-layer-transparent-hover) focus-ring"
                      onClick={() => setParams({ dashboard: "calendar", date: row.post.day, view: undefined })}
                    >
                      <Thumb src={row.post.thumbnail} color={row.post.color} class="h-11 w-[33px] rounded-[6px]" />
                      <span class="flex min-w-0 flex-1 flex-col">
                        <span class="truncate text-[14px] leading-5 font-medium text-(--plane-text-primary)">{row.post.title || t("Untitled post")}</span>
                        <span class="truncate text-[13px] leading-5 text-(--plane-text-tertiary) tabular-nums">{whenLabel(row.post)}</span>
                      </span>
                      <PostLogos platforms={row.post.platforms} max={4} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      class="group flex w-full items-center gap-3 rounded-[10px] px-2 py-1.5 text-left outline-none hover:bg-(--plane-layer-transparent-hover) focus-ring"
                      onClick={() => setParams({ dashboard: "new-post", date: row.open.day, time: row.open.time })}
                    >
                      <span class="grid h-11 w-[33px] shrink-0 place-items-center rounded-[6px] border border-dashed border-(--plane-border-strong) text-(--plane-text-placeholder) group-hover:text-(--plane-text-secondary)">
                        <PlaneIcon name="plus" class="size-4" />
                      </span>
                      <span class="flex min-w-0 flex-1 flex-col">
                        <span class="truncate text-[14px] leading-5 font-medium text-(--plane-text-secondary)">{t("Open time")}</span>
                        <span class="truncate text-[13px] leading-5 text-(--plane-text-tertiary) tabular-nums">{whenLabel({ day: row.open.day, start: row.open.time, allDay: false })}</span>
                      </span>
                      <span class="text-[13px] text-(--plane-text-tertiary) opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 max-md:hidden">{t("New post")}</span>
                    </button>
                  )
                }
              </For>
            </Show>
          </Panel>
          <Panel title={t("Recent projects")} action={{ label: t("All projects"), onClick: () => props.onOpen("projects") }}>
            <Show
              when={recentProjects().length}
              fallback={<Faded line={t("Videos you edit show up here.")} action={{ label: t("Edit a video"), onClick: () => props.onNewProject() }} />}
            >
              <For each={recentProjects()}>
                {(project) => (
                  <button
                    type="button"
                    class="flex w-full items-center gap-3 rounded-[10px] px-2 py-1.5 text-left outline-none hover:bg-(--plane-layer-transparent-hover) focus-ring"
                    onClick={() => props.onOpenProject(project)}
                  >
                    <span class="relative block h-11 w-[70px] shrink-0 overflow-hidden rounded-[6px] bg-(--plane-layer-3) shadow-[inset_0_0_0_1px_var(--plane-border-subtle-1)]">
                      <Show when={project.cover} fallback={<PlaneIcon name="project" class="absolute top-1/2 left-1/2 size-4 -translate-1/2 text-(--plane-text-placeholder)" />}>
                        <DashboardProjectThumbnail cover={project.cover} cacheKey={projectKey(project)} />
                      </Show>
                    </span>
                    <span class="flex min-w-0 flex-1 flex-col">
                      <span class="truncate text-[14px] leading-5 font-medium text-(--plane-text-primary)">{project.displayName}</span>
                      <span class="truncate text-[13px] leading-5 text-(--plane-text-tertiary)">{ago(parseTimestamp(project.lastOpenedAt ?? ""))}</span>
                    </span>
                  </button>
                )}
              </For>
            </Show>
          </Panel>
        </div>

        <Show when={props.clipsOpen && recentStreams().length > 0}>
          <section>
            <SectionHead title={t("Recent streams")} action={{ label: t("View all"), onClick: () => props.onOpen("clips") }} />
            <div class="grid grid-cols-4 gap-3.5 max-md:grid-cols-2">
              <For each={recentStreams()}>
                {(stream) => (
                  <button
                    type="button"
                    class="group flex min-w-0 flex-col gap-2.5 rounded-[10px] text-left outline-none focus-ring"
                    onClick={() => setParams({ dashboard: "clips", vod: stream.video.id, clip: undefined })}
                  >
                    <span class="relative block aspect-video overflow-hidden rounded-[10px] bg-(--plane-layer-3) shadow-[inset_0_0_0_1px_var(--plane-border-subtle-1)] transition-shadow group-hover:shadow-[inset_0_0_0_1px_var(--plane-border-subtle-1),0_0_0_2px_var(--plane-border-strong)]">
                      <Show
                        when={stream.video.poster}
                        fallback={<Show when={stream.video.source}>{(source) => <SourceMark id={source()} class="absolute top-1/2 left-1/2 size-8 -translate-1/2 rounded-lg" />}</Show>}
                      >
                        {(poster) => <img src={poster()} alt="" loading="lazy" draggable={false} class="size-full object-cover" />}
                      </Show>
                      <span class="absolute top-2 left-2 inline-flex items-center gap-1 rounded-md bg-black/60 py-0.5 pr-[7px] pl-[5px] text-[12px] leading-4 font-medium text-white backdrop-blur">
                        <Scissors class="size-3" />
                        {t("{count, plural, one {# clip} other {# clips}}", { count: stream.clips.length })}
                      </span>
                      <Show when={stream.video.seconds > 0}>
                        <span class="absolute right-2 bottom-2 rounded bg-black/60 px-1.5 text-[12px] leading-4 text-white tabular-nums">{length(stream.video.seconds)}</span>
                      </Show>
                    </span>
                    <span class="-mb-1.5 truncate text-[14px] leading-5 font-medium text-(--plane-text-primary)">{stream.video.title || stream.video.channel}</span>
                    <span class="truncate text-[13px] leading-5 text-(--plane-text-tertiary)">
                      <Show when={readyIn(stream).length} fallback={ago(stream.updatedAt)}>
                        {(count) => t("{count, plural, one {# clip ready to post} other {# clips ready to post}}", { count: count() })}
                      </Show>
                    </span>
                  </button>
                )}
              </For>
            </div>
          </section>
        </Show>
      </div>
    </div>
  );
}
