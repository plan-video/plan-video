/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Text put anywhere on a clip: each comes up at the playhead, is dragged into place on the preview,
// stays as long as its block on the timeline, and can be read aloud.

import Mic from "lucide-solid/icons/mic";
import Type from "lucide-solid/icons/letter-t";
import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  onMount,
} from "solid-js";

import { WebFonts, getTextLook, type TextLook } from "@plan.video/runtime";
import type { TextLookName } from "@plan.video/jsx";

import { Icon } from "@/components/dashboard/dashboard-icon";
import {
  Field,
  FieldGroup,
  Segmented,
} from "@/components/publish/controls";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectPortal, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SliderRow } from "@/components/ui/slider-row";
import {
  HOOK_LOOKS,
  clock,
  newImageId,
  type ClipEdit,
} from "@/lib/clip-studio";
import {
  MOST_TEXT_CHARACTERS,
  TEXT_ALIGNS,
  TEXT_GLOW_SIZE,
  TEXT_LENGTH,
  TEXT_MOTIONS,
  TEXT_SIZE,
  TEXT_WIDTH,
  addText,
  textAlignOf,
  textWindow,
  type ClipText,
} from "@/lib/clip-texts";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { restyledLook, type TextFont } from "@/lib/post-builder";

import { fontReady, useFont } from "./clip-canvas";
import { TextPictureField } from "./clip-images";
import { ColorField, HookTile, showInspectorTab } from "./clip-inspector";
import { SpokenBox, TextVoiceButton, TextVoiceField, spokenTextarea } from "./clip-voiceover";
import { AutoValue, Section } from "./inspector-parts";

type TextTabProps = {
  clip: ClipEdit;
  update(change: (clip: ClipEdit) => void): void;
  /** The playhead, in broadcast seconds. */
  at?: number;
  onSeek?(at: number): void;
};

const [editing, setEditing] = createSignal<string | null>(null);
/** The text being changed, outlined in the preview with its settings open. */
export const editingText = editing;
export const setEditingText = setEditing;

/** The text just added, so its box takes the typing straight away, whether its panel opens now or was open. */
const [focusId, setFocusId] = createSignal<string | null>(null);

/** Adds a text at broadcast second `at`, sized like the last one added and in its look unless given one, and opens it to type into. */
export function addTextAt(
  clip: ClipEdit,
  update: TextTabProps["update"],
  at: number,
  look?: TextLookName,
) {
  const start =
    Math.round(Math.min(clip.end - 0.05, Math.max(clip.start, at)) * 100) / 100;
  let id = "";
  update((open) => {
    const last = open.texts?.at(-1);
    id = addText(open, start, newImageId(), look ? { ...last, look, color: undefined, font: undefined, glow: undefined } : last).id;
  });
  showInspectorTab("text");
  setEditing(id);
  setFocusId(id);
}

function loadTextFonts() {
  for (const entry of HOOK_LOOKS) {
    const look = getTextLook(entry.look);
    if (look) useFont(look, () => {});
  }
}

/** The Text tab: add one at the playhead, or start from a style, or open one to change it. */
export function TextsSection(props: TextTabProps) {
  const texts = createMemo(() =>
    [...(props.clip.texts ?? [])].sort((a, b) => a.at - b.at),
  );
  const shown = (text: ClipText) => textWindow(props.clip, text);
  onMount(loadTextFonts);
  return (
    <>
      <FieldGroup label={t("Text")} class="gap-2">
        <div class="rounded-lg bg-(--plane-layer-1) p-1">
          <button
            type="button"
            class="flex h-10 w-full items-center justify-center gap-2 rounded-md text-[13px] text-muted-foreground outline-none transition-colors hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring"
            onClick={() => addTextAt(props.clip, props.update, props.at ?? props.clip.start)}
          >
            <Type class="size-4" aria-hidden="true" />
            {t("Add text")}
          </button>
        </div>
        <Show when={texts().length}>
          <ul class="flex flex-col gap-1">
            <For each={texts()}>
              {(text) => (
                <li class="flex h-9 items-center gap-1 rounded-md bg-accent pr-1">
                  <button
                    type="button"
                    class="flex h-full min-w-0 flex-1 items-center gap-2 rounded-md pl-2 text-left text-xs outline-none focus-ring"
                    title={t("Edit text")}
                    onClick={() => {
                      props.onSeek?.(text.at);
                      setEditing(text.id);
                    }}
                  >
                    <span
                      class="shrink-0 tabular-nums"
                      classList={{
                        "text-foreground": !!shown(text),
                        "text-muted-foreground": !shown(text),
                      }}
                      title={
                        shown(text)
                          ? undefined
                          : t(
                              "Not in the clip: it's in a cut or outside the trim.",
                            )
                      }
                    >
                      {clock(
                        shown(text)?.start ??
                          Math.max(0, text.at - props.clip.start),
                        true,
                      )}
                    </span>
                    <span
                      class="min-w-0 truncate"
                      classList={{
                        "text-foreground": !!text.text.trim(),
                        "text-muted-foreground italic": !text.text.trim(),
                      }}
                    >
                      {text.text.trim() || t("Empty text")}
                    </span>
                    <Show when={text.voice}>
                      <Mic
                        class="size-3.5 shrink-0 text-muted-foreground"
                        aria-label={t("Read aloud")}
                      />
                    </Show>
                  </button>
                  <button
                    type="button"
                    class="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring"
                    aria-label={t("Remove text")}
                    title={t("Remove text")}
                    onClick={() => removeText(props.update, text.id)}
                  >
                    <Icon name="trash" class="size-3.5" />
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </FieldGroup>
      <FieldGroup label={t("Text styles")}>
        <div class="grid grid-cols-2 gap-x-2 gap-y-3 pt-1">
          <For each={HOOK_LOOKS}>
            {(entry) => (
              <HookTile
                look={getTextLook(entry.look)!}
                label={entry.label}
                onPick={() => addTextAt(props.clip, props.update, props.at ?? props.clip.start, entry.look)}
              />
            )}
          </For>
        </div>
      </FieldGroup>
    </>
  );
}

function removeText(update: TextTabProps["update"], id: string) {
  if (editing() === id) setEditing(null);
  update((clip) => {
    clip.texts = clip.texts?.filter((text) => text.id !== id);
    if (!clip.texts?.length) delete clip.texts;
  });
}

/** Everything about one text: its words and voice, its look, how it moves, and where and how long it shows. */
export function TextEditor(props: TextTabProps & { text: ClipText }) {
  const set = (change: (text: ClipText) => void) =>
    props.update((clip) => {
      const text = clip.texts?.find((entry) => entry.id === props.text.id);
      if (text) change(text);
    });
  const shown = () => textWindow(props.clip, props.text);
  let area: HTMLTextAreaElement | undefined;
  createEffect(() => {
    if (focusId() !== props.text.id) return;
    setFocusId(null);
    queueMicrotask(() => area?.focus());
  });
  onMount(loadTextFonts);
  return (
    <>
      <div
        class="-mt-1 flex items-center gap-2"
        ref={(element) =>
          queueMicrotask(() =>
            element.closest(".overflow-y-auto")?.scrollTo({ top: 0 }),
          )
        }
      >
        <Button
          variant="ghost"
          size="icon-square"
          aria-label={t("Back to texts")}
          title={t("Back to texts")}
          onClick={() => setEditing(null)}
        >
          <Icon name="chevron-left" class="size-4" />
        </Button>
        <div class="min-w-0 flex-1">
          <h3 class="text-xs font-medium text-foreground">{t("Text")}</h3>
          <p class="truncate text-xs tabular-nums text-muted-foreground">
            {shown()
              ? `${clock(shown()!.start, true)}–${clock(shown()!.end, true)}`
              : t("Not in the clip: it's in a cut or outside the trim.")}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon-square"
          aria-label={t("Remove text")}
          title={t("Remove text")}
          onClick={() => removeText(props.update, props.text.id)}
        >
          <Icon name="trash" class="size-4" />
        </Button>
      </div>
      <Field
        label={t("Text")}
        trailing={
          <span class="tabular-nums">
            {props.text.text.length}/{MOST_TEXT_CHARACTERS}
          </span>
        }
      >
        <SpokenBox
          button={
            <TextVoiceButton
              clip={props.clip}
              text={props.text}
              update={props.update}
            />
          }
        >
          <textarea
            class={cx(spokenTextarea, "min-h-14")}
            maxLength={MOST_TEXT_CHARACTERS}
            placeholder={t("Type your text")}
            value={props.text.text}
            ref={area}
            onInput={(event) => {
              const value = event.currentTarget.value;
              set((text) => {
                text.text = value;
              });
            }}
          />
        </SpokenBox>
      </Field>
      <TextVoiceField
        clip={props.clip}
        text={props.text}
        update={props.update}
      />
      <FieldGroup label={t("Style")}>
        <div
          role="radiogroup"
          aria-label={t("Style")}
          class="grid grid-cols-2 gap-x-2 gap-y-3 pt-1"
        >
          <For each={HOOK_LOOKS}>
            {(entry) => (
              <HookTile
                look={getTextLook(entry.look)!}
                label={entry.label}
                active={props.text.look === entry.look}
                onPick={() =>
                  set((text) => {
                    text.look = entry.look;
                    delete text.font;
                  })
                }
              />
            )}
          </For>
        </div>
      </FieldGroup>
      <FontField
        look={getTextLook(props.text.look) ?? getTextLook("hook")!}
        font={props.text.font}
        onChange={(font) =>
          set((text) => {
            if (font) text.font = font;
            else delete text.font;
          })
        }
      />
      <ColorField
        value={props.text.color ?? null}
        onChange={(color) =>
          set((text) => {
            text.color = color;
          })
        }
      />
      <ColorField
        label={t("Glow")}
        none={t("Off")}
        value={props.text.glow?.color ?? null}
        onChange={(color) =>
          set((text) => {
            if (color) text.glow = { color, size: text.glow?.size ?? TEXT_GLOW_SIZE.first };
            else delete text.glow;
          })
        }
      />
      <Show when={props.text.glow}>
        {(glow) => (
          <SliderRow
            label={t("Glow size")}
            value={glow().size}
            min={TEXT_GLOW_SIZE.least}
            max={TEXT_GLOW_SIZE.most}
            values={<span class="text-xs tabular-nums text-foreground">{glow().size}</span>}
            onChange={(value) =>
              set((text) => {
                if (text.glow) text.glow.size = Math.round(value);
              })
            }
          />
        )}
      </Show>
      <TextPictureField
        picture={props.text.picture}
        onChange={(picture) =>
          set((text) => {
            if (picture) text.picture = picture;
            else delete text.picture;
          })
        }
      />
      <FieldGroup label={t("Comes in")}>
        <Segmented
          options={TEXT_MOTIONS}
          value={props.text.motion}
          label={t("Comes in")}
          onChange={(motion) =>
            set((text) => {
              text.motion = motion;
            })
          }
        />
      </FieldGroup>
      <FieldGroup label={t("Align")}>
        <Segmented
          options={TEXT_ALIGNS}
          value={textAlignOf(props.text)}
          label={t("Align")}
          onChange={(align) =>
            set((text) => {
              if (align === "center") delete text.align;
              else text.align = align;
            })
          }
        />
      </FieldGroup>
      <Section>
        <div class="grid grid-cols-2 gap-x-6">
          <SliderRow
            label={t("Size")}
            value={props.text.size}
            min={TEXT_SIZE.least}
            max={TEXT_SIZE.most}
            values={
              <span class="text-xs tabular-nums text-foreground">
                {props.text.size}
              </span>
            }
            onChange={(value) =>
              set((text) => {
                text.size = Math.round(value);
              })
            }
          />
          <SliderRow
            label={t("Width")}
            value={Math.round(props.text.width * 100)}
            min={TEXT_WIDTH.least * 100}
            max={TEXT_WIDTH.most * 100}
            values={
              <span class="text-xs tabular-nums text-foreground">
                {t("{percent}%", {
                  percent: Math.round(props.text.width * 100),
                })}
              </span>
            }
            onChange={(value) =>
              set((text) => {
                text.width = Math.round(value) / 100;
              })
            }
          />
        </div>
        <div class="grid grid-cols-2 gap-x-6">
          <SliderRow
            label={t("Across")}
            value={Math.round(props.text.x * 100)}
            min={0}
            max={100}
            values={
              <AutoValue
                moved={props.text.x !== 0.5}
                value={
                  props.text.x === 0.5
                    ? t("Middle")
                    : `${Math.round(props.text.x * 100)}%`
                }
                onReset={() =>
                  set((text) => {
                    text.x = 0.5;
                  })
                }
              />
            }
            onChange={(value) =>
              set((text) => {
                text.x =
                  Math.abs(value - 50) < 2 ? 0.5 : Math.round(value) / 100;
              })
            }
          />
          <SliderRow
            label={t("Down")}
            value={Math.round(props.text.y * 100)}
            min={5}
            max={95}
            values={
              <span class="text-xs tabular-nums text-foreground">{`${Math.round(props.text.y * 100)}%`}</span>
            }
            onChange={(value) =>
              set((text) => {
                text.y = Math.round(value) / 100;
              })
            }
          />
        </div>
        <SliderRow
          label={t("On screen for")}
          value={props.text.seconds}
          min={TEXT_LENGTH.least}
          max={TEXT_LENGTH.most}
          step={0.1}
          values={
            <span class="text-xs tabular-nums text-foreground">
              {t("{seconds} s", { seconds: props.text.seconds.toFixed(1) })}
            </span>
          }
          onChange={(value) =>
            set((text) => {
              text.seconds = Math.round(value * 10) / 10;
            })
          }
        />
      </Section>
    </>
  );
}

const FONTS = Object.keys(WebFonts) as TextFont[];

/** The face a text is set in: its look's own unless another is picked, each shown in itself. */
function FontField(props: { look: TextLook; font?: TextFont; onChange(font: TextFont | undefined): void }) {
  const chosen = () => props.font ?? props.look.font;
  const face = (font: TextFont) => {
    const look = restyledLook(props.look, { font });
    return { "font-family": `"${font}"`, "font-weight": look.weight, "font-style": look.italic ? "italic" : "normal" };
  };
  const loadAll = () => {
    for (const font of FONTS) void fontReady(restyledLook(props.look, { font }));
  };
  return (
    <FieldGroup label={t("Font")}>
      <Select<TextFont>
        options={FONTS}
        value={chosen()}
        onChange={(font) => font && props.onChange(font === props.look.font ? undefined : font)}
        onOpenChange={(open) => open && loadAll()}
        gutter={4}
        itemComponent={(item) => (
          <SelectItem item={item.item}>
            <span class="text-[15px]" style={face(item.item.rawValue)}>
              {item.item.rawValue}
            </span>
          </SelectItem>
        )}
      >
        <SelectTrigger aria-label={t("Font")} class="border border-(--border-input) focus-ring">
          <SelectValue<TextFont>>{(state) => <span style={face(state.selectedOption())}>{state.selectedOption()}</span>}</SelectValue>
        </SelectTrigger>
        <SelectPortal>
          <SelectContent class="max-h-80" />
        </SelectPortal>
      </Select>
    </FieldGroup>
  );
}
