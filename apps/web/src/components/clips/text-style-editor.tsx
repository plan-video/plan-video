/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Making a caption or title style of one's own: the face and its outlines, shadow, glow and box, shown as the clip draws them.

import Italic from "lucide-solid/icons/italic";
import Minus from "lucide-solid/icons/minus";
import Plus from "lucide-solid/icons/plus";
import { For, Show, children, createEffect, createMemo, createSignal, on, onCleanup, type JSX } from "solid-js";

import { WebFonts } from "@plan.video/runtime";

import { FieldGroup, Segmented, fieldControlBase } from "@/components/publish/controls";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectPortal, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SliderRow } from "@/components/ui/slider-row";
import { MOST_TEMPLATE_LETTERS } from "@/lib/clip-templates";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { NEW_OWN_STYLE, OWN_STYLE_LIMITS, nearestWeight, ownLook, type OwnStyle, type TextFont } from "@/lib/text-styles";

import { drawTextSample, fontReady } from "./clip-canvas";

export type StyleFor = "captions" | "title";

const FONTS = Object.keys(WebFonts) as TextFont[];

const CASES = [
  { id: "none", label: "Aa" },
  { id: "upper", label: "AA" },
  { id: "lower", label: "aa" },
] as const;

/** What the style is shown on: the stream's own picture when there is one. */
type Backdrop = "dark" | "grey" | "light" | "picture";
const BACKDROPS: Record<Exclude<Backdrop, "picture">, string> = { dark: "#111214", grey: "#5B5E66", light: "#F4F4F5" };

/** `style` is the one being changed; left out, a new one starts from plan.video's. */
export function TextStyleEditor(props: {
  open: boolean;
  for: StyleFor;
  style?: OwnStyle;
  /** `unnamed` is what a style without a name is called, shown until one is typed. */
  name: string;
  unnamed: string;
  picture?: string | null;
  onSave(style: OwnStyle, name: string): void;
  onDelete?(): void;
  onClose(): void;
}) {
  const [style, setStyle] = createSignal<OwnStyle>(NEW_OWN_STYLE);
  const [name, setName] = createSignal("");
  createEffect(
    on(
      () => props.open,
      (open) => {
        if (!open) return;
        setStyle(structuredClone(props.style ?? NEW_OWN_STYLE));
        setName(props.name);
      },
    ),
  );
  const set = (change: Partial<OwnStyle>) => setStyle((now) => ({ ...now, ...change }));

  return (
    <Dialog open={props.open} onOpenChange={(open) => !open && props.onClose()}>
      <DialogPortal>
        <DialogContent class="flex max-h-[calc(100dvh-2rem)] w-[min(1040px,calc(100%-2rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-none" onOpenAutoFocus={(event: Event) => event.preventDefault()}>
          <div class="flex h-14 shrink-0 items-center border-b border-(--plane-border-subtle) px-5">
            <DialogTitle class="text-[15px] font-medium">{props.style ? t("Edit style") : t("Create a style")}</DialogTitle>
          </div>
          <div class="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] md:grid-cols-[minmax(0,360px)_minmax(0,1fr)] md:grid-rows-1">
            <div class="order-2 flex min-h-0 flex-col gap-5 overflow-y-auto p-5 md:order-1 md:border-r md:border-(--plane-border-subtle)">
              <FieldGroup label={t("Name")}>
                <input class={cx(fieldControlBase, "h-9 text-[13px]")} maxLength={MOST_TEMPLATE_LETTERS} placeholder={props.unnamed} value={name()} onInput={(event) => setName(event.currentTarget.value)} />
              </FieldGroup>
              <Controls style={style()} for={props.for} set={set} />
            </div>
            <div class="order-1 md:order-2">
              <Preview style={style()} for={props.for} picture={props.picture} />
            </div>
          </div>
          <div class="flex h-14 shrink-0 items-center justify-between gap-3 border-t border-(--plane-border-subtle) px-5">
            <Show when={props.onDelete} fallback={<span />}>
              <Button variant="ghost" class="h-8 px-3 text-[13px] text-destructive hover:text-destructive" onClick={() => props.onDelete!()}>
                {t("Delete style")}
              </Button>
            </Show>
            <Button class="h-8 px-4 text-[13px] font-medium" onClick={() => props.onSave(style(), name())}>
              {t("Save style")}
            </Button>
          </div>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

function Controls(props: { style: OwnStyle; for: StyleFor; set(change: Partial<OwnStyle>): void }) {
  const loadAll = () => {
    for (const font of FONTS) void fontReady({ font, weight: nearestWeight(font, props.style.weight), italic: false });
  };
  const face = (font: TextFont) => ({ "font-family": `"${font}"`, "font-weight": String(nearestWeight(font, props.style.weight)) });
  // A new list on every change would have the select hand its value back each time.
  const weights = createMemo(() => WebFonts[props.style.font].weights.map(Number));
  return (
    <>
      <section class="flex flex-col gap-3">
        <h3 class="text-xs font-medium text-foreground">{t("Text")}</h3>
        <FieldGroup label={t("Font")}>
          <Select<TextFont>
            options={FONTS}
            value={props.style.font}
            onChange={(font) => font && font !== props.style.font && props.set({ font, weight: nearestWeight(font, props.style.weight) })}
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
        <div class="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-2">
          <FieldGroup label={t("Weight")}>
            <Select<number>
              options={weights()}
              value={props.style.weight}
              onChange={(weight) => weight && weight !== props.style.weight && props.set({ weight })}
              gutter={4}
              itemComponent={(item) => <SelectItem item={item.item}>{item.item.rawValue}</SelectItem>}
            >
              <SelectTrigger aria-label={t("Weight")} class="border border-(--border-input) focus-ring">
                <SelectValue<number>>{(state) => state.selectedOption()}</SelectValue>
              </SelectTrigger>
              <SelectPortal>
                <SelectContent class="max-h-80" />
              </SelectPortal>
            </Select>
          </FieldGroup>
          <button
            type="button"
            aria-pressed={props.style.italic}
            aria-label={t("Italic")}
            title={t("Italic")}
            class={cx(
              "grid h-7 w-9 place-items-center rounded-md outline-none focus-ring",
              props.style.italic ? "bg-(--plane-layer-transparent-active) text-foreground" : "bg-accent text-muted-foreground hover:text-foreground",
            )}
            onClick={() => props.set({ italic: !props.style.italic })}
          >
            <Italic class="size-3.5" />
          </button>
          <FieldGroup label={t("Letters")}>
            <Segmented options={CASES} value={props.style.textCase} label={t("Letters")} onChange={(textCase) => props.set({ textCase })} />
          </FieldGroup>
        </div>
        <SliderRow
          label={t("Letter spacing")}
          value={Math.round(props.style.letterSpacing * 100)}
          min={OWN_STYLE_LIMITS.letterSpacing.least * 100}
          max={OWN_STYLE_LIMITS.letterSpacing.most * 100}
          values={<span class="text-xs tabular-nums text-foreground">{Math.round(props.style.letterSpacing * 100)}</span>}
          onChange={(value) => props.set({ letterSpacing: Math.round(value) / 100 })}
        />
      </section>

      <section class="flex flex-col gap-3">
        <h3 class="text-xs font-medium text-foreground">{t("Colors and effects")}</h3>
        <div class="flex flex-col divide-y divide-(--plane-border-subtle) rounded-lg border border-(--plane-border-subtle)">
          <Effect label={t("Fill")} color={props.style.fill} onColor={(fill) => props.set({ fill })} />
          <Effect
            label={t("Outline")}
            color={props.style.stroke?.color}
            onAdd={() => props.set({ stroke: { color: "#000000", width: 0.12 } })}
            onRemove={() => props.set({ stroke: null, outer: null })}
            onColor={(color) => props.set({ stroke: { ...props.style.stroke!, color } })}
          >
            <Amount label={t("Width")} value={props.style.stroke?.width ?? 0} limit={OWN_STYLE_LIMITS.stroke} onChange={(width) => props.set({ stroke: { ...props.style.stroke!, width } })} />
          </Effect>
          <Show when={props.style.stroke}>
            <Effect
              label={t("Second outline")}
              color={props.style.outer?.color}
              onAdd={() => props.set({ outer: { color: "#FFFFFF", width: 0.12 } })}
              onRemove={() => props.set({ outer: null })}
              onColor={(color) => props.set({ outer: { ...props.style.outer!, color } })}
            >
              <Amount label={t("Width")} value={props.style.outer?.width ?? 0} limit={OWN_STYLE_LIMITS.outer} onChange={(width) => props.set({ outer: { ...props.style.outer!, width } })} />
            </Effect>
          </Show>
          <Effect
            label={t("Shadow")}
            color={props.style.shadow?.color}
            onAdd={() => props.set({ shadow: { color: "#000000", blur: 0.2, distance: 0.06, opacity: 0.7 } })}
            onRemove={() => props.set({ shadow: null })}
            onColor={(color) => props.set({ shadow: { ...props.style.shadow!, color } })}
          >
            <Amount label={t("Blur")} value={props.style.shadow?.blur ?? 0} limit={OWN_STYLE_LIMITS.blur} onChange={(blur) => props.set({ shadow: { ...props.style.shadow!, blur } })} />
            <Amount label={t("Distance")} value={props.style.shadow?.distance ?? 0} limit={OWN_STYLE_LIMITS.distance} onChange={(distance) => props.set({ shadow: { ...props.style.shadow!, distance } })} />
            <Amount label={t("Opacity")} value={props.style.shadow?.opacity ?? 0} limit={{ least: 0.1, most: 1 }} onChange={(opacity) => props.set({ shadow: { ...props.style.shadow!, opacity } })} />
          </Effect>
          <Effect
            label={t("Glow")}
            color={props.style.glow?.color}
            onAdd={() => props.set({ glow: { color: "#00D8FF", size: 50 } })}
            onRemove={() => props.set({ glow: null })}
            onColor={(color) => props.set({ glow: { ...props.style.glow!, color } })}
          >
            <Amount label={t("Size")} value={props.style.glow?.size ?? 0} limit={OWN_STYLE_LIMITS.glow} onChange={(size) => props.set({ glow: { ...props.style.glow!, size: Math.round(size) } })} />
          </Effect>
          <Effect label={t("Background")} color={props.style.box ?? undefined} onAdd={() => props.set({ box: "#000000" })} onRemove={() => props.set({ box: null })} onColor={(box) => props.set({ box })} />
          <Show when={props.for === "captions"}>
            <Effect label={t("Word being said")} color={props.style.lit ?? undefined} onAdd={() => props.set({ lit: "#FFE14D" })} onRemove={() => props.set({ lit: null })} onColor={(lit) => props.set({ lit })} />
          </Show>
        </div>
      </section>
    </>
  );
}

/** One of the style's colours and effects: off until added, except the fill, which is always there. */
function Effect(props: { label: string; color: string | undefined; onColor(color: string): void; onAdd?(): void; onRemove?(): void; children?: JSX.Element }) {
  const on = () => props.color !== undefined;
  const settings = children(() => props.children);
  return (
    <div class="flex flex-col gap-3 px-3 py-2.5">
      <div class="flex h-6 items-center gap-2.5">
        <Show
          when={on()}
          fallback={
            <button type="button" class="flex h-6 flex-1 items-center justify-between rounded-md text-left text-xs text-muted-foreground outline-none hover:text-foreground focus-ring" onClick={() => props.onAdd?.()}>
              {props.label}
              <Plus class="size-3.5" />
            </button>
          }
        >
          <Swatch label={props.label} color={props.color!} onChange={props.onColor} />
          <span class="min-w-0 flex-1 truncate text-xs text-foreground">{props.label}</span>
          <Show when={props.onRemove}>
            <button type="button" aria-label={t("Remove {name}", { name: props.label })} title={t("Remove")} class="grid size-6 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-ring" onClick={() => props.onRemove!()}>
              <Minus class="size-3.5" />
            </button>
          </Show>
        </Show>
      </div>
      <Show when={on() && settings.toArray().length > 0}>
        <div class="flex flex-col gap-3 pb-1">{settings()}</div>
      </Show>
    </div>
  );
}

function Swatch(props: { label: string; color: string; onChange(color: string): void }) {
  return (
    <label
      title={props.label}
      class="relative size-5 shrink-0 cursor-pointer overflow-hidden rounded-md border border-(--plane-border-strong) outline-none has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary"
      style={{ "background-color": props.color }}
    >
      <input
        type="color"
        aria-label={props.label}
        class="absolute inset-0 size-full cursor-pointer opacity-0"
        value={props.color.toLowerCase()}
        onInput={(event) => props.onChange(event.currentTarget.value.toUpperCase())}
      />
    </label>
  );
}

/** A length or share as 0 to 100 along its limits, which reads better than ems. */
function Amount(props: { label: string; value: number; limit: { least: number; most: number }; onChange(value: number): void }) {
  const span = () => props.limit.most - props.limit.least;
  const percent = () => Math.round(((props.value - props.limit.least) / span()) * 100);
  return (
    <SliderRow
      label={props.label}
      value={percent()}
      min={0}
      max={100}
      values={<span class="text-xs tabular-nums text-foreground">{percent()}</span>}
      onChange={(value) => props.onChange(Math.round((props.limit.least + (value / 100) * span()) * 1000) / 1000)}
    />
  );
}

/** The style at rest over a dark, grey or light ground, or the stream's own picture. */
function Preview(props: { style: OwnStyle; for: StyleFor; picture?: string | null }) {
  const [backdrop, setBackdrop] = createSignal<Backdrop>(props.picture ? "picture" : "dark");
  const [image, setImage] = createSignal<HTMLImageElement | null>(null);
  createEffect(() => {
    const src = props.picture;
    if (!src) return setImage(null);
    // Only drawn, never read back, so a picture without CORS headers is fine.
    const img = new Image();
    img.onload = () => setImage(img);
    img.src = src;
  });
  let canvas!: HTMLCanvasElement;
  const [width, setWidth] = createSignal(0);
  const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
  onCleanup(() => observer.disconnect());

  const draw = () => {
    const w = width();
    if (!w || !canvas) return;
    const h = Math.round((w * 9) / 16);
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const picture = backdrop() === "picture" ? image() : null;
    if (picture) {
      const scale = Math.max(w / picture.naturalWidth, h / picture.naturalHeight);
      ctx.drawImage(picture, (w - picture.naturalWidth * scale) / 2, (h - picture.naturalHeight * scale) / 2, picture.naturalWidth * scale, picture.naturalHeight * scale);
    } else {
      ctx.fillStyle = BACKDROPS[backdrop() === "picture" ? "dark" : (backdrop() as Exclude<Backdrop, "picture">)];
      ctx.fillRect(0, 0, w, h);
    }
    const look = ownLook(props.style);
    const text = props.for === "captions" ? t("Best clip ever") : t("Your title here");
    drawTextSample(ctx, text, look, w * 0.085, w / 2, h / 2, w * 0.8, props.for === "captions" && props.style.lit ? { word: 1, color: props.style.lit } : undefined);
  };
  createEffect(() => {
    const look = ownLook(props.style);
    void fontReady(look).then(draw);
    draw();
  });

  const dots = () => [...(props.picture ? (["picture"] as const) : []), "dark", "grey", "light"] as Backdrop[];
  return (
    <div class="flex h-full flex-col items-center justify-center gap-3 bg-(--plane-layer-1) p-4 md:p-6">
      <div ref={(element) => observer.observe(element)} class="w-full max-w-[640px] overflow-hidden rounded-xl"
      >
        <canvas ref={canvas} class="block aspect-video w-full" aria-hidden="true" />
      </div>
      <div role="radiogroup" aria-label={t("Background")} class="flex items-center gap-2">
        <For each={dots()}>
          {(dot) => (
            <button
              type="button"
              role="radio"
              aria-checked={backdrop() === dot}
              aria-label={dot === "picture" ? t("The stream") : dot === "dark" ? t("Dark") : dot === "grey" ? t("Grey") : t("Light")}
              class="size-5 rounded-full border border-(--plane-border-strong) bg-cover bg-center outline-none ring-offset-2 ring-offset-(--plane-layer-1) focus-ring"
              classList={{ "ring-2 ring-primary": backdrop() === dot }}
              style={dot === "picture" ? { "background-image": `url(${props.picture})` } : { "background-color": BACKDROPS[dot as Exclude<Backdrop, "picture">] }}
              onClick={() => setBackdrop(dot)}
            />
          )}
        </For>
      </div>
    </div>
  );
}
