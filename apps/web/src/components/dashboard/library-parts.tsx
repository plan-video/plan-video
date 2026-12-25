/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createSignal, type Accessor, type JSX } from "solid-js";
import { Portal } from "solid-js/web";

import { whenLabel } from "@/components/dashboard/library-editors";
import { PlaneIcon, type PlaneIconName } from "@/components/dashboard/plane-icons";
import { createProjectMarquee, type MarqueeRect } from "@/components/dashboard/project-marquee";
import { PlatformLogos } from "@/components/publish/controls";
import { Button } from "@/components/ui/button";
import { cx } from "@/lib/cva";
import { intlLocale, msg, t } from "@/lib/i18n";
import type { LibraryFile } from "@/lib/library-files";
import type { MediaItem } from "@/lib/media-library";
import { captionLength, formatDuration, hashtagCount, isAspect } from "@/lib/social";
import { formatBytes } from "@/lib/social-media";

const ICONS: Record<LibraryFile["kind"], PlaneIconName> = {
  video: "video",
  image: "picture",
  audio: "music",
  caption: "text",
  hashtags: "hashtag",
  snippet: "text",
  template: "template",
};

export const fileIcon = (file: LibraryFile) => ICONS[file.kind];

const KIND_NAMES: Record<LibraryFile["kind"], string> = {
  video: msg("Video"),
  image: msg("Picture"),
  audio: msg("Music"),
  caption: msg("Caption"),
  hashtags: msg("Hashtag set"),
  snippet: msg("Snippet"),
  template: msg("Template"),
};

export const kindName = (file: LibraryFile) => t(KIND_NAMES[file.kind]);

const ASPECTS: [number, number][] = [
  [9, 16],
  [16, 9],
  [1, 1],
  [4, 5],
  [5, 4],
  [4, 3],
  [3, 4],
  [3, 2],
  [2, 3],
  [21, 9],
];

export function dimensions(item: MediaItem): string {
  if (!item.width) return t("Unknown size");
  const match = ASPECTS.find(([width, height]) => isAspect(item.width, item.height, width / height));
  return `${item.width} × ${item.height}${match ? ` · ${match[0]}:${match[1]}` : ""}`;
}

export function wordCount(body: string, hashtags: boolean): string {
  if (hashtags) return t("{count, plural, one {# hashtag} other {# hashtags}}", { count: hashtagCount(body) });
  const count = captionLength(body);
  return t("{count, plural, one {{number} character} other {{number} characters}}", { count, number: count.toLocaleString(intlLocale()) });
}

export function sizeOf(file: LibraryFile): string {
  if (file.store === "media") return formatBytes(file.media.size);
  if (file.store === "vault") return wordCount(file.text.body, file.kind === "hashtags");
  return whenLabel(file.template);
}

export function addedOn(iso: string): string {
  const date = new Date(iso);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(intlLocale(), { month: "short", day: "numeric", year: sameYear ? undefined : "numeric" });
}

export function Highlighted(props: { text: string }) {
  return (
    <For each={props.text.split(/([#@][\p{L}\p{N}_.]+)/u)}>
      {(part) => (/^[#@][\p{L}\p{N}_]/u.test(part) ? <span class="text-(--plane-accent-secondary)">{part}</span> : part)}
    </For>
  );
}

/** Wide pictures fill the 4:3 tile; upright and square ones show whole. */
const fills = (item: MediaItem) => item.width >= item.height * 1.2;

/** The song's own shape, in the colour of the text around it. */
export function Waveform(props: { poster: string; stretch?: boolean; class?: string }) {
  return (
    <Show when={props.poster} fallback={<PlaneIcon name="music" class="size-7 text-(--plane-text-tertiary)" />}>
      <span
        class={cx("absolute bg-(--plane-text-tertiary)", props.class)}
        style={{ "mask-image": `url("${props.poster}")`, "mask-size": props.stretch ? "100% 100%" : "contain", "mask-position": "center", "mask-repeat": "no-repeat" }}
      />
    </Show>
  );
}

/** What a file looks like, filling the tile it's put in. */
export function FilePicture(props: { file: LibraryFile; small?: boolean }) {
  const media = () => (props.file.store === "media" ? props.file.media : undefined);
  const words = () => (props.file.store === "vault" ? props.file.text.body : props.file.store === "template" ? props.file.template.caption : "");
  return (
    <Show
      when={media()}
      fallback={
        <Show when={!props.small} fallback={<PlaneIcon name={fileIcon(props.file)} class="size-3.5 text-(--plane-text-tertiary)" />}>
          <span class="flex size-full flex-col gap-2 overflow-hidden p-3.5 text-left [mask-image:linear-gradient(to_bottom,#000_70%,transparent_96%)]">
            <Show when={props.file.store === "template" ? props.file.template.platforms : undefined}>
              {(platforms) => (
                <Show when={platforms().length}>
                  <span class="flex shrink-0 items-center gap-1.5">
                    <PlatformLogos ids={platforms()} logoClass="size-4.5" />
                  </span>
                </Show>
              )}
            </Show>
            <span class="text-[13px] leading-5 whitespace-pre-line break-words text-(--plane-text-secondary)">
              <Show when={words().trim()} fallback={<span class="text-(--plane-text-placeholder)">{t("No caption")}</span>}>
                <Highlighted text={words()} />
              </Show>
            </span>
          </span>
        </Show>
      }
    >
      {(item) => (
        <>
          <Show when={props.file.kind === "audio"}>
            <Waveform poster={item().poster} class={props.small ? "inset-1.5" : "inset-x-6 inset-y-1/4"} />
          </Show>
          <Show when={props.file.kind !== "audio" && item().poster}>
            <img
              src={item().poster}
              alt=""
              loading="lazy"
              decoding="async"
              draggable={false}
              class={cx("absolute inset-0 size-full", props.small || fills(item()) ? "object-cover" : "object-scale-down")}
            />
          </Show>
          <Show when={!props.small && item().duration}>
            <span class="absolute right-2 bottom-2 rounded-md bg-black/60 px-1.5 py-1 text-[11px] leading-none font-medium text-white tabular-nums">{formatDuration(item().duration)}</span>
          </Show>
        </>
      )}
    </Show>
  );
}

export function CheckMark(props: { checked: boolean; class?: string; label: string; onClick(event: MouseEvent): void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={props.checked}
      aria-label={props.label}
      class={cx(
        "grid size-4 shrink-0 place-items-center rounded-sm border outline-none focus-ring",
        props.checked
          ? "border-primary bg-primary text-primary-foreground"
          : "border-(--plane-text-placeholder) text-transparent hover:border-(--plane-text-tertiary)",
        props.class,
      )}
      onClick={(event) => {
        event.stopPropagation();
        props.onClick(event);
      }}
      onDblClick={(event) => event.stopPropagation()}
    >
      <svg viewBox="0 0 14 14" class="size-3" fill="none" aria-hidden="true">
        <path d="M4 7.2 6.1 9.25 10 4.9" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </button>
  );
}

/** A file's icon turns into its checkbox under the pointer, so nothing covers the picture or the words. */
export function IconOrCheck(props: { icon?: PlaneIconName; name: string; checked: boolean; selecting: boolean; onCheck(event: MouseEvent): void }) {
  const showing = () => props.checked || props.selecting;
  return (
    <span class="relative grid size-4 shrink-0 place-items-center">
      <Show when={props.icon}>{(icon) => <PlaneIcon name={icon()} class={cx("size-3.5 text-(--plane-text-tertiary)", showing() ? "invisible" : "group-focus-within:invisible group-hover:invisible")} />}</Show>
      <CheckMark
        label={t("Select {name}", { name: props.name })}
        checked={props.checked}
        class={cx("absolute", !showing() && "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100", !showing() && props.icon && "[@media(hover:none)]:opacity-0!")}
        onClick={(event) => props.onCheck(event)}
      />
    </span>
  );
}

/** As the dashboard's other menus light up, not in the editor's blue. */
export const MENU_ROW =
  "gap-2 data-[highlighted]:bg-input data-[highlighted]:text-foreground data-[expanded]:bg-input data-[expanded]:text-foreground data-[highlighted]:[&_svg]:text-foreground";

export const TOUCH_SHOWN = "[@media(hover:none)]:opacity-100";

export function MoreButton(props: { label: string; class?: string; onOpen(event: MouseEvent): void }) {
  return (
    <button
      type="button"
      aria-label={props.label}
      aria-haspopup="menu"
      class={cx(
        "grid size-6 shrink-0 place-items-center rounded-md text-(--plane-text-tertiary) outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary) focus-ring",
        props.class,
      )}
      onClick={(event) => {
        event.stopPropagation();
        props.onOpen(event);
      }}
      onDblClick={(event) => event.stopPropagation()}
    >
      <PlaneIcon name="more" class="size-4" />
    </button>
  );
}

export type TileProps = {
  file: LibraryFile;
  index: number;
  selected: boolean;
  selecting: boolean;
  active?: boolean;
  /** Under the name, such as when it leaves the Trash. */
  note?: string;
  onActivate(event: MouseEvent): void;
  onOpen?(): void;
  onCheck(event: MouseEvent): void;
  onMenu(event: MouseEvent): void;
  onDragStart?(event: DragEvent): void;
};

/** Enter opens it, like a double-click; Space is a click. */
function tileKeys(event: KeyboardEvent, props: Pick<TileProps, "onOpen" | "onActivate">) {
  if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
  event.preventDefault();
  if (event.key === "Enter" && props.onOpen) props.onOpen();
  else props.onActivate(new MouseEvent("click", { shiftKey: event.shiftKey, metaKey: event.metaKey, ctrlKey: event.ctrlKey }));
}

export function FileTile(props: TileProps) {
  return (
    <div
      class="group relative flex min-w-0 flex-col"
      onContextMenu={(event) => props.onMenu(event)}
      onClick={(event) => props.onActivate(event)}
    >
      {/* Not a button: Firefox won't drag one. */}
      <div
        role="button"
        tabindex={0}
        aria-label={props.file.name}
        aria-pressed={props.selected || props.active}
        data-slot="card-button"
        data-marquee-index={props.index}
        draggable={!!props.onDragStart}
        class="relative grid aspect-[4/3] cursor-default place-items-center overflow-hidden rounded-lg bg-(--plane-layer-3) outline-none focus-ring"
        onDragStart={(event) => props.onDragStart?.(event)}
        onKeyDown={(event) => tileKeys(event, props)}
      >
        <FilePicture file={props.file} />
        <span
          class={cx(
            "pointer-events-none absolute inset-0 rounded-lg inset-ring transition-[box-shadow,background-color]",
            props.selected ? "bg-primary/15 inset-ring-2 inset-ring-primary" : props.active ? "inset-ring-2 inset-ring-primary" : "inset-ring-transparent group-hover:inset-ring-(--plane-border-strong)",
          )}
        />
      </div>
      <div class="flex h-8 min-w-0 items-center gap-2 pt-1 pl-0.5">
        <IconOrCheck icon={fileIcon(props.file)} name={props.file.name} checked={props.selected} selecting={props.selecting} onCheck={(event) => props.onCheck(event)} />
        <span class="min-w-0 truncate text-[13px] text-(--plane-text-primary)" title={props.file.name}>
          {props.file.name}
        </span>
        <Show when={props.file.starred}>
          <PlaneIcon name="star" class="-ml-0.5 size-3 fill-current text-(--plane-text-placeholder)" />
        </Show>
        <MoreButton
          label={t("{name} options", { name: props.file.name })}
          class={cx("ml-auto opacity-0 group-hover:opacity-100 focus-visible:opacity-100", TOUCH_SHOWN)}
          onOpen={(event) => props.onMenu(event)}
        />
      </div>
      <Show when={props.note}>
        <span class="-mt-1 truncate pl-6 text-xs text-(--plane-text-placeholder)">{props.note}</span>
      </Show>
    </div>
  );
}

/** Which files are picked, by click, box, keyboard and checkbox, in the order they're shown. */
export function createFileSelection(shown: Accessor<readonly { id: string }[]>) {
  const [selected, setSelected] = createSignal<ReadonlySet<string>>(new Set());
  let anchor: string | null = null;

  const toggle = (id: string) => {
    const next = new Set(selected());
    if (!next.delete(id)) next.add(id);
    anchor = id;
    setSelected(next);
  };
  const range = (id: string) => {
    const ids = shown().map((file) => file.id);
    const from = anchor ? ids.indexOf(anchor) : -1;
    const to = ids.indexOf(id);
    if (from < 0 || to < 0) return toggle(id);
    setSelected(new Set([...selected(), ...ids.slice(Math.min(from, to), Math.max(from, to) + 1)]));
  };
  const marquee = createProjectMarquee({
    selection: selected,
    grabs: () => true,
    onChange: (indexes, base) => {
      const list = shown();
      setSelected(new Set([...base, ...indexes.flatMap((index) => list[Number(index)]?.id ?? [])]));
    },
    onRevert: (previous) => setSelected(previous),
  });

  return {
    ids: selected,
    set: (ids: Iterable<string>) => setSelected(new Set(ids)),
    clear: () => selected().size && setSelected(new Set<string>()),
    marquee,
    check: (id: string, event: MouseEvent) => (event.shiftKey ? range(id) : toggle(id)),
    /** True when the click picked files rather than opening one. */
    click: (id: string, event: MouseEvent): boolean => {
      if (event.shiftKey && anchor) range(id);
      else if (event.metaKey || event.ctrlKey || event.shiftKey || selected().size) toggle(id);
      else {
        anchor = id;
        return false;
      }
      return true;
    },
  };
}

export function MarqueeBox(props: { rect: MarqueeRect | null }) {
  return (
    <Show when={props.rect}>
      {(box) => (
        <Portal>
          <div
            class="pointer-events-none fixed z-50 border border-primary bg-primary/20"
            style={{ left: `${box().x}px`, top: `${box().y}px`, width: `${box().width}px`, height: `${box().height}px` }}
          />
        </Portal>
      )}
    </Show>
  );
}

export function SelectionBar(props: { count: number; total: number; onAll(): void; onClear(): void; children: JSX.Element }) {
  return (
    <div class="pointer-events-none absolute inset-x-0 bottom-5 z-10 flex justify-center px-3">
      <div class="pointer-events-auto flex h-11 max-w-full items-center gap-1 rounded-xl border border-border-strong bg-popover pr-1.5 pl-3.5 shadow-(--depth-overlay) animate-in fade-in-0 slide-in-from-bottom-2">
        <span class="shrink-0 text-xs text-foreground tabular-nums">{t("{count} selected", { count: props.count })}</span>
        <Show when={props.count < props.total}>
          <button type="button" class="ml-1 shrink-0 rounded-md px-1 text-xs text-muted-foreground transition-colors hover:text-foreground focus-ring max-md:hidden" onClick={() => props.onAll()}>
            {t("Select all {count}", { count: props.total })}
          </button>
        </Show>
        <span class="mx-1.5 h-5 w-px shrink-0 bg-border" />
        {props.children}
        <Button variant="ghost" size="icon-square" aria-label={t("Clear the selection")} onClick={() => props.onClear()}>
          <PlaneIcon name="close" class="size-3.5 text-muted-foreground" />
        </Button>
      </div>
    </div>
  );
}

export const SELECTION_ACTION = "gap-1.5 px-2 [&_svg]:size-3.5 max-md:[&_span]:hidden";
