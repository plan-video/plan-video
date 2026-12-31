/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createMemo, createResource, createSignal, on, onCleanup, type JSX } from "solid-js";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { renameFile } from "@/components/dashboard/library-actions";
import { tooLongFor, whenLabel } from "@/components/dashboard/library-editors";
import { Highlighted, Waveform, dimensions, kindName, wordCount } from "@/components/dashboard/library-parts";
import { PlaneIcon, type PlaneIconName } from "@/components/dashboard/plane-icons";
import { PlatformLogo, PlatformLogos } from "@/components/publish/controls";
import { PictureEditor } from "@/components/publish/picture-editor";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { Switch, SwitchControl, SwitchInput, SwitchLabel, SwitchThumb } from "@/components/ui/switch";
import { cx } from "@/lib/cva";
import { intlLocale, t } from "@/lib/i18n";
import type { LibraryFile } from "@/lib/library-files";
import { mediaFile, type MediaItem } from "@/lib/media-library";
import { SOCIAL_PLATFORMS, formatDuration, tooLarge, type PlatformId } from "@/lib/social";
import { formatBytes, videoProblems } from "@/lib/social-media";
import { setVaultSignature, vaultSignature } from "@/lib/vault";

type Fit = { id: PlatformId; name: string; level: "ready" | "warning" | "error"; note: string };

function fitsOf(item: MediaItem): Fit[] {
  const aspect = item.width && item.height ? item.width / item.height : 0;
  const { kind } = item;
  if (kind === "audio") return [];
  return SOCIAL_PLATFORMS.filter((platform) => platform.kinds.includes(kind)).map((platform): Fit => {
    const fit = (level: Fit["level"], note: string): Fit => ({ id: platform.id, name: platform.name, level, note });
    if (item.kind === "video") {
      if (item.duration > platform.maxVideoSeconds) return fit("error", t("Up to {duration}", { duration: formatDuration(platform.maxVideoSeconds) }));
      if (tooLarge({ bytes: item.size }, platform.maxVideoBytes)) return fit("error", t("Up to {size} MB", { size: (platform.maxVideoBytes ?? 0) / (1024 * 1024) }));
      if (platform.vertical && aspect > 0.8) return fit("warning", t("Plays with bars"));
      return fit("ready", t("Ready"));
    }
    if (platform.imageAspect && aspect && (aspect < platform.imageAspect.min || aspect > platform.imageAspect.max)) {
      return fit("warning", t("Cropped to fit"));
    }
    if (platform.vertical && !platform.imageAspect && aspect > 0.8) return fit("warning", t("Shows with bars"));
    return fit("ready", t("Ready"));
  });
}

function blockersOf(item: MediaItem): string[] {
  if (item.kind !== "video") return [];
  return videoProblems({ file: { name: item.name, type: item.type, size: item.size }, duration: item.duration, width: item.width, height: item.height });
}

export function MediaViewer(props: {
  items: readonly MediaItem[];
  id: string;
  onShow(id: string): void;
  onClose(): void;
  onUse(item: MediaItem): void;
  onDownload(item: MediaItem): void;
  onEdit(item: MediaItem): void;
}) {
  let content: HTMLDivElement | undefined;
  const index = () => props.items.findIndex((item) => item.id === props.id);
  const many = () => props.items.length > 1;
  const step = (by: number) => {
    const count = props.items.length;
    const next = count > 1 ? props.items[(index() + by + count) % count] : undefined;
    if (next) props.onShow(next.id);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if ((event.target as HTMLElement).closest("video")) return;
    if (event.key === "ArrowLeft") step(-1);
    else if (event.key === "ArrowRight") step(1);
    else return;
    event.preventDefault();
  };

  return (
    <Dialog open onOpenChange={(next) => !next && props.onClose()}>
      <DialogPortal>
        <DialogContent
          ref={content}
          showCloseButton={false}
          overlayClass="bg-black/95"
          class="top-0 left-0 flex size-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 bg-transparent p-0 shadow-none outline-none sm:max-w-none"
          onKeyDown={onKeyDown}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            content?.focus();
          }}
        >
          <Show when={props.items[index()]}>
            {(item) => (
              <>
                <header class="flex h-14 shrink-0 items-center gap-2 pl-5 pr-3">
                  <div class="flex min-w-0 flex-1 items-baseline gap-2.5">
                    <DialogTitle class="truncate text-sm font-medium text-white">{item().name}</DialogTitle>
                    <span class="shrink-0 text-xs text-white/50 tabular-nums">
                      {dimensions(item())}
                      {item().kind === "video" ? ` · ${formatDuration(item().duration)}` : ""}
                      {many() ? ` · ${t("{current} of {total}", { current: index() + 1, total: props.items.length })}` : ""}
                    </span>
                  </div>
                  <Show when={item().kind === "image"}>
                    <Button variant="ghost" class="gap-1 pl-1 text-white hover:bg-white/10 hover:text-white" onClick={() => props.onEdit(item())}>
                      <Icon name="crop" class="size-5" />
                      {t("Edit")}
                    </Button>
                  </Show>
                  <Button variant="ghost" class="gap-1 pl-1 text-white hover:bg-white/10 hover:text-white" onClick={() => props.onUse(item())}>
                    <Icon name="document" class="size-5" />
                    {t("Use in post")}
                  </Button>
                  <Button variant="ghost" class="gap-1 pl-1 text-white hover:bg-white/10 hover:text-white" onClick={() => props.onDownload(item())}>
                    <Icon name="download" class="size-5" />
                    {t("Download")}
                  </Button>
                  <Button variant="ghost" size="icon-square" aria-label={t("Close")} class="text-white hover:bg-white/10" onClick={() => props.onClose()}>
                    <Icon name="close-remove" />
                  </Button>
                </header>

                <div
                  class="relative flex min-h-0 flex-1 items-center justify-center px-16 pb-12"
                  onClick={(event) => event.target === event.currentTarget && props.onClose()}
                >
                  <Show when={props.id} keyed>
                    <ViewerFile item={item()} />
                  </Show>
                  <Show when={many()}>
                    <ViewerStep label={t("Previous")} icon="chevron-left" class="left-3" onClick={() => step(-1)} />
                    <ViewerStep label={t("Next")} icon="chevron-right" class="right-3" onClick={() => step(1)} />
                  </Show>
                </div>
              </>
            )}
          </Show>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

export function LibraryPictureEditor(props: { item: MediaItem; onSave(file: File): Promise<void>; onClose(): void }) {
  const [file] = createResource(() => props.item, mediaFile);
  const ready = () => (file.state === "ready" ? file() : null);
  createEffect(() => {
    if (file.loading || ready()) return;
    toast.error(t("The picture could not be read."));
    props.onClose();
  });
  return (
    <Show when={ready()} keyed>
      {(picked) => <PictureEditor file={picked} saveLabel={t("Save copy")} onSave={(edited) => props.onSave(edited)} onClose={() => props.onClose()} />}
    </Show>
  );
}

function ViewerStep(props: { label: string; icon: string; class: string; onClick(): void }) {
  return (
    <button
      type="button"
      aria-label={props.label}
      title={props.label}
      class={cx(
        "absolute top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-white/8 text-white/80 press hover:bg-white/15 hover:text-white focus-ring",
        props.class,
      )}
      onClick={() => props.onClick()}
    >
      <Icon name={props.icon} class="size-5" />
    </button>
  );
}

function ViewerFile(props: { item: MediaItem }) {
  const [url, setUrl] = createSignal<string | null>(null);
  let made: string | null = null;
  let alive = true;
  void mediaFile(props.item).then((file) => {
    if (!alive) return;
    if (!file) {
      toast.error(t("Could not open {name}", { name: props.item.name }));
      return;
    }
    made = URL.createObjectURL(file);
    setUrl(made);
  });
  onCleanup(() => {
    alive = false;
    if (made) URL.revokeObjectURL(made);
  });

  return (
    <Show
      when={url()}
      fallback={<img src={props.item.poster} alt="" draggable={false} class="size-full object-contain opacity-60" />}
    >
      {(src) => (
        <Show
          when={props.item.kind === "video"}
          fallback={<img src={src()} alt={props.item.name} draggable={false} class="max-h-full max-w-full object-contain" />}
        >
          <video src={src()} poster={props.item.poster} controls autoplay playsinline class="max-h-full max-w-full rounded-md" />
        </Show>
      )}
    </Show>
  );
}

export type FileActions = {
  onOpen(): void;
  onUse(): void;
  onEdit?(): void;
  onCopy?(): void;
  onDownload?(): void;
  onStar(): void;
  onDelete(): void;
  onClose(): void;
};

const joined = (names: readonly string[]) => names.join(", ");

const LABEL = "text-xs text-(--plane-text-tertiary)";

export function FileDetails(props: FileActions & { file: LibraryFile; rename: boolean; move: JSX.Element }) {
  const rows = (): [string, JSX.Element][] => {
    const file = props.file;
    const list: [string, JSX.Element][] = [[t("Folder"), props.move]];
    if (file.store === "media") {
      if (file.kind !== "audio") list.push([t("Dimensions"), dimensions(file.media)]);
      if (file.media.duration) list.push([t("Length"), formatDuration(file.media.duration)]);
      list.push([t("Size"), formatBytes(file.media.size)]);
    } else if (file.store === "vault") {
      list.push([t("Length"), wordCount(file.text.body, file.kind === "hashtags")]);
    } else {
      list.push([t("Goes out"), whenLabel(file.template)]);
      if (file.template.thread.length) list.push([t("Thread"), t("{count, plural, one {# follow-up} other {# follow-ups}}", { count: file.template.thread.length })]);
    }
    list.push([t("Added"), new Date(file.createdAt).toLocaleDateString(intlLocale(), { dateStyle: "medium" })]);
    if (file.kind !== "audio") list.push([t("Used in posts"), file.uses ? t("{count, plural, =1 {Once} other {# times}}", { count: file.uses }) : t("Not yet")]);
    return list;
  };

  return (
    <aside
      aria-label={props.file.name}
      class="flex w-80 shrink-0 flex-col border-l border-(--plane-border-subtle) animate-in fade-in-0 slide-in-from-right-2 duration-200 max-md:absolute max-md:inset-0 max-md:z-20 max-md:w-full max-md:border-l-0 max-md:bg-(--plane-surface-1)"
    >
      <div class="flex h-11 shrink-0 items-center gap-0.5 pr-2 pl-4">
        <p class="min-w-0 flex-1 truncate text-sm font-medium text-(--plane-text-primary)">{kindName(props.file)}</p>
        <Tool icon="star" label={props.file.starred ? t("Remove star") : t("Add star")} filled={props.file.starred} onClick={() => props.onStar()} />
        <Show when={props.onDownload}>{(run) => <Tool icon="download" label={t("Download")} onClick={() => run()()} />}</Show>
        <Show when={props.onCopy}>{(run) => <Tool icon="copy" label={t("Copy")} onClick={() => run()()} />}</Show>
        <Tool icon="trash" label={t("Delete")} onClick={() => props.onDelete()} />
        <Tool icon="close" label={t("Close")} onClick={() => props.onClose()} />
      </div>

      <div class="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 pt-1 pb-5">
        <Show when={props.file.store === "media" ? props.file.media : undefined} fallback={<Words file={props.file} onOpen={() => props.onOpen()} />}>
          {(item) => (
            <Show when={item().kind !== "audio"} fallback={<SongPreview item={item()} />}>
              <MediaPreview item={item()} onOpen={() => props.onOpen()} />
            </Show>
          )}
        </Show>

        <div class="flex flex-col gap-3">
          <NameField file={props.file} focus={props.rename} />
          <dl class="flex flex-col gap-1">
            <For each={rows()}>
              {([label, value]) => (
                <div class="flex min-h-6 items-center gap-3 text-xs">
                  <dt class={cx("w-24 shrink-0", LABEL)}>{label}</dt>
                  <dd class="min-w-0 flex-1 truncate text-(--plane-text-primary) tabular-nums">{value}</dd>
                </div>
              )}
            </For>
          </dl>
        </div>

        <Show when={props.file.store === "media" && props.file.kind !== "audio" ? props.file.media : undefined}>{(item) => <WhereItFits item={item()} />}</Show>
        <Show when={props.file.store === "vault" ? props.file.text : undefined}>
          {(text) => (
            <>
              <Show when={tooLongFor(text().body).length}>
                <p class="text-xs text-meter-yellow">
                  {text().kind === "hashtags"
                    ? t("Too many hashtags for {platforms}", { platforms: joined(tooLongFor(text().body)) })
                    : t("Too long for {platforms}", { platforms: joined(tooLongFor(text().body)) })}
                </p>
              </Show>
              <Switch checked={vaultSignature()?.id === text().id} onChange={(on: boolean) => setVaultSignature(on ? text().id : null)} class="flex items-center gap-4">
                <SwitchLabel class="min-w-0 flex-1 cursor-pointer text-xs font-normal">
                  <span class="block text-(--plane-text-primary)">{t("Use as signature")}</span>
                  <span class={cx("mt-0.5 block", LABEL)}>{t("New posts end with it.")}</span>
                </SwitchLabel>
                <SwitchInput aria-label={t("Use as signature")} />
                <SwitchControl variant="compact">
                  <SwitchThumb variant="compact" />
                </SwitchControl>
              </Switch>
            </>
          )}
        </Show>
      </div>

      {/* Tall enough to centre on the Assistant's button, and stops short of it. */}
      <div class="flex h-18 shrink-0 items-center gap-1.5 border-t border-(--plane-border-subtle) px-4 md:pr-18">
        <Button class="flex-1" onClick={() => (props.file.kind === "audio" ? props.onEdit?.() : props.onUse())}>
          {props.file.kind === "audio" ? t("Use in a new video") : t("Use in post")}
        </Button>
        <Show when={props.file.kind !== "audio" && props.onEdit}>
          {(run) => (
            <Button variant="secondary" class="px-3" onClick={() => run()()}>
              {t("Edit")}
            </Button>
          )}
        </Show>
      </div>
    </aside>
  );
}

function Tool(props: { icon: PlaneIconName; label: string; filled?: boolean; onClick(): void }) {
  return (
    <button
      type="button"
      aria-label={props.label}
      title={props.label}
      class="grid size-7 place-items-center rounded-md text-(--plane-text-tertiary) outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary) focus-ring"
      onClick={() => props.onClick()}
    >
      <PlaneIcon name={props.icon} class={cx("size-4", props.filled && "fill-current text-(--plane-text-secondary)")} />
    </button>
  );
}

/** Plays right here: a song has nothing to open large. */
function SongPreview(props: { item: MediaItem }) {
  const [playing, setPlaying] = createSignal(false);
  const [at, setAt] = createSignal(0);
  const audio = new Audio();
  const share = () => (props.item.duration ? Math.min(1, at() / props.item.duration) : 0);
  let url: string | undefined;

  audio.ontimeupdate = () => setAt(audio.currentTime);
  audio.onplay = () => setPlaying(true);
  audio.onpause = () => setPlaying(false);
  onCleanup(() => {
    audio.pause();
    audio.removeAttribute("src");
    if (url) URL.revokeObjectURL(url);
  });

  const ready = (async () => {
    const file = await mediaFile(props.item);
    if (file) audio.src = url = URL.createObjectURL(file);
    return !!file;
  })();
  const play = async () => {
    if (!audio.paused) return audio.pause();
    if (!(await ready)) return void toast.error(t("Could not open {name}", { name: props.item.name }));
    await audio.play().catch(() => undefined);
  };
  const seek = async (event: MouseEvent & { currentTarget: HTMLElement }) => {
    const box = event.currentTarget.getBoundingClientRect();
    const to = ((event.clientX - box.left) / box.width) * props.item.duration;
    if (!(await ready)) return;
    audio.currentTime = to;
    setAt(to);
  };

  return (
    <div class="flex h-28 shrink-0 items-center gap-3 rounded-lg bg-(--plane-layer-3) px-3.5">
      <button
        type="button"
        aria-label={playing() ? t("Pause") : t("Play {name}", { name: props.item.name })}
        class="grid size-9 shrink-0 place-items-center rounded-full bg-(--plane-text-primary) text-(--plane-surface-1) outline-none focus-ring"
        onClick={() => void play()}
      >
        <Icon name={playing() ? "pause" : "play"} class="size-6" />
      </button>
      {/* The keyboard has the play button; this only jumps to where it's clicked. */}
      <span class="relative h-14 min-w-0 flex-1" onClick={(event) => void seek(event)}>
        <Waveform stretch poster={props.item.poster} class="inset-0" />
        <span class="absolute inset-0" style={{ "clip-path": `inset(0 ${(1 - share()) * 100}% 0 0)` }}>
          <Waveform stretch poster={props.item.poster} class="inset-0 bg-(--plane-accent-primary)" />
        </span>
      </span>
      <span class="w-7 shrink-0 text-right text-xs text-(--plane-text-tertiary) tabular-nums">{formatDuration(playing() || at() ? at() : props.item.duration)}</span>
    </div>
  );
}

function MediaPreview(props: { item: MediaItem; onOpen(): void }) {
  const [url, setUrl] = createSignal<string | null>(null);
  const video = () => props.item.kind === "video";
  if (props.item.kind === "image") {
    let made: string | null = null;
    let alive = true;
    void mediaFile(props.item).then((file) => {
      if (!alive || !file) return;
      made = URL.createObjectURL(file);
      setUrl(made);
    });
    onCleanup(() => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    });
  }
  return (
    <button
      type="button"
      aria-label={video() ? t("Play {name}", { name: props.item.name }) : t("Open {name}", { name: props.item.name })}
      class={cx("group/preview relative grid h-56 shrink-0 place-items-center overflow-hidden rounded-lg bg-(--plane-layer-3) outline-none focus-ring", video() ? "cursor-pointer" : "cursor-zoom-in")}
      onClick={() => props.onOpen()}
    >
      <img src={url() ?? props.item.poster} alt="" draggable={false} class="absolute inset-0 size-full object-contain" />
      <Show when={video()}>
        <span class="absolute grid size-11 place-items-center rounded-full bg-black/60 text-white transition-colors group-hover/preview:bg-black/75">
          <Icon name="play" class="size-6" />
        </span>
      </Show>
    </button>
  );
}

function Words(props: { file: LibraryFile; onOpen(): void }) {
  const text = () => (props.file.store === "vault" ? props.file.text.body : props.file.store === "template" ? props.file.template.caption : "");
  const platforms = () => (props.file.store === "template" ? props.file.template.platforms : []);
  return (
    <button
      type="button"
      aria-label={t("Edit {name}", { name: props.file.name })}
      class="flex max-h-72 min-h-32 shrink-0 cursor-text flex-col gap-2.5 overflow-y-auto rounded-lg bg-(--plane-layer-3) p-3.5 text-left outline-none focus-ring"
      onClick={() => props.onOpen()}
    >
      <Show when={platforms().length}>
        <span class="flex shrink-0 flex-wrap items-center gap-1.5">
          <PlatformLogos ids={platforms()} logoClass="size-4.5" />
        </span>
      </Show>
      <span class="text-[13px] leading-5 whitespace-pre-line break-words text-(--plane-text-secondary)">
        <Show when={text().trim()} fallback={<span class="text-(--plane-text-placeholder)">{t("No caption")}</span>}>
          <Highlighted text={text()} />
        </Show>
      </span>
    </button>
  );
}

function NameField(props: { file: LibraryFile; focus: boolean }) {
  const [name, setName] = createSignal("");
  const [error, setError] = createSignal<string | null>(null);
  let field: HTMLInputElement | undefined;

  createEffect(on(() => props.file.name, (current) => setName(current)));
  createEffect(() => {
    if (!props.focus) return;
    // After the menu it was picked from has given the focus back.
    setTimeout(() => {
      field?.focus();
      field?.select();
    });
  });

  const commit = () => {
    if (name() === props.file.name) return;
    const problem = renameFile(props.file, name());
    setError(problem ?? null);
    if (problem) setName(props.file.name);
  };

  return (
    <div class="flex flex-col gap-1">
      <input
        ref={field}
        value={name()}
        aria-label={t("Name")}
        class="-mx-2 h-8 rounded-md border border-transparent bg-transparent px-2 text-[15px] font-medium text-ellipsis text-(--plane-text-primary) outline-none transition-colors hover:border-(--border-input) focus:border-primary focus:bg-input"
        onInput={(event) => {
          setName(event.currentTarget.value);
          setError(null);
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape") setName(props.file.name);
          if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur();
        }}
      />
      <Show when={error()}>
        <p class="text-xs text-destructive">{t(error() ?? "")}</p>
      </Show>
    </div>
  );
}

function WhereItFits(props: { item: MediaItem }) {
  const fits = createMemo(() => fitsOf(props.item));
  const blockers = createMemo(() => blockersOf(props.item));
  return (
    <section class="flex flex-col gap-1.5">
      <h3 class={LABEL}>{t("Where it fits")}</h3>
      <Show
        when={!blockers().length}
        fallback={
          <div class="flex items-start gap-2 rounded-lg bg-destructive/10 px-2.5 py-2 text-xs">
            <Icon name="alert-warning" class="-my-0.5 size-5 shrink-0 text-destructive" />
            <div class="flex flex-col gap-0.5">
              <span class="text-foreground">{t("Can't be posted as it is")}</span>
              <For each={blockers()}>{(problem) => <span class="text-muted-foreground">{t(problem)}</span>}</For>
            </div>
          </div>
        }
      >
        <ul class="flex flex-col">
          <For each={fits()}>
            {(fit) => (
              <li class="flex h-7 items-center gap-2">
                <PlatformLogo id={fit.id} class="size-4" />
                <span class="min-w-0 flex-1 truncate text-xs text-(--plane-text-primary)">{fit.name}</span>
                <span
                  class="shrink-0 text-xs"
                  classList={{
                    "text-(--plane-text-tertiary)": fit.level === "ready",
                    "text-(--plane-text-primary)": fit.level === "warning",
                    "text-destructive": fit.level === "error",
                  }}
                >
                  {fit.note}
                </span>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </section>
  );
}
