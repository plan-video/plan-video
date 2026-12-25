/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, onMount } from "solid-js";
import { toast } from "somoto";

import { TrashArt } from "@/components/dashboard/empty-art";
import { FileTile, MarqueeBox, MoreButton, SELECTION_ACTION, SelectionBar, TOUCH_SHOWN, IconOrCheck, MENU_ROW, createFileSelection } from "@/components/dashboard/library-parts";
import { DashboardPageHeader } from "@/components/dashboard/page-header";
import { PlaneButton } from "@/components/dashboard/plane-button";
import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { formatTrashRemaining } from "@/components/dashboard/utils";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuPortal, ContextMenuTrigger } from "@/components/ui/context-menu";
import { cx } from "@/lib/cva";
import { TRASH_RETENTION_DAYS } from "@/lib/db";
import { t } from "@/lib/i18n";
import { deleteForever, restoreFiles, trashedFiles, type TrashedFile } from "@/lib/library-files";
import { loadMediaLibrary } from "@/lib/media-library";

export function LibraryTrash() {
  onMount(() => void loadMediaLibrary());

  const all = createMemo(trashedFiles);
  const folders = () => all().filter((entry) => !entry.file);
  const files = () => all().filter((entry) => entry.file);
  // Folders come first on the page, so the box counts in that order.
  const shown = createMemo(() => [...folders(), ...files()]);
  const selection = createFileSelection(shown);
  const selected = () => shown().filter((entry) => selection.ids().has(entry.id));
  const [erasing, setErasing] = createSignal<{ entries: TrashedFile[]; everything: boolean } | null>(null);

  createEffect(
    on(shown, (list) => {
      const ids = new Set(list.map((entry) => entry.id));
      if ([...selection.ids()].some((id) => !ids.has(id))) selection.set([...selection.ids()].filter((id) => ids.has(id)));
    }),
  );

  const restore = (entries: readonly TrashedFile[]) => {
    if (!entries.length) return;
    const all = restoreFiles(new Set(entries.map((entry) => entry.id)));
    if (!all) toast.error(t("Couldn't bring everything back"), { description: t("What's missing is still in the Trash.") });
    else toast(entries.length === 1 ? t("Restored {name}", { name: entries[0]!.name }) : t("{count, plural, one {Restored # item} other {Restored # items}}", { count: entries.length }));
  };

  let menuTrigger: HTMLDivElement | undefined;
  const [menu, setMenu] = createSignal<TrashedFile[]>([]);
  const openMenu = (entry: TrashedFile, event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setMenu(selection.ids().has(entry.id) ? selected() : [entry]);
    const box = event.type === "click" ? (event.currentTarget as HTMLElement).getBoundingClientRect() : undefined;
    menuTrigger?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: box ? box.left : event.clientX, clientY: box ? box.bottom + 4 : event.clientY }));
  };

  onMount(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || erasing()) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || target.closest("input, textarea, [role=dialog], [role=alertdialog], [role=menu]"))) return;
      const command = event.metaKey || event.ctrlKey;
      if (event.key === "Escape" && selection.ids().size) selection.clear();
      else if (command && event.key.toLowerCase() === "a") selection.set(shown().map((entry) => entry.id));
      else if ((event.key === "Delete" || event.key === "Backspace") && !command && selection.ids().size) setErasing({ entries: selected(), everything: false });
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    onCleanup(() => window.removeEventListener("keydown", onKeyDown));
  });

  return (
    <div class="relative flex min-h-0 flex-1 flex-col">
      <MarqueeBox rect={selection.marquee.rect()} />
      <DashboardPageHeader>
        <Show when={shown().length}>
          <PlaneButton variant="secondary" size="lg" onClick={() => setErasing({ entries: shown(), everything: true })}>
            {t("Empty Trash")}
          </PlaneButton>
        </Show>
      </DashboardPageHeader>

      <div class="min-h-0 flex-1 overflow-y-auto" onPointerDown={selection.marquee.onPointerDown} onClick={() => selection.clear()}>
        <Show
          when={shown().length}
          fallback={
            <div class="flex h-full flex-col items-center justify-center gap-4 px-6 pb-16 text-center">
              <TrashArt />
              <div class="flex flex-col gap-1">
                <h2 class="text-sm font-medium text-(--plane-text-primary)">{t("Trash is empty")}</h2>
                <p class="text-[13px] text-balance text-(--plane-text-tertiary)">
                  {t("Files you delete wait here for {days, plural, one {# day} other {# days}}, so you can bring them back.", { days: TRASH_RETENTION_DAYS })}
                </p>
              </div>
            </div>
          }
        >
          <div class="flex flex-col gap-5 px-6 pt-3 pb-24 max-md:px-4">
            <p class="text-[13px] leading-5 text-(--plane-text-tertiary)">
              {t("Files are deleted for good after {days, plural, one {# day} other {# days}}. Until then they still take up storage.", { days: TRASH_RETENTION_DAYS })}
            </p>
            <Show when={folders().length}>
              <div class="grid grid-cols-[repeat(auto-fill,minmax(13.5rem,1fr))] gap-3 max-md:grid-cols-1 max-md:gap-2">
                <For each={folders()}>
                  {(entry, index) => {
                    const picked = () => selection.ids().has(entry.id);
                    return (
                      <div
                        role="button"
                        tabindex={0}
                        aria-label={entry.name}
                        aria-pressed={picked()}
                        data-slot="card-button"
                        data-marquee-index={index()}
                        class={cx(
                          "group relative flex h-14 min-w-0 cursor-default items-center gap-3 rounded-lg bg-(--plane-layer-3) pr-2.5 pl-3.5 outline-none focus-ring",
                          picked() ? "bg-primary/15 inset-ring-2 inset-ring-primary" : "hover:bg-(--plane-layer-3-hover)",
                        )}
                        onContextMenu={(event) => openMenu(entry, event)}
                        onClick={(event) => {
                          event.stopPropagation();
                          if (!selection.click(entry.id, event)) selection.set([entry.id]);
                        }}
                      >
                        <IconOrCheck icon="folder" name={entry.name} checked={picked()} selecting={selection.ids().size > 0} onCheck={(event) => selection.check(entry.id, event)} />
                        <span class="flex min-w-0 flex-1 flex-col">
                          <span class="truncate text-[13px] font-medium text-(--plane-text-primary)">{entry.name}</span>
                          <span class="truncate text-xs text-(--plane-text-placeholder)">{formatTrashRemaining(entry.at)}</span>
                        </span>
                        <MoreButton label={t("{name} options", { name: entry.name })} class={cx("opacity-0 group-hover:opacity-100 focus-visible:opacity-100", TOUCH_SHOWN)} onOpen={(event) => openMenu(entry, event)} />
                      </div>
                    );
                  }}
                </For>
              </div>
            </Show>
            <Show when={files().length}>
              <div class="grid grid-cols-[repeat(auto-fill,minmax(11.25rem,1fr))] gap-3 max-md:grid-cols-2">
                <For each={files()}>
                  {(entry, index) => (
                    <FileTile
                      file={entry.file!}
                      index={folders().length + index()}
                      note={formatTrashRemaining(entry.at)}
                      selected={selection.ids().has(entry.id)}
                      selecting={selection.ids().size > 0}
                      onActivate={(event) => {
                        event.stopPropagation();
                        if (!selection.click(entry.id, event)) selection.set([entry.id]);
                      }}
                      onCheck={(event) => selection.check(entry.id, event)}
                      onMenu={(event) => openMenu(entry, event)}
                    />
                  )}
                </For>
              </div>
            </Show>
          </div>
        </Show>
      </div>

      <Show when={selected().length}>
        <SelectionBar count={selected().length} total={shown().length} onAll={() => selection.set(shown().map((entry) => entry.id))} onClear={selection.clear}>
          <Button variant="ghost" class={SELECTION_ACTION} onClick={() => restore(selected())}>
            <PlaneIcon name="restore" />
            <span>{t("Restore")}</span>
          </Button>
          <Button variant="ghost" class={cx(SELECTION_ACTION, "text-destructive hover:text-destructive")} onClick={() => setErasing({ entries: selected(), everything: false })}>
            <PlaneIcon name="trash" />
            <span>{t("Delete forever")}</span>
          </Button>
        </SelectionBar>
      </Show>

      <ContextMenu modal={false}>
        <ContextMenuTrigger ref={menuTrigger} class="hidden" />
        <ContextMenuPortal>
          <ContextMenuContent class="w-44" onCloseAutoFocus={(event: Event) => event.preventDefault()}>
            <ContextMenuItem class={MENU_ROW} onSelect={() => restore(menu())}>
              <PlaneIcon name="restore" class="size-3.5" />
              <span class="flex-1">{t("Restore")}</span>
            </ContextMenuItem>
            <ContextMenuItem class="gap-2" variant="destructive" onSelect={() => setErasing({ entries: menu(), everything: false })}>
              <PlaneIcon name="trash" class="size-3.5" />
              <span class="flex-1">{t("Delete forever")}</span>
            </ContextMenuItem>
          </ContextMenuContent>
        </ContextMenuPortal>
      </ContextMenu>

      <EraseDialog asked={erasing()} onClose={() => setErasing(null)} />
    </div>
  );
}

function EraseDialog(props: { asked: { entries: TrashedFile[]; everything: boolean } | null; onClose(): void }) {
  const [busy, setBusy] = createSignal(false);
  // Kept, so the closing dialog still names what it asked about.
  const last = createMemo<typeof props.asked>((before) => props.asked ?? before, null);

  const confirm = async () => {
    const asked = props.asked;
    if (!asked || busy()) return;
    setBusy(true);
    try {
      await deleteForever(new Set(asked.entries.map((entry) => entry.id)));
    } catch (error) {
      toast.error(t("Couldn't delete everything"), { description: (error as Error).message });
    } finally {
      setBusy(false);
      props.onClose();
    }
  };

  return (
    <AlertDialog open={!!props.asked} onOpenChange={(open) => !open && !busy() && props.onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{last()?.everything ? t("Empty the Trash?") : t("Delete forever?")}</AlertDialogTitle>
          <AlertDialogDescription>
            {last()?.entries.length === 1
              ? t("{name} will be deleted for good. This can't be undone.", { name: last()!.entries[0]!.name })
              : t("{count, plural, one {# item} other {# items}} will be deleted for good. This can't be undone.", { count: last()?.entries.length ?? 0 })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <Button variant="secondary" disabled={busy()} onClick={() => props.onClose()}>
            {t("Cancel")}
          </Button>
          <Button variant="destructive" disabled={busy()} onClick={() => void confirm()}>
            {last()?.everything ? t("Empty Trash") : t("Delete forever")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
