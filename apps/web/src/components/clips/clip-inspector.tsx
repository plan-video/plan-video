/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Match, Show, Switch, createMemo, createSignal, onMount, type JSX } from "solid-js";

import { getTextLook, type TextLook } from "@plan.video/runtime";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { Field, FieldGroup, Segmented, SwitchRow, fieldControl, fieldControlBase } from "@/components/publish/controls";
import { Button } from "@/components/ui/button";
import { SliderRow } from "@/components/ui/slider-row";
import {
  CAPTION_COLORS,
  CLIP_CAPTION_STYLES,
  HOOK_LOOKS,
  HOOK_MOTIONS,
  captionStyle,
  clock,
  hookLookOf,
  hookMotionOf,
  readClock,
  trimmed,
  type ClipCaptionStyle,
  type ClipEdit,
} from "@/lib/clip-studio";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import { captionsPlace, postLayout } from "@/lib/post-builder";
import { LAYOUT_HEIGHT, LAYOUT_WIDTH, STREAM_LAYOUTS, thumbnailSlots, type CropId } from "@/lib/stream-layouts";

import { useFont } from "./clip-canvas";
import { Virality } from "./virality";

import type { TranscriptWord } from "@plan.video/assets";

export type InspectorTab = "layout" | "captions" | "hook" | "post";

const TABS: { id: InspectorTab; label: string }[] = [
  { id: "layout", label: msg({ message: "Layout", context: "short tab name" }) },
  { id: "captions", label: msg({ message: "Captions", context: "short tab name" }) },
  { id: "hook", label: msg("Hook") },
  { id: "post", label: msg({ message: "Post", context: "short tab name" }) },
];

type InspectorProps = {
  clip: ClipEdit;
  update(change: (clip: ClipEdit) => void): void;
  source: HTMLVideoElement | null;
  finding: boolean;
  onFindFacecam(): void;
  /** Whether the crops are being moved on the big picture. */
  cropping: boolean;
  onCrop(on: boolean): void;
};

const [tab, setTab] = createSignal<InspectorTab>("layout");

export function ClipInspector(props: InspectorProps) {
  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <div class="flex h-11 shrink-0 items-center border-b border-(--plane-border-subtle) px-3 *:flex-1">
        <Segmented options={TABS.map((entry) => ({ id: entry.id, label: t(entry.label) }))} value={tab()} onChange={setTab} label={t("Edit")} />
      </div>
      <div class="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4 pb-20">
        <Switch>
          <Match when={tab() === "layout"}>
            <LayoutTab {...props} />
          </Match>
          <Match when={tab() === "captions"}>
            <CaptionsTab {...props} />
          </Match>
          <Match when={tab() === "hook"}>
            <HookTab {...props} />
          </Match>
          <Match when={tab() === "post"}>
            <PostTab {...props} />
          </Match>
        </Switch>
      </div>
    </div>
  );
}

const THUMB_FILLS: Record<CropId, string> = {
  facecam: "rgb(0 140 255 / 0.8)",
  facecam2: "rgb(155 107 255 / 0.8)",
  gameplay: "light-dark(rgb(0 0 0 / 0.12), rgb(255 255 255 / 0.16))",
  ui: "rgb(245 165 36 / 0.75)",
};
const THUMB_BLUR = "light-dark(rgb(0 0 0 / 0.05), rgb(255 255 255 / 0.06))";

/** A small 9:16 drawing of a layout's slots. */
function LayoutThumb(props: { id: string }) {
  const layout = () => STREAM_LAYOUTS.find((entry) => entry.id === props.id)!;
  return (
    <svg viewBox={`0 0 ${LAYOUT_WIDTH} ${LAYOUT_HEIGHT}`} class="aspect-[9/16] w-11 overflow-hidden rounded-[5px] bg-(--plane-layer-2)" aria-hidden="true">
      <For each={thumbnailSlots(layout())}>
        {(slot) => (
          <rect
            x={slot.box.x}
            y={slot.box.y}
            width={slot.box.width}
            height={slot.box.height}
            rx={slot.radius ?? 0}
            style={{ fill: slot.blur ? THUMB_BLUR : THUMB_FILLS[slot.crop], stroke: slot.blur ? "none" : "var(--plane-layer-2)" }}
            stroke-width={28}
          />
        )}
      </For>
    </svg>
  );
}

function CropActions(props: InspectorProps) {
  return (
    <>
      <Button variant="ghost" size="small" class="h-6 px-1.5 text-xs" disabled={props.finding} onClick={props.onFindFacecam}>
        <Show when={props.finding} fallback={t("Find facecam")}>
          {t("Looking…")}
        </Show>
      </Button>
      <Button
        variant="ghost"
        size="small"
        class="h-6 px-1.5 text-xs"
        onClick={() =>
          props.update((clip) => {
            clip.crops = {};
          })
        }
      >
        {t("Reset")}
      </Button>
    </>
  );
}

function LayoutTab(props: InspectorProps) {
  return (
    <>
      <FieldGroup label={t("Layout")}>
        <div class="grid grid-cols-4 gap-1.5">
          <For each={STREAM_LAYOUTS}>
            {(layout) => (
              <button
                type="button"
                aria-pressed={props.clip.layout === layout.id}
                class="flex min-w-0 flex-col items-center gap-1.5 rounded-lg px-1 py-2 text-xxs leading-tight outline-none press focus-ring"
                classList={{
                  "bg-(--plane-layer-2) text-foreground ring-2 ring-primary": props.clip.layout === layout.id,
                  "text-muted-foreground hover:bg-(--plane-layer-1) hover:text-foreground": props.clip.layout !== layout.id,
                }}
                onClick={() =>
                  props.update((clip) => {
                    clip.layout = layout.id;
                  })
                }
              >
                <LayoutThumb id={layout.id} />
                <span class="line-clamp-2 w-full text-center break-words">{t(layout.label)}</span>
              </button>
            )}
          </For>
        </div>
      </FieldGroup>
      <FieldGroup
        label={t("Crops")}
        trailing={
          <span class="flex items-center gap-1">
            <CropActions {...props} />
          </span>
        }
      >
        <Button variant="secondary" class="w-full" aria-pressed={props.cropping} onClick={() => props.onCrop(!props.cropping)}>
          {props.cropping ? t("Done") : t("Adjust crops")}
        </Button>
      </FieldGroup>
    </>
  );
}

const STYLE_SIZE = 17;

function lookOf(style: ClipCaptionStyle): TextLook | null {
  return (style.look && getTextLook(style.look)) || null;
}

/** The look in CSS, close enough to choose by. */
function tileStyle(look: TextLook | null): JSX.CSSProperties {
  if (!look) return { "font-family": "Montserrat", "font-weight": "500", color: "#FFFFFF", "font-size": `${STYLE_SIZE - 3}px` };
  const stroke = look.strokes?.at(-1);
  const shadow = look.shadows?.[0];
  return {
    "font-family": `"${look.font}"`,
    "font-weight": String(look.weight),
    "font-style": look.italic ? "italic" : "normal",
    "text-transform": look.textCase === "upper" ? "uppercase" : "none",
    color: typeof look.fill === "string" ? look.fill : look.fill.from,
    "font-size": `${STYLE_SIZE * look.size}px`,
    "-webkit-text-stroke": stroke ? `${stroke.width * STYLE_SIZE}px ${stroke.color}` : undefined,
    "paint-order": "stroke fill",
    "text-shadow": shadow ? `${(shadow.x ?? 0) * STYLE_SIZE}px ${(shadow.y ?? 0) * STYLE_SIZE}px ${shadow.blur * STYLE_SIZE}px rgba(0,0,0,${shadow.opacity ?? 1})` : undefined,
  };
}

function StyleTile(props: { style: ClipCaptionStyle; active: boolean; onPick(): void }) {
  const look = () => lookOf(props.style);
  const accent = () => props.style.colors?.[0] ?? "#FFE14D";
  const words = () => [t("Best"), t("clip")];
  return (
    <button
      type="button"
      aria-pressed={props.active}
      class="flex flex-col gap-1.5 rounded-lg p-1.5 text-left text-xs outline-none press focus-ring"
      classList={{ "ring-2 ring-primary": props.active, "hover:bg-(--plane-layer-1)": !props.active }}
      onClick={props.onPick}
    >
      <span class="grid h-14 w-full place-items-center overflow-hidden rounded-md bg-[linear-gradient(160deg,#3b4252,#1c1d1f)]">
        <span class="flex items-center gap-1 leading-none" style={tileStyle(look())}>
          <span>{words()[0]}</span>
          <span
            class="rounded px-0.5"
            style={{
              ...(props.style.preset === "spotlight" ? { color: accent() } : {}),
              ...(props.style.preset === "box" ? { "background-color": accent() } : {}),
            }}
          >
            {words()[1]}
          </span>
        </span>
      </span>
      <span class={cx("px-0.5", props.active ? "text-foreground" : "text-muted-foreground")}>{t(props.style.label)}</span>
    </button>
  );
}

type Line = { from: number; to: number; text: string };

/** The clip's words as caption lines, with where each sits in the clip's word list. */
function linesOf(clip: ClipEdit): Line[] {
  const lines: Line[] = [];
  let from = -1;
  const flush = (to: number) => {
    if (from < 0) return;
    lines.push({ from, to, text: clip.words.slice(from, to + 1).map((word) => word.text).join(" ") });
    from = -1;
  };
  clip.words.forEach((word, index) => {
    const inside = word.end > clip.start + 0.05 && word.start < clip.end - 0.05;
    if (!inside) {
      flush(index - 1);
      return;
    }
    const previous = clip.words[index - 1];
    if (from >= 0 && previous && (word.start - previous.end > 0.45 || index - from >= 10)) flush(index - 1);
    if (from < 0) from = index;
    if (/[.!?]$/.test(word.text)) flush(index);
  });
  flush(clip.words.length - 1);
  return lines;
}

/** New words over the same stretch: same count keeps each one's time, otherwise they share it by length. */
function rewords(old: TranscriptWord[], text: string): TranscriptWord[] {
  const next = text.trim().split(/\s+/).filter(Boolean);
  if (!next.length) return [];
  if (next.length === old.length) return old.map((word, index) => ({ ...word, text: next[index]! }));
  const start = old[0]!.start;
  const end = old[old.length - 1]!.end;
  const total = next.reduce((sum, word) => sum + word.length + 1, 0);
  let at = start;
  return next.map((word) => {
    const length = ((word.length + 1) / total) * (end - start);
    const out = { text: word, start: Math.round(at * 1000) / 1000, end: Math.round((at + length * 0.92) * 1000) / 1000 };
    at += length;
    return out;
  });
}

/** "Auto" keeps the style's own colour. */
function ColorField(props: { value: string | null; onChange(color: string | null): void }) {
  return (
    <FieldGroup label={t("Color")}>
      <div class="grid grid-cols-7 gap-1.5">
        <button
          type="button"
          aria-pressed={props.value === null}
          class="grid h-7 place-items-center rounded-md text-xs outline-none press focus-ring"
          classList={{ "bg-(--plane-layer-2) text-foreground ring-2 ring-primary": props.value === null, "bg-(--plane-layer-1) text-muted-foreground hover:text-foreground": props.value !== null }}
          onClick={() => props.onChange(null)}
        >
          {t("Auto")}
        </button>
        <For each={CAPTION_COLORS}>
          {(color) => (
            <button
              type="button"
              aria-label={color}
              aria-pressed={props.value === color}
              class="h-7 rounded-md outline-none ring-offset-2 ring-offset-(--plane-surface-1) focus-ring"
              classList={{ "ring-2 ring-primary": props.value === color }}
              style={{ "background-color": color, "box-shadow": "inset 0 0 0 1px rgba(0,0,0,0.25)" }}
              onClick={() => props.onChange(color)}
            />
          )}
        </For>
      </div>
    </FieldGroup>
  );
}

function CaptionsTab(props: InspectorProps) {
  onMount(() => {
    for (const style of CLIP_CAPTION_STYLES) {
      const look = lookOf(style);
      if (look) useFont(look, () => {});
    }
  });
  const style = () => captionStyle(props.clip.captions.style);
  const lines = createMemo(() => linesOf(props.clip));
  const autoY = () => {
    const { slots } = postLayout(props.clip.layout, { width: props.source?.videoWidth || 1920, height: props.source?.videoHeight || 1080 }, props.clip.crops);
    return captionsPlace(slots);
  };
  return (
    <>
      <SwitchRow
        label={t("Captions")}
        description={props.clip.heard ? undefined : t("Written from the speech when the clip is made.")}
        checked={props.clip.captions.on}
        onChange={(on) =>
          props.update((clip) => {
            clip.captions.on = on;
          })
        }
      />
      <Show when={props.clip.captions.on}>
        <FieldGroup label={t("Style")}>
          <div class="grid grid-cols-2 gap-1.5">
            <For each={CLIP_CAPTION_STYLES}>
              {(entry) => (
                <StyleTile
                  style={entry}
                  active={style().id === entry.id}
                  onPick={() =>
                    props.update((clip) => {
                      clip.captions.style = entry.id;
                      clip.captions.size = entry.size;
                      clip.captions.words = entry.words;
                    })
                  }
                />
              )}
            </For>
          </div>
        </FieldGroup>
        <SliderRow
          label={t("Size")}
          value={props.clip.captions.size}
          min={30}
          max={160}
          values={<span class="text-xs tabular-nums text-foreground">{props.clip.captions.size}</span>}
          onChange={(value) =>
            props.update((clip) => {
              clip.captions.size = Math.round(value);
            })
          }
        />
        <FieldGroup label={t("Words at once")}>
          <Segmented
            options={["1", "2", "3", "4", "6"].map((id) => ({ id, label: id }))}
            value={String(props.clip.captions.words)}
            onChange={(value) =>
              props.update((clip) => {
                clip.captions.words = Number(value);
              })
            }
          />
        </FieldGroup>
        <SliderRow
          label={t("Position")}
          value={Math.round((props.clip.captions.y ?? autoY()) * 100)}
          min={5}
          max={95}
          values={
            <Show
              when={props.clip.captions.y !== null}
              fallback={<span class="text-xs text-foreground">{t("Auto")}</span>}
            >
              <button
                type="button"
                class="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                onClick={() =>
                  props.update((clip) => {
                    clip.captions.y = null;
                  })
                }
              >
                {t("Auto")}
              </button>
            </Show>
          }
          onChange={(value) =>
            props.update((clip) => {
              clip.captions.y = value / 100;
            })
          }
        />
        <ColorField
          value={props.clip.captions.color}
          onChange={(color) =>
            props.update((clip) => {
              clip.captions.color = color;
            })
          }
        />
        <Show when={props.clip.heard}>
          <FieldGroup label={t("Words")} hint={t("Fix a word and its timing stays. Clear a line to drop it.")}>
            <Show when={lines().length} fallback={<p class="text-xs text-muted-foreground">{t("Nothing is said in this part.")}</p>}>
              <div class="flex flex-col gap-1">
                <For each={lines()}>
                  {(line) => (
                    <div class="flex items-center gap-2">
                      <span class="w-10 shrink-0 text-xxs tabular-nums text-(--plane-text-placeholder)">
                        {clock(Math.max(0, (props.clip.words[line.from]?.start ?? 0) - props.clip.start))}
                      </span>
                      <input
                        class={cx(fieldControl, "min-w-0 flex-1")}
                        value={line.text}
                        aria-label={t("Caption line")}
                        onChange={(event) => {
                          const text = event.currentTarget.value;
                          props.update((clip) => {
                            const old = clip.words.slice(line.from, line.to + 1);
                            clip.words = [...clip.words.slice(0, line.from), ...rewords(old, text), ...clip.words.slice(line.to + 1)];
                          });
                        }}
                      />
                    </div>
                  )}
                </For>
              </div>
            </Show>
          </FieldGroup>
        </Show>
      </Show>
    </>
  );
}

function HookTile(props: { look: TextLook; label: string; active: boolean; onPick(): void }) {
  return (
    <button
      type="button"
      aria-pressed={props.active}
      class="flex flex-col gap-1.5 rounded-lg p-1.5 text-left text-xs outline-none press focus-ring"
      classList={{ "ring-2 ring-primary": props.active, "hover:bg-(--plane-layer-1)": !props.active }}
      onClick={props.onPick}
    >
      <span class="grid h-14 w-full place-items-center overflow-hidden rounded-md bg-[linear-gradient(160deg,#3b4252,#1c1d1f)]">
        <span class="leading-none whitespace-nowrap" style={tileStyle(props.look)}>
          {t("Wait for it")}
        </span>
      </span>
      <span class={cx("px-0.5", props.active ? "text-foreground" : "text-muted-foreground")}>{t(props.label)}</span>
    </button>
  );
}

function HookTab(props: InspectorProps) {
  onMount(() => {
    for (const entry of HOOK_LOOKS) {
      const look = getTextLook(entry.look);
      if (look) useFont(look, () => {});
    }
  });
  return (
    <>
      <SwitchRow
        label={t("Hook")}
        description={t("A big line over the first seconds, to stop the scroll.")}
        checked={props.clip.hook.on}
        onChange={(on) =>
          props.update((clip) => {
            clip.hook.on = on;
          })
        }
      />
      <Show when={props.clip.hook.on}>
        <Field label={t("Text")} trailing={<span class="tabular-nums">{props.clip.hook.text.length}/80</span>}>
          <textarea
            class={cx(fieldControlBase, "min-h-16 resize-none py-1.5")}
            maxLength={80}
            value={props.clip.hook.text}
            onInput={(event) => {
              const text = event.currentTarget.value;
              props.update((clip) => {
                clip.hook.text = text;
              });
            }}
          />
        </Field>
        <FieldGroup label={t("Style")}>
          <div class="grid grid-cols-2 gap-1.5">
            <For each={HOOK_LOOKS}>
              {(entry) => (
                <HookTile
                  look={getTextLook(entry.look)!}
                  label={entry.label}
                  active={hookLookOf(props.clip.hook) === entry.look}
                  onPick={() =>
                    props.update((clip) => {
                      clip.hook.look = entry.look;
                    })
                  }
                />
              )}
            </For>
          </div>
        </FieldGroup>
        <ColorField
          value={props.clip.hook.color ?? null}
          onChange={(color) =>
            props.update((clip) => {
              clip.hook.color = color;
            })
          }
        />
        <FieldGroup label={t("Comes in")}>
          <Segmented
            options={HOOK_MOTIONS}
            value={hookMotionOf(props.clip.hook)}
            onChange={(motion) =>
              props.update((clip) => {
                clip.hook.motion = motion;
              })
            }
          />
        </FieldGroup>
        <SliderRow
          label={t("On screen for")}
          value={props.clip.hook.seconds}
          min={1}
          max={8}
          step={0.1}
          values={<span class="text-xs tabular-nums text-foreground">{t("{seconds} s", { seconds: props.clip.hook.seconds.toFixed(1) })}</span>}
          onChange={(value) =>
            props.update((clip) => {
              clip.hook.seconds = Math.round(value * 10) / 10;
            })
          }
        />
        <SliderRow
          label={t("Size")}
          value={props.clip.hook.size}
          min={40}
          max={150}
          values={<span class="text-xs tabular-nums text-foreground">{props.clip.hook.size}</span>}
          onChange={(value) =>
            props.update((clip) => {
              clip.hook.size = Math.round(value);
            })
          }
        />
        <SliderRow
          label={t("Position")}
          value={Math.round(props.clip.hook.y * 100)}
          min={5}
          max={95}
          values={<span class="text-xs tabular-nums text-foreground">{Math.round(props.clip.hook.y * 100)}%</span>}
          onChange={(value) =>
            props.update((clip) => {
              clip.hook.y = value / 100;
            })
          }
        />
      </Show>
    </>
  );
}

function TimeField(props: { label: string; value: number; onCommit(seconds: number): void }) {
  return (
    <Field label={props.label}>
      <input
        class={cx(fieldControl, "tabular-nums")}
        value={clock(props.value, true)}
        onChange={(event) => {
          const seconds = readClock(event.currentTarget.value);
          if (seconds === null) event.currentTarget.value = clock(props.value, true);
          else props.onCommit(seconds);
        }}
      />
    </Field>
  );
}

function PostTab(props: InspectorProps) {
  const trim = (start: number, end: number) =>
    props.update((clip) => {
      const next = trimmed(clip, start, end);
      clip.start = next.start;
      clip.end = next.end;
    });
  return (
    <>
      <Field label={t("Title")} trailing={<span class="tabular-nums">{props.clip.title.length}/100</span>}>
        <input
          class={fieldControl}
          maxLength={100}
          value={props.clip.title}
          onInput={(event) => {
            const text = event.currentTarget.value;
            props.update((clip) => {
              clip.title = text;
            });
          }}
        />
      </Field>
      <Field label={t("Caption")} trailing={<span class="tabular-nums">{props.clip.caption.length}</span>}>
        <textarea
          class={cx(fieldControlBase, "min-h-24 resize-y py-1.5")}
          value={props.clip.caption}
          onInput={(event) => {
            const text = event.currentTarget.value;
            props.update((clip) => {
              clip.caption = text;
            });
          }}
        />
      </Field>
      <div class="flex flex-col gap-1.5">
        <div class="grid grid-cols-2 gap-2">
          <TimeField label={t("Starts at")} value={props.clip.start} onCommit={(seconds) => trim(seconds, props.clip.end)} />
          <TimeField label={t("Ends at")} value={props.clip.end} onCommit={(seconds) => trim(props.clip.start, seconds)} />
        </div>
        <p class="text-xs text-muted-foreground">
          {t("Can run from {from} to {to} in the stream.", { from: clock(props.clip.range.start), to: clock(props.clip.range.end) })}
        </p>
      </div>
      <Show when={props.clip.reason || props.clip.score !== null}>
        <Virality clip={props.clip} />
      </Show>
      <Show when={props.clip.from === "added"}>
        <p class="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Icon name="scissors" class="size-4" />
          {t("You added this clip.")}
        </p>
      </Show>
    </>
  );
}
