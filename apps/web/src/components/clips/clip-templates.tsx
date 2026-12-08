/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import Palette from "lucide-solid/icons/palette";
import { For, Show, createEffect, createMemo, createSignal, onMount } from "solid-js";
import { unwrap } from "solid-js/store";
import { toast } from "somoto";

import { getTextLook } from "@plan.video/runtime";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { FieldGroup, fieldControl } from "@/components/publish/controls";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from "@/components/ui/popover";
import { useAuth } from "@/context/auth";
import { track } from "@/lib/analytics";
import { CLIP_CAPTION_STYLES, HOOK_LOOKS, captionStyle, clipFromMoment, type ClipEdit } from "@/lib/clip-studio";
import {
  MOST_CLIP_TEMPLATES,
  MOST_TEMPLATE_LETTERS,
  applyLook,
  canSaveClipTemplates,
  deleteClipTemplate,
  hasLook,
  loadClipTemplates,
  lookOf,
  myClipTemplates,
  newClipsTemplate,
  renameClipTemplate,
  restoreClipTemplateRows,
  saveClipTemplate,
  startNewClipsWith,
  updateClipTemplate,
  type ClipLook,
} from "@/lib/clip-templates";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import { HOOK_SECONDS, HOOK_SIZE, type HookMotion } from "@/lib/post-builder";

import { useFont } from "./clip-canvas";
import { LayoutThumb, tileStyle } from "./clip-inspector";

import type { TextLookName } from "@plan.video/jsx";

type Template = ClipLook & { id: string; name: string };

function builtIn(id: string, name: string, captions: string, hook: TextLookName | null, motion: HookMotion, layout: string | null = null): Template {
  const style = captionStyle(captions);
  return {
    id: `plan:${id}`,
    name,
    layout,
    crops: {},
    captions: { on: true, style: style.id, size: style.size, color: null, words: style.words, y: null },
    hook: { on: hook !== null, seconds: HOOK_SECONDS, size: HOOK_SIZE, y: null, look: hook ?? "hook", color: null, motion },
    killfeed: { names: "players", animation: "slide", vibrate: false, shine: false },
  };
}

/** Exactly how a found clip starts when no template is picked, whatever that is today. */
const STANDARD: Template = {
  id: "plan:standard",
  name: msg("Standard"),
  ...lookOf(clipFromMoment({ start: 0, end: 30, score: 0, title: "", caption: "", reason: "", words: [] }, { id: "", title: "", seconds: 60, channel: "", login: "", game: "" })),
};

/** plan.video's own; Standard is how clips start when no other is picked. */
export const BUILT_IN_TEMPLATES: Template[] = [
  STANDARD,
  builtIn("gaming", msg("Gaming"), "gaming", "hook", "pop"),
  builtIn("podcast", msg("Podcast"), "green", "white-box", "words"),
  builtIn("chatting", msg("Just chatting"), "white-box", "black-box", "words"),
  builtIn("purple", msg("Purple"), "purple", "heavy", "pop"),
  builtIn("pink", msg("Pink"), "pink", "black-box", "pop"),
  builtIn("yellow", msg("Yellow"), "yellow", "yellow-box", "slide"),
  builtIn("comic", msg("Comic"), "comic", "comic", "pop"),
  builtIn("clean", msg("Clean"), "bold", "commentary", "fade"),
  builtIn("subtitles", msg("Subtitles"), "black-box", "white-box", "fade"),
  builtIn("cinema", msg("Cinema"), "cinema", "cinema", "fade"),
  builtIn("circle", msg("Circle cam"), "box", "cinema", "pop", "circle-facecam"),
  builtIn("corner", msg("Corner cam"), "highlight", "punch", "slide", "small-facecam"),
  builtIn("subtle", msg("Subtle"), "subtle", null, "fade"),
];

/** The template new clips start with: the one picked, or none, which leaves plan.video's own start. */
export function templateForNewClips(): Template | undefined {
  const id = newClipsTemplate();
  if (!id) return undefined;
  return myClipTemplates().find((template) => template.id === id) ?? BUILT_IN_TEMPLATES.find((template) => template.id === id);
}

/** Whether new clips start with this one; with none picked, that's Standard. */
const startsNewClips = (id: string) => (newClipsTemplate() ?? STANDARD.id) === id;

type TemplatesProps = {
  clip: ClipEdit;
  update(change: (clip: ClipEdit) => void): void;
  everyClip(look: ClipLook): void;
};

/** Over the preview: names the template the clip looks like, and opens them all to pick another. */
export function TemplatePicker(props: TemplatesProps & { class?: string }) {
  const current = createMemo(() => {
    const mine = myClipTemplates().find((template) => hasLook(props.clip, template));
    if (mine) return mine.name;
    const ours = BUILT_IN_TEMPLATES.find((template) => hasLook(props.clip, template));
    return ours ? t(ours.name) : null;
  });
  return (
    <Popover placement="bottom-start">
      <PopoverTrigger
        class={cx(
          "flex h-7 max-w-40 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-ring data-[expanded]:bg-accent data-[expanded]:text-foreground",
          props.class,
        )}
        title={t("Templates")}
      >
        <Palette class="size-3.5 shrink-0" aria-hidden="true" />
        <span class="truncate max-sm:sr-only">{current() ?? t("Templates")}</span>
        <Icon name="chevron-down" class="size-3.5 shrink-0 max-sm:hidden" />
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent class="z-[10000] flex max-h-[min(600px,75vh)] w-80 flex-col gap-5 overflow-y-auto rounded-xl p-3">
          <TemplatesTab clip={props.clip} update={props.update} everyClip={props.everyClip} />
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}

export function TemplatesTab(props: TemplatesProps) {
  const auth = useAuth();
  createEffect(() => loadClipTemplates(auth.user()?.id));
  onMount(() => {
    for (const name of [...HOOK_LOOKS.map((entry) => entry.look), ...CLIP_CAPTION_STYLES.flatMap((style) => (style.look ? [style.look] : []))]) {
      const look = getTextLook(name);
      if (look) useFont(look, () => {});
    }
  });

  const [naming, setNaming] = createSignal(false);
  const [renaming, setRenaming] = createSignal<string | null>(null);

  const use = (template: Template) => {
    props.update((clip) => void applyLook(clip, template, true));
    track("clips_template_used", { builtIn: template.id.startsWith("plan:") });
  };

  const save = (name: string) => {
    const template = saveClipTemplate(name, unwrap(props.clip));
    if (!template) return;
    setNaming(false);
    track("clips_template_saved");
    toast(t("Template saved"), {
      description: t("Use it on any clip, or start every new clip with it."),
      action: { label: t("Use for new clips"), onClick: () => startNewClipsWith(template.id) },
    });
  };

  const remove = (template: Template) => {
    const gone = deleteClipTemplate(template.id);
    toast(t("Template deleted"), { action: { label: t("Undo"), onClick: () => restoreClipTemplateRows(gone) } });
  };

  const room = () => canSaveClipTemplates() && myClipTemplates().length < MOST_CLIP_TEMPLATES;

  return (
    <>
      <FieldGroup label={t("Your templates")}>
        <Show when={naming()}>
          <NameField
            initial={t("Template {number}", { number: myClipTemplates().length + 1 })}
            submit={t("Save")}
            onSubmit={save}
            onCancel={() => setNaming(false)}
          />
        </Show>
        <div class="grid grid-cols-2 gap-1.5">
          <Show when={room() && !naming()}>
            <button
              type="button"
              class="flex flex-col gap-1.5 rounded-lg p-1 text-left text-xs text-muted-foreground outline-none press hover:bg-(--plane-layer-1) hover:text-foreground focus-ring"
              onClick={() => setNaming(true)}
            >
              <span class="grid h-20 w-full place-items-center rounded-md border border-dashed border-(--plane-border-strong)">
                <Icon name="plus-add" class="size-5" />
              </span>
              <span class="truncate px-0.5">{t("Save this clip")}</span>
            </button>
          </Show>
          <For each={myClipTemplates()}>
            {(template) => (
              <TemplateCard
                template={template}
                active={hasLook(props.clip, template)}
                renaming={renaming() === template.id}
                onUse={() => use(template)}
                onEveryClip={() => props.everyClip(template)}
                onRenamed={(name) => {
                  if (name !== null) renameClipTemplate(template.id, name);
                  setRenaming(null);
                }}
                mine={{
                  update: () => {
                    updateClipTemplate(template.id, unwrap(props.clip));
                    toast(t("Template updated"));
                  },
                  rename: () => setRenaming(template.id),
                  remove: () => remove(template),
                }}
              />
            )}
          </For>
        </div>
      </FieldGroup>

      <FieldGroup label={t("plan.video templates")}>
        <div class="grid grid-cols-2 gap-1.5">
          <For each={BUILT_IN_TEMPLATES}>
            {(template) => (
              <TemplateCard
                template={{ ...template, name: t(template.name) }}
                active={hasLook(props.clip, template)}
                onUse={() => use(template)}
                onEveryClip={() => props.everyClip(template)}
              />
            )}
          </For>
        </div>
      </FieldGroup>
    </>
  );
}

function NameField(props: { initial: string; submit: string; onSubmit(name: string): void; onCancel(): void }) {
  let input!: HTMLInputElement;
  onMount(() => {
    input.focus();
    input.select();
  });
  const submit = () => (input.value.trim() ? props.onSubmit(input.value) : props.onCancel());
  return (
    <form
      class="flex items-center gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <input
        ref={input}
        value={props.initial}
        maxLength={MOST_TEMPLATE_LETTERS}
        aria-label={t("Template name")}
        class={cx(fieldControl, "min-w-0 flex-1")}
        onKeyDown={(event) => event.key === "Escape" && props.onCancel()}
      />
      <Button type="submit" class="h-7 px-2.5 text-xs">
        {props.submit}
      </Button>
      <Button type="button" variant="ghost" class="h-7 px-2 text-xs" onClick={props.onCancel}>
        {t("Cancel")}
      </Button>
    </form>
  );
}

type CardProps = {
  template: Template;
  active: boolean;
  renaming?: boolean;
  onUse(): void;
  onEveryClip(): void;
  onRenamed?(name: string | null): void;
  mine?: { update(): void; rename(): void; remove(): void };
};

function TemplateCard(props: CardProps) {
  const forNew = () => startsNewClips(props.template.id);
  return (
    <div class="group relative min-w-0">
      <button
        type="button"
        aria-pressed={props.active}
        title={props.template.name}
        class="flex w-full min-w-0 flex-col gap-1.5 rounded-lg p-1 text-left text-xs outline-none press focus-ring"
        classList={{ "ring-2 ring-primary": props.active, "hover:bg-(--plane-layer-1)": !props.active }}
        onClick={props.onUse}
      >
        <TemplatePreview look={props.template} />
        <Show when={!props.renaming}>
          <span class="flex min-w-0 items-center gap-1.5 px-0.5">
            <span class={cx("truncate", props.active ? "text-foreground" : "text-muted-foreground")}>{props.template.name}</span>
            <Show when={forNew()}>
              <span class="shrink-0 rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] leading-none font-medium text-primary">{t("New clips")}</span>
            </Show>
          </span>
        </Show>
      </button>
      <Show when={props.renaming}>
        <input
          ref={(element) => queueMicrotask(() => (element.focus(), element.select()))}
          value={props.template.name}
          maxLength={MOST_TEMPLATE_LETTERS}
          aria-label={t("Template name")}
          class={cx(fieldControl, "absolute inset-x-0 bottom-0 h-6 px-1 text-xs")}
          onKeyDown={(event) => {
            if (event.key === "Enter") props.onRenamed?.(event.currentTarget.value);
            if (event.key === "Escape") props.onRenamed?.(null);
          }}
          onBlur={(event) => props.onRenamed?.(event.currentTarget.value)}
        />
      </Show>
      <DropdownMenu placement="bottom-end">
        <DropdownMenuTrigger
          as="button"
          type="button"
          aria-label={t("More")}
          class="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-md bg-black/60 text-white opacity-0 outline-none group-focus-within:opacity-100 group-hover:opacity-100 focus-ring data-[expanded]:opacity-100 [@media(hover:none)]:opacity-100"
        >
          <Icon name="more-three-dots-small-horizontal" class="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent class="min-w-52">
            <DropdownMenuItem tone="neutral" onSelect={props.onEveryClip}>
              {t("Use on every clip")}
            </DropdownMenuItem>
            <DropdownMenuItem tone="neutral" onSelect={() => startNewClipsWith(forNew() ? undefined : props.template.id)} disabled={forNew() && props.template.id === STANDARD.id}>
              {forNew() ? t("Stop using for new clips") : t("Use for new clips")}
            </DropdownMenuItem>
            <Show when={props.mine}>
              {(mine) => (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem tone="neutral" onSelect={mine().update}>
                    {t("Update from this clip")}
                  </DropdownMenuItem>
                  <DropdownMenuItem tone="neutral" onSelect={mine().rename}>
                    {t("Rename")}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onSelect={mine().remove}>
                    {t("Delete")}
                  </DropdownMenuItem>
                </>
              )}
            </Show>
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </DropdownMenu>
    </div>
  );
}

/** The template's hook over its captions, in their own fonts, and its layout when it sets one. */
function TemplatePreview(props: { look: ClipLook }) {
  const hookLook = () => getTextLook(props.look.hook.look ?? "hook") ?? null;
  const style = () => captionStyle(props.look.captions.style);
  const captionLook = () => (style().look && getTextLook(style().look!)) || null;
  const accent = () => props.look.captions.color ?? style().colors?.[0] ?? "#FFE14D";
  return (
    <span class="relative flex h-20 w-full flex-col items-center justify-center gap-2 overflow-hidden rounded-md bg-[linear-gradient(160deg,#3b4252,#1c1d1f)] px-2">
      <Show when={props.look.hook.on && hookLook()}>
        {(look) => (
          <span class="max-w-full truncate leading-none whitespace-nowrap" style={{ ...tileStyle(look(), 13), ...(props.look.hook.color ? { color: props.look.hook.color } : {}) }}>
            {t("Wait for it")}
          </span>
        )}
      </Show>
      <Show when={props.look.captions.on}>
        <span
          class="flex items-center gap-1 leading-none whitespace-nowrap"
          style={{ ...tileStyle(captionLook(), 13), ...(props.look.captions.color && style().preset !== "spotlight" ? { color: props.look.captions.color } : {}) }}
        >
          <span>{t("Best")}</span>
          <span class="rounded px-0.5" style={{ ...(style().preset === "spotlight" ? { color: accent() } : {}), ...(style().preset === "box" ? { "background-color": accent() } : {}) }}>
            {t("clip")}
          </span>
        </span>
      </Show>
      <Show when={props.look.layout}>
        {(layout) => <LayoutThumb id={layout()} class="absolute right-1.5 bottom-1.5 w-4 rounded-[2px]" />}
      </Show>
    </span>
  );
}
