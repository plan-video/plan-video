/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useSearchParams } from "@solidjs/router";
import Ellipsis from "lucide-solid/icons/ellipsis";
import Plus from "lucide-solid/icons/plus";
import { For, Show, createMemo, createSignal, onCleanup, untrack, type JSX } from "solid-js";
import { toast } from "somoto";

import { CardAction } from "@/components/clips/channels";
import { THUMB_GRID } from "@/components/dashboard/page-skeleton";
import { DashboardCardButton, DashboardCardPreview } from "@/components/dashboard/shared";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { TextField, TextFieldInput } from "@/components/ui/text-field";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { isPsd } from "@/lib/psd-template";
import { fitsSettings, type VodChannel, type VodSettings } from "@/lib/vod-studio";
import { BUILTIN, copyDesign, defaultDesign, designIdOf, designName, designsOf, dropTemplate, keepDesign, renameDesign, wantsFace, type ThumbInput, type VodThumb } from "@/lib/vod-thumbnail";
import type { StreamRow } from "@/lib/vod-workspace";

import { lookingFor, useStreamFace } from "./stream-face";
import { ThumbStudio, importTemplate } from "./thumb-studio";
import { DONE } from "./thumb-workspace";
import { FileInput, ThumbnailPreview } from "./thumbnail-editor";
import { ChannelPicture } from "./vod-bits";
import { channelName, latestOf, sampleOf, settingsOf, useVods } from "./vod-shared";
import type { Listings } from "./vod-listings";
import { rowsOf } from "./vod-streams";

/** VOD Studio's Thumbnails tab: everyone's designs or one channel's, which a video picks from as it's published, or one design's editor. */
export function VodThumbnails(props: { rows: StreamRow[]; listings: Listings; onClose(): void }): JSX.Element {
  const vods = useVods();
  const [params] = useSearchParams<{ design?: string }>();
  const open = () => designsOf(settingsOf(vods.channel())).find((one) => one.id === params.design)?.id;
  return (
    <Show when={open()} keyed fallback={<Designs listings={props.listings} />}>
      {(id) => <DesignEditor id={id} rows={props.rows} onClose={props.onClose} />}
    </Show>
  );
}

function useSave() {
  const vods = useVods();
  return (patch: Partial<VodSettings>, channel?: string) => vods.saveSettings(patch, channel).catch((error) => toast.error(error instanceof Error ? error.message : String(error)));
}

const TILE = "flex aspect-video w-full flex-col items-center justify-center rounded-lg bg-foreground/6 px-6 text-center transition-colors group-hover:bg-foreground/9";
const TILE_MARK = "mb-3 grid size-10 place-items-center rounded-lg";

/** What a tile that adds a design says, under its mark. */
function TileWords(props: { title: string; text: string }): JSX.Element {
  return (
    <>
      <span class="text-sm font-medium text-foreground">{props.title}</span>
      <span class="mt-1 text-xs text-muted-foreground">{props.text}</span>
    </>
  );
}

/** Where a tile's mark and words are, so its menu opens beside them and not at its far edge. */
const middleOf = (tile?: HTMLElement) => {
  const box = tile?.getBoundingClientRect();
  return box && { x: box.x, y: box.y + box.height / 2 - 52, width: box.width, height: 104 };
};

/** A tile that adds a design. With several streamers on the page it asks whose first. */
function AddTile(props: { channels: VodChannel[]; disabled?: boolean; onPick(channel: VodChannel): void; children: JSX.Element }): JSX.Element {
  const BUTTON = "group block w-full min-w-0 cursor-pointer rounded-xl p-2 text-left outline-none disabled:pointer-events-none";
  const face = () => <span class={cx(TILE, "group-focus-visible:ring-2 group-focus-visible:ring-ring group-data-expanded:bg-foreground/9")}>{props.children}</span>;
  return (
    <Show
      when={props.channels.length > 1}
      fallback={
        <button type="button" class={BUTTON} disabled={props.disabled} onClick={() => props.channels[0] && props.onPick(props.channels[0])}>
          {face()}
        </button>
      }
    >
      <DropdownMenu placement="bottom" getAnchorRect={middleOf}>
        <DropdownMenuTrigger as="button" type="button" class={BUTTON} disabled={props.disabled}>
          {face()}
        </DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent class="min-w-52">
            <For each={props.channels}>
              {(channel) => (
                <DropdownMenuItem tone="neutral" class="gap-2" onSelect={() => props.onPick(channel)}>
                  <ChannelPicture channel={channel} />
                  <span class="min-w-0 flex-1 truncate">{channelName(channel)}</span>
                </DropdownMenuItem>
              )}
            </For>
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </DropdownMenu>
    </Show>
  );
}

function Designs(props: { listings: Listings }): JSX.Element {
  const vods = useVods();
  const keep = useKeep();
  const shown = createMemo(() => (vods.picked() ? [vods.picked()!] : vods.channels()));
  // By id, as a saved design makes its channel anew.
  const ids = createMemo(() => shown().map((one) => one.id), undefined, { equals: sameIds });

  const create = async (channel: VodChannel) => {
    const settings = settingsOf(channel);
    const designs = designsOf(settings);
    const names = new Set(designs.map((one) => designName(one.design)));
    let n = designs.length + 1;
    while (names.has(t("Template {n}", { n }))) n++;
    const { id, patch } = copyDesign(settings, defaultDesign(), t("Template {n}", { n }));
    if (await keep(channel, patch)) vods.go({ tab: "thumbnails", channel: channel.id, design: id });
  };

  let input!: HTMLInputElement;
  let into: string | undefined;
  const [reading, setReading] = createSignal(false);
  const add = async (file: File) => {
    const id = into;
    setReading(true);
    try {
      const template = await importTemplate(file);
      const channel = shown().find((one) => one.id === id);
      if (!template || !channel) return;
      if (await keep(channel, { templates: [...(settingsOf(channel).templates ?? []), template] })) vods.go({ tab: "thumbnails", channel: channel.id, design: template.id });
    } finally {
      setReading(false);
    }
  };

  return (
    <div class="min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-16 max-md:px-2">
      <div class={THUMB_GRID}>
        <For each={ids()}>
          {(id) => {
            const channel = createMemo((last?: VodChannel) => shown().find((one) => one.id === id) ?? last!);
            return <ChannelDesigns channel={channel()} listings={props.listings} whose={!vods.picked()} />;
          }}
        </For>
        <AddTile channels={shown()} onPick={(channel) => void create(channel)}>
          <span class={cx(TILE_MARK, "bg-foreground/10 text-foreground")} aria-hidden="true">
            <Plus class="size-5" />
          </span>
          <TileWords title={t("New template")} text={t("Make another look for your videos")} />
        </AddTile>
        <AddTile
          channels={shown()}
          disabled={reading()}
          onPick={(channel) => {
            into = channel.id;
            input.click();
          }}
        >
          <span class={cx(TILE_MARK, "bg-[#001e36] text-lg font-bold tracking-tight text-[#31a8ff]")} aria-hidden="true">
            Ps
          </span>
          <TileWords title={reading() ? t("Reading…") : t("Import a Photoshop file")} text={t("Change its words and pictures for each video")} />
        </AddTile>
      </div>
      <FileInput ref={(el) => (input = el)} accept=".psd,.psb" disabled={reading()} onFile={(file) => void add(file)} />
    </div>
  );
}

const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => id === b[i]);

/** Saves what adds a design to a channel, unless it's full; whether it did. */
function useKeep() {
  const save = useSave();
  return async (channel: VodChannel, patch: Partial<VodSettings>) => {
    if (!fitsSettings({ ...settingsOf(channel), ...patch })) {
      toast.error(t("This channel has no room for another template"), { description: t("Remove a template you don't use, then add this one.") });
      return false;
    }
    await save(patch, channel.id);
    return true;
  };
}

/** One channel's designs, as cards of the page's grid. `whose`: they say which channel's they are. */
function ChannelDesigns(props: { channel: VodChannel; listings: Listings; whose: boolean }): JSX.Element {
  const vods = useVods();
  const save = useSave();
  const keep = useKeep();
  const settings = () => settingsOf(props.channel);
  const sample = createMemo(() => sampleOf(props.channel, vods.parts(), rowsOf(vods, props.listings, props.channel)));
  /** The stream they're drawn on is known, or can't be: drawn before that, they'd change under the person. */
  const known = () => !!latestOf(props.channel, vods.parts()) || !props.listings.of(props.channel.twitch_login).loading;

  const designs = createMemo(() => designsOf(settings()));
  // One face of a channel's is enough to show its designs on; each video's own is found as it's published.
  useStreamFace(
    () => {
      const { input, stream } = sample();
      return known() && stream && !input.face && designs().some((one) => wantsFace(one.design, input.photos)) ? { channel: props.channel, stream, category: input.sources.category } : null;
    },
    vods.showFaces,
  );
  // By id, so a change to one design doesn't draw every card again.
  const ids = createMemo(() => designs().map((one) => one.id), undefined, { equals: sameIds });

  // Kept once the dialog closes, so it still shows the template as it fades out.
  const [removing, setRemoving] = createSignal<{ id: string; design: VodThumb } | null>(null);
  const [asked, setAsked] = createSignal<{ id: string; design: VodThumb } | null>(null);
  const remove = (id: string, design: VodThumb) => {
    setAsked({ id, design });
    setRemoving({ id, design });
  };
  const confirmRemove = () => {
    const one = removing();
    setRemoving(null);
    if (one) void save(dropTemplate(settings(), one.id), props.channel.id);
  };

  return (
    <>
      <For each={ids()}>
        {(id) => {
          const design = createMemo((last?: VodThumb) => designs().find((one) => one.id === id)?.design ?? last!);
          return (
            <DesignCard
              design={design()}
              input={known() ? sample().input : null}
              whose={props.whose ? props.channel : undefined}
              onOpen={() => vods.go({ tab: "thumbnails", channel: props.channel.id, design: id })}
              onRename={(name) => void save(renameDesign(settings(), design(), name), props.channel.id)}
              onDuplicate={() => void keep(props.channel, copyDesign(settings(), design(), t("{name} copy", { name: designName(design()) })).patch)}
              onRemove={id === BUILTIN ? undefined : () => remove(id, design())}
            />
          );
        }}
      </For>
      <AlertDialog open={!!removing()} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent class="sm:max-w-md">
          <Show when={asked()}>
            {(one) => (
              <>
                <div class="relative aspect-video w-full overflow-hidden rounded-lg bg-(--plane-layer-3)">
                  <ThumbnailPreview design={one().design} input={sample().input} class="absolute inset-0 size-full rounded-none" />
                </div>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t("Remove this template?")}</AlertDialogTitle>
                  <AlertDialogDescription>{t("“{name}” goes from this channel. Videos already sent keep their thumbnails.", { name: designName(one().design) })}</AlertDialogDescription>
                </AlertDialogHeader>
              </>
            )}
          </Show>
          <AlertDialogFooter>
            <Button variant="secondary" onClick={() => setRemoving(null)}>
              {t("Cancel")}
            </Button>
            <Button variant="destructive" onClick={confirmRemove}>
              {t("Remove")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** One design among the channel's; `input` is null until it's known what to draw it on, `whose` is named on it, and the built-in one can't be removed. */
function DesignCard(props: { design: VodThumb; input: ThumbInput | null; whose?: VodChannel; onOpen(): void; onRename(name: string): void; onDuplicate(): void; onRemove?: () => void }): JSX.Element {
  const name = () => designName(props.design);
  const [draft, setDraft] = createSignal<string | null>(null);
  const renaming = () => draft() !== null;
  // Started once the menu has closed, so focus doesn't go back to its button.
  let renameOnClose = false;
  const rename = () => {
    const next = draft()?.trim();
    setDraft(null);
    if (next && next !== name()) props.onRename(next);
  };
  return (
    <DashboardCardButton onClick={() => !renaming() && props.onOpen()} onDelete={props.onRemove}>
      <DashboardCardPreview class="rounded-lg border-0 bg-foreground/6">
        <Show when={props.input}>{(input) => <ThumbnailPreview design={props.design} input={input()} class="absolute inset-0 size-full rounded-none bg-transparent" />}</Show>
        <Show when={!renaming()}>
          <CardAction label={t("Edit")} />
        </Show>
        {/* The menu's own presses reach the card too, even from its portal. */}
        <span class="absolute top-2 right-2" onClick={(event) => event.stopPropagation()}>
          <DropdownMenu placement="bottom-end">
            <DropdownMenuTrigger
              as="button"
              type="button"
              class="grid size-7 cursor-pointer place-items-center rounded-md bg-black/70 text-white opacity-0 outline-none transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-black/85 data-expanded:opacity-100 pointer-coarse:size-9 pointer-coarse:opacity-100 focus-ring"
              aria-label={t("Options for {name}", { name: name() })}
            >
              <Ellipsis class="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuPortal>
              <DropdownMenuContent
                class="w-40"
                onCloseAutoFocus={(event: Event) => {
                  if (!renameOnClose) return;
                  renameOnClose = false;
                  event.preventDefault();
                  setDraft(name());
                }}
              >
                <DropdownMenuItem onSelect={() => (renameOnClose = true)}>{t("Rename")}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => props.onDuplicate()}>{t("Duplicate")}</DropdownMenuItem>
                <Show when={props.onRemove}>
                  {(remove) => (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onSelect={() => remove()()}>
                        {t("Remove")}
                      </DropdownMenuItem>
                    </>
                  )}
                </Show>
              </DropdownMenuContent>
            </DropdownMenuPortal>
          </DropdownMenu>
        </span>
      </DashboardCardPreview>
      <div class="flex h-5 min-w-0 items-center gap-3 px-0.5">
        <Show when={renaming()} fallback={<p class="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{name()}</p>}>
          <TextField class="contents">
            <TextFieldInput
              uiSize="compact"
              type="text"
              maxLength={80}
              ref={(el: HTMLInputElement) => queueMicrotask(() => (el.focus(), el.select()))}
              value={untrack(draft) ?? ""}
              onInput={(event) => setDraft(event.currentTarget.value)}
              onClick={(event: MouseEvent) => event.stopPropagation()}
              onBlur={rename}
              onKeyDown={(event: KeyboardEvent) => {
                event.stopPropagation();
                if (event.key === "Enter") rename();
                if (event.key === "Escape") setDraft(null);
              }}
              aria-label={t("Name")}
              class="h-6 min-w-0 flex-1 border border-ring bg-input px-1 py-0 ring-1 ring-inset ring-ring"
            />
          </TextField>
        </Show>
        <Show when={isPsd(props.design)}>
          <span class="shrink-0 text-xs text-muted-foreground">{t("From Photoshop")}</span>
        </Show>
        <Show when={props.whose}>
          {(channel) => (
            <span class="flex min-w-0 shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
              <ChannelPicture channel={channel()} />
              <span class="max-w-36 truncate">{channelName(channel())}</span>
            </span>
          )}
        </Show>
      </div>
    </DashboardCardButton>
  );
}

/** One of the channel's designs, open to change; saved as it rests. */
function DesignEditor(props: { id: string; rows: StreamRow[]; onClose(): void }): JSX.Element {
  const vods = useVods();
  const save = useSave();
  const settings = () => settingsOf(vods.channel());
  const sample = createMemo(() => sampleOf(vods.channel(), vods.parts(), props.rows));
  useStreamFace(
    () => {
      const { input, stream } = sample();
      const [channel, current] = [vods.channel(), design()];
      return channel && current && stream && !input.face && wantsFace(current, input.photos) ? { channel, stream, category: input.sources.category } : null;
    },
    vods.showFaces,
  );

  // Changes come on every drag step; they're saved once the hand rests.
  let pending: ReturnType<typeof setTimeout> | undefined;
  const [unsaved, setUnsaved] = createSignal<{ channel: string; design: VodThumb } | null>(null);
  const design = () => {
    const held = unsaved();
    if (held && held.channel === vods.channel()?.id && designIdOf(held.design) === props.id) return held.design;
    return designsOf(settings()).find((one) => one.id === props.id)?.design;
  };
  const flush = () => {
    clearTimeout(pending);
    pending = undefined;
    const held = unsaved();
    if (held && held.channel === vods.channel()?.id) void save(keepDesign(settings(), held.design));
  };
  const change = (next: VodThumb) => {
    const channel = vods.channel()?.id;
    if (!channel) return;
    setUnsaved({ channel, design: next });
    clearTimeout(pending);
    pending = setTimeout(flush, 600);
  };
  onCleanup(() => pending !== undefined && flush());

  return (
    <Show when={design()}>
      {(current) => (
        <ThumbStudio
          designs={designsOf(settings())}
          onSwitch={(id) => vods.go({ tab: "thumbnails", design: id })}
          design={current()}
          input={sample().input}
          suggest={sample().suggest}
          looking={lookingFor(sample().stream?.vod)}
          pictures={settings().pictures ?? []}
          onChange={change}
          onPictures={(pictures) => void save({ pictures })}
          footer={
            <Button class={DONE} onClick={() => (flush(), props.onClose())}>
              {t("Done")}
            </Button>
          }
        />
      )}
    </Show>
  );
}
