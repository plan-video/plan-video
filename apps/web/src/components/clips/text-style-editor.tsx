/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Making a caption or title style of one's own: the face and its outlines, shadow, glow and box, shown as the clip draws them.

import Italic from "lucide-solid/icons/italic";
import Minus from "lucide-solid/icons/minus";
import Plus from "lucide-solid/icons/plus";
import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, type JSX } from "solid-js";

import { WebFonts } from "@plan.video/runtime";

import { Segmented } from "@/components/publish/controls";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectPortal, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SliderRow } from "@/components/ui/slider-row";
import { MOST_TEMPLATE_LETTERS } from "@/lib/clip-templates";
import { cx } from "@/lib/cva";
import { FONT_WEIGHT_LABELS } from "@/lib/font-weights";
import { t } from "@/lib/i18n";
import { NEW_OWN_STYLE, OWN_STYLE_LIMITS, fontWeights, nearestWeight, ownLook, type OwnStyle } from "@/lib/text-styles";
import { colorToHex, parseColor } from "@/utils/color";

import { drawTextSample, fontReady } from "./clip-canvas";
import { FontSelect } from "./font-select";

export type StyleFor = "captions" | "title";

const FONTS = Object.keys(WebFonts);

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
  const [backdrop, setBackdrop] = createSignal<Backdrop>("dark");
  createEffect(
    on(
      () => props.open,
      (open) => {
        if (!open) return;
        setStyle(structuredClone(props.style ?? NEW_OWN_STYLE));
        setName(props.name);
        setBackdrop(props.picture ? "picture" : "dark");
      },
    ),
  );
  const set = (change: Partial<OwnStyle>) => setStyle((now) => ({ ...now, ...change }));

  return (
    <Dialog open={props.open} onOpenChange={(open) => !open && props.onClose()}>
      <DialogPortal>
        {/* As tall whatever is switched on, so it doesn't move under the pointer. */}
        <DialogContent class="flex h-[min(620px,calc(100dvh-2rem))] w-[min(980px,calc(100%-2rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-none" onOpenAutoFocus={(event: Event) => event.preventDefault()}>
          <div class="flex h-12 shrink-0 items-center px-5">
            <DialogTitle class="text-sm font-medium">{props.style ? t("Edit style") : t("Create a style")}</DialogTitle>
          </div>
          <div class="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] md:grid-cols-[340px_minmax(0,1fr)] md:grid-rows-1">
            <div class="order-2 flex min-h-0 flex-col gap-2 overflow-y-auto px-5 py-4 md:order-1 md:pt-0 md:pb-1">
              <Row label={t("Name")}>
                <input class={cx(FIELD, "w-full px-2 text-xs text-foreground outline-none placeholder:text-muted-foreground focus-ring")} aria-label={t("Name")} maxLength={MOST_TEMPLATE_LETTERS} placeholder={props.unnamed} value={name()} onInput={(event) => setName(event.currentTarget.value)} />
              </Row>
              <Controls style={style()} for={props.for} set={set} />
            </div>
            <div class="order-1 min-h-0 px-5 md:order-2 md:pl-0">
              <Preview style={style()} for={props.for} picture={props.picture} backdrop={backdrop()} />
            </div>
          </div>
          <div class="flex h-14 shrink-0 items-center gap-3 px-5 md:grid md:grid-cols-[320px_1fr_auto] md:gap-0">
            <div class="flex">
              <Show when={props.onDelete}>
                <Button variant="ghost" class="-ml-2 h-8 px-2 text-xs text-destructive hover:text-destructive" onClick={() => props.onDelete!()}>
                  {t("Delete style")}
                </Button>
              </Show>
            </div>
            <Backdrops picture={props.picture} value={backdrop()} onChange={setBackdrop} />
            <Button class="ml-auto h-8 px-4 text-xs font-medium" onClick={() => props.onSave(style(), name())}>
              {t("Save style")}
            </Button>
          </div>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

const FIELD = "h-7 min-w-0 rounded-md bg-input";

/** A label and its control on one line, as in the editor's Properties. `under` sets it below the effect it belongs to. */
function Row(props: { label: string; under?: boolean; children: JSX.Element }) {
  return (
    <div class="flex min-h-7 shrink-0 items-center gap-2">
      <span class={cx("w-28 shrink-0 truncate text-xs text-muted-foreground", props.under && "pl-3")} title={props.label}>
        {props.label}
      </span>
      <div class="flex min-w-0 flex-1 items-center gap-2">{props.children}</div>
    </div>
  );
}

function Controls(props: { style: OwnStyle; for: StyleFor; set(change: Partial<OwnStyle>): void }) {
  const loadAll = () => {
    for (const font of FONTS) void fontReady({ font, weight: nearestWeight(font, props.style.weight), italic: false });
  };
  // A new list on every change would have the select hand its value back each time.
  const weights = createMemo(() => fontWeights(props.style.font));
  return (
    <>
      <Row label={t("Font")}>
        <FontSelect class="min-w-0 flex-1" plain value={props.style.font} weight={(font) => nearestWeight(font, props.style.weight)} onChange={(font) => props.set({ font, weight: nearestWeight(font, props.style.weight) })} onOpen={loadAll} />
      </Row>
      <Row label={t("Weight")}>
        <Select<number>
          class="min-w-0 flex-1"
          options={weights()}
          value={props.style.weight}
          onChange={(weight) => weight && weight !== props.style.weight && props.set({ weight })}
          gutter={4}
          itemComponent={(item) => <SelectItem item={item.item}>{weightName(item.item.rawValue)}</SelectItem>}
        >
          <SelectTrigger aria-label={t("Weight")}>
            <SelectValue<number>>{(state) => weightName(state.selectedOption())}</SelectValue>
          </SelectTrigger>
          <SelectPortal>
            <SelectContent class="max-h-80" />
          </SelectPortal>
        </Select>
        <button
          type="button"
          aria-pressed={props.style.italic}
          aria-label={t("Italic")}
          title={t("Italic")}
          class={cx("grid size-7 shrink-0 place-items-center rounded-md outline-none focus-ring", props.style.italic ? "bg-foreground text-background" : "bg-input text-muted-foreground hover:text-foreground")}
          onClick={() => props.set({ italic: !props.style.italic })}
        >
          <Italic class="size-3.5" />
        </button>
      </Row>
      <Row label={t("Letters")}>
        <Segmented class="flex-1" options={CASES} value={props.style.textCase} label={t("Letters")} onChange={(textCase) => props.set({ textCase })} />
      </Row>
      <Slide
        label={t("Letter spacing")}
        value={Math.round(props.style.letterSpacing * 100)}
        min={OWN_STYLE_LIMITS.letterSpacing.least * 100}
        max={OWN_STYLE_LIMITS.letterSpacing.most * 100}
        onChange={(value) => props.set({ letterSpacing: Math.round(value) / 100 })}
      />

      <div class="my-2 h-px shrink-0 bg-border" />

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
    </>
  );
}

const weightName = (weight: number): string => (FONT_WEIGHT_LABELS[weight] ? t(FONT_WEIGHT_LABELS[weight]!) : String(weight));

/** One of the style's colours and effects: off until added, except the fill, which is always there. */
function Effect(props: { label: string; color: string | undefined; onColor(color: string): void; onAdd?(): void; onRemove?(): void; children?: JSX.Element }) {
  return (
    <Show
      when={props.color !== undefined}
      fallback={
        <button type="button" class="group/add flex h-7 shrink-0 items-center justify-between rounded-md text-left text-xs text-muted-foreground outline-none hover:text-foreground focus-ring" onClick={() => props.onAdd?.()}>
          <span class="truncate">{props.label}</span>
          <span class="grid size-7 shrink-0 place-items-center rounded-md group-hover/add:bg-input">
            <Plus class="size-3.5" />
          </span>
        </button>
      }
    >
      <Row label={props.label}>
        <ColorField label={props.label} color={props.color!} onChange={props.onColor} onRemove={props.onRemove} />
      </Row>
      {props.children}
    </Show>
  );
}

/** A colour to pick or type, with the way to take it off again. */
function ColorField(props: { label: string; color: string; onChange(color: string): void; onRemove?(): void }) {
  const type = (event: Event & { currentTarget: HTMLInputElement }) => {
    const color = parseColor(event.currentTarget.value);
    if (color !== null && colorToHex(color) !== props.color) props.onChange(colorToHex(color));
    event.currentTarget.value = props.color.slice(1);
  };
  return (
    <div class={cx(FIELD, "flex flex-1 items-center gap-2 pl-1 has-[input[type=text]:focus]:ring-1 has-[input[type=text]:focus]:ring-ring")}>
      <label
        title={props.label}
        class="relative size-5 shrink-0 cursor-pointer overflow-hidden rounded-[4px] border border-(--border-input) has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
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
      <input
        type="text"
        aria-label={props.label}
        spellcheck={false}
        class="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none"
        value={props.color.slice(1)}
        onFocus={(event) => event.currentTarget.select()}
        onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
        onBlur={type}
      />
      <Show when={props.onRemove}>
        <button type="button" aria-label={t("Remove {name}", { name: props.label })} title={t("Remove")} class="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-ring" onClick={() => props.onRemove!()}>
          <Minus class="size-3.5" />
        </button>
      </Show>
    </div>
  );
}

function Slide(props: { label: string; under?: boolean; value: number; min: number; max: number; onChange(value: number): void }) {
  return (
    <Row label={props.label} under={props.under}>
      <div class="min-w-0 flex-1">
        <SliderRow hideLabel label={props.label} value={props.value} min={props.min} max={props.max} onChange={props.onChange} />
      </div>
      <span class="w-7 shrink-0 pr-2 text-right text-xs tabular-nums text-foreground">{props.value}</span>
    </Row>
  );
}

/** A length or share as 0 to 100 along its limits, which reads better than ems. */
function Amount(props: { label: string; value: number; limit: { least: number; most: number }; onChange(value: number): void }) {
  const span = () => props.limit.most - props.limit.least;
  const percent = () => Math.round(((props.value - props.limit.least) / span()) * 100);
  return <Slide under label={props.label} value={percent()} min={0} max={100} onChange={(value) => props.onChange(Math.round((props.limit.least + (value / 100) * span()) * 1000) / 1000)} />;
}

/** The style at rest over a dark, grey or light ground, or the stream's own picture. */
function Preview(props: { style: OwnStyle; for: StyleFor; picture?: string | null; backdrop: Backdrop }) {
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
  const [size, setSize] = createSignal({ w: 0, h: 0 });
  const observer = new ResizeObserver(([entry]) => setSize({ w: entry!.contentRect.width, h: entry!.contentRect.height }));
  onCleanup(() => observer.disconnect());

  const draw = () => {
    const { w, h } = size();
    if (!w || !h || !canvas) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const picture = props.backdrop === "picture" ? image() : null;
    if (picture) {
      const scale = Math.max(w / picture.naturalWidth, h / picture.naturalHeight);
      ctx.drawImage(picture, (w - picture.naturalWidth * scale) / 2, (h - picture.naturalHeight * scale) / 2, picture.naturalWidth * scale, picture.naturalHeight * scale);
    } else {
      ctx.fillStyle = BACKDROPS[props.backdrop === "picture" ? "dark" : props.backdrop];
      ctx.fillRect(0, 0, w, h);
    }
    const look = ownLook(props.style);
    const text = props.for === "captions" ? t("Best clip ever") : t("Your title here");
    drawTextSample(ctx, text, look, w * 0.1, w / 2, h / 2, w * 0.8, props.for === "captions" && props.style.lit ? { word: 1, color: props.style.lit } : undefined);
  };
  createEffect(() => {
    const look = ownLook(props.style);
    const shown = [size(), props.backdrop, image(), props.for] as const;
    // Inter's italic is a file of its own, which `fontReady` doesn't wait for. Drawn sooner, the browser's own font stands in.
    void fontReady(look)
      .then(() => document.fonts.load(`${look.italic ? "italic " : ""}${look.weight} 16px "${look.font}"`))
      .catch(() => {})
      .then(() => shown && draw());
  });

  return (
    <div ref={(element) => observer.observe(element)} class="relative aspect-video w-full overflow-hidden rounded-lg md:aspect-auto md:h-full">
      <canvas ref={canvas} class="absolute inset-0 size-full" aria-hidden="true" />
      <span class="pointer-events-none absolute inset-0 rounded-lg inset-ring-1 inset-ring-border" />
    </div>
  );
}

function Backdrops(props: { picture?: string | null; value: Backdrop; onChange(backdrop: Backdrop): void }) {
  const all = () => [...(props.picture ? (["picture"] as const) : []), "dark", "grey", "light"] as Backdrop[];
  const name = (backdrop: Backdrop) => (backdrop === "picture" ? t("The stream") : backdrop === "dark" ? t("Dark") : backdrop === "grey" ? t("Grey") : t("Light"));
  return (
    <div role="radiogroup" aria-label={t("Background")} class="flex items-center gap-2.5 md:pl-1">
      <For each={all()}>
        {(backdrop) => (
          <button
            type="button"
            role="radio"
            aria-checked={props.value === backdrop}
            aria-label={name(backdrop)}
            title={name(backdrop)}
            class="size-5 rounded-[4px] border border-(--border-input) bg-cover bg-center focus-ring"
            classList={{ "outline-2 outline-offset-2 outline-primary": props.value === backdrop, "outline-none": props.value !== backdrop }}
            style={backdrop === "picture" ? { "background-image": `url(${props.picture})` } : { "background-color": BACKDROPS[backdrop] }}
            onClick={() => props.onChange(backdrop)}
          />
        )}
      </For>
    </div>
  );
}
