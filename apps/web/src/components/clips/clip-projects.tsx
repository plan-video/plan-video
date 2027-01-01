/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createSignal, on, onCleanup, type JSX } from "solid-js";

import { toast } from "somoto";

import { DashboardCardButton, DashboardCardPreview, DashboardProjectThumbnail, EmptyProjectCover } from "@/components/dashboard/shared";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuPortal, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { videoOf } from "@/lib/clip-chat";
import { clipLength } from "@/lib/clip-cuts";
import { canBeShort } from "@/lib/clip-short";
import { clock, duplicateClip, type ClipEdit, type ClipStream } from "@/lib/clip-studio";
import { isUploads, needsVideo, uploadsStream } from "@/lib/clip-uploads";
import { t } from "@/lib/i18n";
import { listProjects, projectKey, projectsRevision, type ProjectRecord } from "@/projects";

import { CARD_GRID, CardAction } from "./channels";
import { copyClip } from "./clip-actions";
import { StoryboardThumb } from "./clip-list";
import { ClipPicker } from "./clip-picker";
import { changeSavedUploads, putBackUpload } from "./studio";
import { UploadClipsButton } from "./upload-clips";

type ProjectActions = { onOpen(id: string): void; onShort?(id: string): void; onDuplicate(id: string): void; onDelete(id: string): void };

/** The start page's Projects tab. */
export function ProjectGrid(props: { stream: ClipStream; list: boolean } & ProjectActions) {
  return (
    <div class={props.list ? "flex flex-col gap-0.5" : CARD_GRID}>
      <ProjectCards {...props} />
    </div>
  );
}

/** The Projects page's cards for videos added in Clip Studio and not opened in the editor yet. */
export function UploadCards(props: { clips: ClipEdit[]; user: string | undefined; onOpen(id: string): void; onShort(id: string): void }) {
  const change = (next: (clips: ClipEdit[]) => ClipEdit[]) => void changeSavedUploads(props.user, next).catch((error: unknown) => console.error("[clips] couldn't save", error));
  const duplicate = async (id: string) => {
    const clip = props.clips.find((entry) => entry.id === id);
    if (!clip) return;
    const copy = await copyClip(clip, t("{title} (copy)", { title: clip.title || t("Untitled project") }));
    change((clips) => clips.flatMap((entry) => (entry.id === id ? [entry, copy] : [entry])));
  };
  const remove = (id: string) => {
    const clip = props.clips.find((entry) => entry.id === id);
    if (!clip) return;
    change((clips) => clips.filter((entry) => entry.id !== id));
    toast(t("Project deleted"), { action: { label: t("Undo"), onClick: () => void putBackUpload(props.user, clip) } });
  };
  return <ProjectCards stream={{ ...uploadsStream(), clips: props.clips }} list={false} onOpen={props.onOpen} onShort={props.onShort} onDuplicate={(id) => void duplicate(id)} onDelete={remove} />;
}

function ProjectCards(props: { stream: ClipStream; list: boolean } & ProjectActions) {
  // A signal, not a resource: a read while it's fetched would blank the page.
  const [made, setMade] = createSignal<ReadonlyMap<string, ProjectRecord>>(new Map());
  createEffect(
    on(projectsRevision, () => {
      let gone = false;
      onCleanup(() => (gone = true));
      listProjects({ drafts: true }).then(
        (projects) => !gone && setMade(new Map(projects.map((project) => [projectKey(project), project]))),
        (error: unknown) => console.warn("[clips] couldn't read the projects", error),
      );
    }),
  );
  return (
      <For each={props.stream.clips}>
        {(clip) => {
          const video = videoOf(props.stream, clip);
          const empty = needsVideo(video, clip);
          const project = () => (clip.project ? made().get(clip.project.key) : undefined);
          const facts = [empty ? (clip.edited ? "" : t("No video yet")) : clock(clipLength(clip)), video.channel, clip.scheduled ? t("Scheduled") : clip.downloaded ? t("Downloaded") : ""].filter(Boolean).join(" · ");
          const picture = (
            <Show when={!empty} fallback={<DashboardProjectThumbnail whole cover={project()?.cover ?? null} cacheKey={project()?.dir ?? ""} fallback={<EmptyProjectCover />} />}>
              <StoryboardThumb board={video.storyboard} seconds={(clip.start + clip.end) / 2} still={clip.thumb} class="absolute inset-0 size-full rounded-none" />
            </Show>
          );
          return (
            <ProjectMenu onOpen={() => props.onOpen(clip.id)} onShort={props.onShort && !empty && canBeShort(clip) ? () => props.onShort!(clip.id) : undefined} onDuplicate={() => props.onDuplicate(clip.id)} onDelete={() => props.onDelete(clip.id)}>
              <DashboardCardButton class={props.list ? "flex-row items-center gap-4 py-2" : undefined} onClick={() => props.onOpen(clip.id)} onDelete={() => props.onDelete(clip.id)}>
                <DashboardCardPreview class={props.list ? "w-28 shrink-0 bg-(--plane-layer-2)" : "bg-(--plane-layer-2)"}>
                  {picture}
                  <CardAction small={props.list} label={t("Open")} />
                </DashboardCardPreview>
                <div class={props.list ? "flex min-w-0 flex-1 flex-col gap-0.5" : "flex min-w-0 flex-col gap-0.5 px-2"}>
                  <p class="truncate text-sm font-medium text-foreground">{clip.title || project()?.displayName || t("Untitled project")}</p>
                  <p class="truncate text-xs text-muted-foreground tabular-nums">{facts}</p>
                </div>
              </DashboardCardButton>
            </ProjectMenu>
          );
        }}
      </For>
  );
}

function ProjectMenu(props: { onOpen(): void; onShort?(): void; onDuplicate(): void; onDelete(): void; children: JSX.Element }) {
  return (
    <ContextMenu modal={false}>
      <ContextMenuTrigger as="div" class="contents">
        {props.children}
      </ContextMenuTrigger>
      <ContextMenuPortal>
        <ContextMenuContent class="w-45 gap-0">
          <ContextMenuItem onSelect={() => props.onOpen()}>{t("Open")}</ContextMenuItem>
          <Show when={props.onShort}>
            <ContextMenuItem onSelect={() => props.onShort?.()}>{t("Auto-edit")}</ContextMenuItem>
          </Show>
          <ContextMenuItem onSelect={() => props.onDuplicate()}>{t("Duplicate")}</ContextMenuItem>
          <ContextMenuSeparator class="my-2" />
          <ContextMenuItem variant="destructive" onSelect={() => props.onDelete()}>{t("Delete")}</ContextMenuItem>
        </ContextMenuContent>
      </ContextMenuPortal>
    </ContextMenu>
  );
}

/** Over the preview of a project without a video: the two ways to give it one. */
export function EmptyProject(props: { streams: ClipStream[]; busy: boolean; onFiles(files: File[]): void; onClip(clip: ClipEdit): void }) {
  const [picking, setPicking] = createSignal(false);
  const found = () => props.streams.filter((stream) => !isUploads(stream.video.id) && stream.clips.some((clip) => !clip.hidden));
  return (
    <div class="flex w-44 max-w-[80%] flex-col gap-2 *:w-full">
      <UploadClipsButton look="main" busy={props.busy} onFiles={props.onFiles} />
      <Show when={found().length}>
        <Button variant="secondary" class="h-8 px-3" onClick={() => setPicking(true)}>
          {t("Pick a clip")}
        </Button>
        <ClipPicker
          open={picking()}
          title={t("Pick a clip")}
          action={t("Use")}
          streams={found()}
          onClose={() => setPicking(false)}
          onPick={(clip, stream) => {
            setPicking(false);
            props.onClip({ ...duplicateClip(clip), video: structuredClone(videoOf(stream, clip)) });
          }}
        />
      </Show>
    </div>
  );
}
