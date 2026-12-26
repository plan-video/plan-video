/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import EllipsisIcon from "lucide-solid/icons/ellipsis";
import PlusIcon from "lucide-solid/icons/plus";
import { For, Show, createEffect, createSignal, on, onCleanup } from "solid-js";
import { toast } from "somoto";
import { useWorld } from "@plan.video/koota-solid";

import { nextCaptionLook, setNextCaptionLook, setPickedCaptionStyle } from "@/components/sidebar-left/scene-captions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useAuth } from "@/context/auth";
import { HOOK_CAMERAS } from "@/engine/hook-camera";
import { useLibrary } from "@/engine/library";
import { applyProjectLook, readProjectLook } from "@/engine/project-look";
import {
  MOST_CLIP_TEMPLATES,
  MOST_TEMPLATE_LETTERS,
  canSaveClipTemplates,
  deleteClipTemplate,
  loadClipTemplates,
  myProjectTemplates,
  projectTemplateNamed,
  renameClipTemplate,
  restoreClipTemplateRows,
  saveProjectTemplate,
  type ProjectTemplate,
} from "@/lib/clip-templates";
import { t } from "@/lib/i18n";
import { getStreamLayout } from "@/lib/stream-layouts";

import { detailsTab, showDetails } from "./editor-view";

import type { World } from "koota";
import type { ProjectLook } from "@/lib/project-look";

/** Templates are announced but not open yet: the Library says so, and nothing else offers them. */
export const templatesOn: boolean = false;

/** The name dialog: for a look about to be saved, or a template being renamed. */
const [naming, setNaming] = createSignal<{ look: ProjectLook } | { rename: ProjectTemplate } | null>(null);

/** Asks for a name for the open video's look, once there is one. */
export function saveAsTemplate(world: World): void {
  const look = readProjectLook(world);
  if (!look) return void toast(t("There's no look to save yet"), { description: t("Pick a layout, captions or a hook first.") });
  if (!canSaveClipTemplates()) return void toast(t("Open a project first."));
  setNaming({ look });
}

export function useApplyTemplate() {
  const world = useWorld();
  const library = useLibrary();
  const [applying, setApplying] = createSignal<string | null>(null);

  const apply = async (template: ProjectTemplate) => {
    const lib = library();
    if (!lib) return void toast(t("Open a project first."));
    if (applying()) return;
    setApplying(template.id);
    const tab = detailsTab();
    try {
      const done = await applyProjectLook(world, template.project, async () => (await import("@/projects/post")).importHookSounds(lib));
      if (!done) return void toast(t("Open a project first."));
      // Layers it touched were selected on the way, which opens Properties.
      requestAnimationFrame(() => showDetails(tab));
      if (done.captions) {
        setPickedCaptionStyle(null);
        setNextCaptionLook({ world, look: done.captions });
      } else if (nextCaptionLook(world)) setNextCaptionLook(null);
      if (done.noFacecam) toast(t("No facecam found"), { description: t("The layout stayed as it was. Pick one in Layouts to place the facecam yourself.") });
      else toast.success(t("Template applied"), done.captions ? { description: t("Your captions will look like it too, once the video has some.") } : undefined);
    } catch (error) {
      toast.error(t("The template couldn't be applied"), { description: (error as Error).message });
    } finally {
      setApplying(null);
    }
  };
  return { apply, applying };
}

/** What a template puts on a video, in the order it's seen. */
function partsOf({ layout, captions, hook, camera, sticker }: ProjectLook): string {
  const move = HOOK_CAMERAS.find((option) => option.id === camera);
  return [layout && t(getStreamLayout(layout.id).label), captions && t("Captions"), hook && t("Hook"), move && t(move.label), sticker && t("Sticker")].filter(Boolean).join(" · ");
}

export function TemplatesSoon() {
  return (
    <div class="flex flex-col gap-1 px-4 py-5 text-center text-balance">
      <p class="font-medium text-foreground">{t("Templates are coming soon")}</p>
      <p class="text-muted-foreground">{t("Ready-made looks in the styles of popular content creators, with the layout, captions and hook done for you. Put one on your video in one click, or save your own.")}</p>
    </div>
  );
}

/** The looks the person saved, one line each: press one to put it on this video. */
export function ProjectTemplates() {
  const world = useWorld();
  const auth = useAuth();
  const { apply, applying } = useApplyTemplate();
  createEffect(() => loadClipTemplates(auth.user()?.id));

  const remove = (template: ProjectTemplate) => {
    const gone = deleteClipTemplate(template.id);
    toast(t("Template deleted"), { action: { label: t("Undo"), onClick: () => restoreClipTemplateRows(gone) } });
  };

  return (
    <div class="flex flex-col gap-2">
      <Button variant="secondary" class="h-8.5 w-full gap-1.5" onClick={() => saveAsTemplate(world)}>
        <PlusIcon class="size-3.5" stroke-width={2} />
        <span class="min-w-0 truncate">{t("Save this video's look")}</span>
      </Button>
      <Show
        when={myProjectTemplates().length}
        fallback={<p class="px-4 py-5 text-center text-balance text-muted-foreground">{t("Save this video's layout, captions, hook and name sticker, then put them on your next one in one click.")}</p>}
      >
        <div class="flex flex-col gap-0.5">
          <For each={myProjectTemplates()}>
            {(template) => (
              <div class="flex min-w-0 items-center rounded-md transition-colors hover:bg-accent" classList={{ "opacity-50": applying() === template.id }}>
                <button type="button" title={t("Put {name} on this video", { name: template.name })} disabled={!!applying()} class="flex h-11 min-w-0 flex-1 flex-col justify-center gap-0.5 rounded-md pl-2 text-left outline-none focus-ring" onClick={() => void apply(template)}>
                  <span class="w-full truncate text-foreground">{template.name}</span>
                  <span class="w-full truncate text-xxs text-muted-foreground">{partsOf(template.project)}</span>
                </button>
                <DropdownMenu placement="bottom-end">
                  <DropdownMenuTrigger
                    as="button"
                    type="button"
                    aria-label={t("Options for {name}", { name: template.name })}
                    class="mr-1 grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-secondary-pressing hover:text-foreground focus-ring"
                  >
                    <EllipsisIcon class="size-3.5" stroke-width={2} />
                  </DropdownMenuTrigger>
                  <DropdownMenuPortal>
                    <DropdownMenuContent class="w-[160px]">
                      <DropdownMenuItem onSelect={() => setNaming({ rename: template })}>{t("Rename")}</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => remove(template)}>{t("Delete")}</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenuPortal>
                </DropdownMenu>
              </div>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}

export function TemplateNameDialog() {
  const auth = useAuth();
  createEffect(() => loadClipTemplates(auth.user()?.id));
  const [name, setName] = createSignal("");
  let dialogRef: HTMLDivElement | undefined;
  let inputRef: HTMLInputElement | undefined;

  createEffect(on(naming, (open) => {
    if (!open) return;
    setName("rename" in open ? open.rename.name : "");

    // The menu that opened this hands focus back to its own button as it closes, after the dialog has opened.
    const keepFocus = (event: FocusEvent) => {
      if (!dialogRef?.contains(event.target as Node)) inputRef?.focus();
    };
    document.addEventListener("focusin", keepFocus);
    onCleanup(() => document.removeEventListener("focusin", keepFocus));
    requestAnimationFrame(() => inputRef?.focus());
  }));

  const renaming = () => {
    const open = naming();
    return open && "rename" in open ? open.rename : null;
  };
  const taken = () => {
    const same = projectTemplateNamed(name());
    return same && same.id !== renaming()?.id;
  };
  const close = () => setNaming(null);

  const save = () => {
    const open = naming();
    if (!open || !name().trim() || (renaming() && taken())) return;
    if ("rename" in open) renameClipTemplate(open.rename.id, name());
    else if (saveProjectTemplate(name(), open.look)) toast.success(t("Template saved"), { description: t("It's in the Library, under Templates.") });
    else toast(t("You have {count} templates, the most there can be", { count: MOST_CLIP_TEMPLATES }), { description: t("Delete one first.") });
    close();
  };

  return (
    <Dialog open={!!naming()} onOpenChange={(open) => !open && close()}>
      <DialogContent ref={dialogRef} class="w-[360px] max-w-[calc(100%-2rem)] gap-5 p-5">
        <DialogHeader>
          <DialogTitle class="text-[13px] font-medium">{renaming() ? t("Rename template") : t("Save as template")}</DialogTitle>
        </DialogHeader>
        <form
          class="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <label class="flex flex-col gap-1.5">
            <span class="text-xs text-muted-foreground">{t("Name")}</span>
            <input
              ref={inputRef}
              type="text"
              value={name()}
              placeholder={t("My clips")}
              maxLength={MOST_TEMPLATE_LETTERS}
              onFocus={(event) => event.currentTarget.select()}
              onInput={(event) => setName(event.currentTarget.value)}
              onKeyDown={(event) => event.stopPropagation()}
              class="h-8 rounded-md bg-input px-2.5 text-xs text-foreground outline-none placeholder:text-muted-foreground focus-ring"
            />
            <Show when={renaming() && taken()}>
              <span class="text-xs text-muted-foreground">{t("Another template has this name.")}</span>
            </Show>
          </label>
          <DialogFooter class="gap-2">
            <Button type="button" variant="secondary" onClick={close}>
              {t("Cancel")}
            </Button>
            <Button type="submit" disabled={!name().trim() || !!(renaming() && taken())}>
              {!renaming() && taken() ? t("Replace") : t("Save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
