/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// What Auto-edit does and how: a page for each part of it, and the video beside them playing what's picked.

import CaptionsIcon from "lucide-solid/icons/captions";
import CrosshairIcon from "lucide-solid/icons/crosshair";
import LayoutIcon from "lucide-solid/icons/layout-template";
import PlusIcon from "lucide-solid/icons/plus";
import PlayIcon from "lucide-solid/icons/play";
import PaletteIcon from "lucide-solid/icons/palette";
import TypeIcon from "lucide-solid/icons/type";
import VolumeOffIcon from "lucide-solid/icons/volume-x";
import ZapIcon from "lucide-solid/icons/zap";
import { useWorld } from "@plan.video/koota-solid";
import { findGeometryAsset, getTextLook, NEUTRAL_GRADE, type TextLook } from "@plan.video/runtime";
import { For, Show, batch, createEffect, createMemo, createResource, createSignal, on, onCleanup, type Component } from "solid-js";

import { tryEffect, stopEffects } from "@/components/clips/effect-sounds";
import { templateForNewClips } from "@/components/clips/clip-templates";
import { ownStyleName } from "@/components/clips/own-style-editor";
import { SwitchRow, fieldControlBase } from "@/components/publish/controls";
import { ownCaptionTemplate } from "@/components/sidebar-left/caption-styles";
import { CAPTION_PRESET_OPTIONS } from "@/components/sidebar-right/inspector/caption-types";
import { LOOK_OPTIONS } from "@/components/sidebar-right/inspector/grade-looks";
import { GradeTile } from "@/components/sidebar-right/inspector/grade-panel";
import { LayoutTile } from "@/components/sidebar-right/inspector/scene-template";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { PresetTile, usePreviewClock } from "@/components/ui/preset-tile";
import { HOOK_CAMERAS } from "@/engine/hook-camera";
import { useOwnShots } from "@/engine/own-shots";
import { mainVideo } from "@/engine/stream-layout";
import { captionStyleName } from "@/engine/title-styles";
import { captionTemplateOf, captionTemplatesFor, type CaptionTemplate } from "@/lib/caption-templates";
import { PART_NEEDS, SHORT_PARTS, titleStyle, USUAL_PARTS, type KillHit, type ShortLooks, type ShortPace, type ShortPart, type ShortParts, type TalkerTag, type TitleLook } from "@/lib/clip-short";
import { HOOK_LOOKS, HOOK_MOTIONS, editorCaptionStyle, hookLookOf, hookMotionOf, type KillNames } from "@/lib/clip-studio";
import { OWN_PICK, myTextStyles, ownPickOf } from "@/lib/clip-templates";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import { HOOK_SIZE, type HookMotion } from "@/lib/post-builder";
import { chosenParts, lastParts, lastStyles, ownStyle, rememberOwnStyle, rememberParts, rememberStyles, type StylePicks } from "@/lib/short-choice";
import { SHORT_STYLES, inStyle, styleOf, type Choice as StyleChoice } from "@/lib/short-styles";
import { SOUND_FX } from "@/lib/sound-fx";
import { GAMES, STREAM_LAYOUTS, GAME_LAYOUTS } from "@/lib/stream-layouts";
import { ownLook } from "@/lib/text-styles";
import { settled } from "@/utils/signal";

import { Card, Cards, Choice, Colors, MoreButton, PartCard, Section, Tiles, type NamedPart } from "./auto-edit-controls";
import { AutoEditPreview, EditedTile, type PreviewVideo } from "./auto-edit-preview";
import { CaptionTemplateLook, captionLoopSeconds, captionStillSeconds } from "./caption-template-look";
import { KillHitTile, OpeningTile, PlainTile } from "./shot-tile";
import { LightGround, TextStyleLook, isBlack } from "./text-style-look";

import type { KillfeedAnimation } from "@/engine/killfeed";
import type { ClipPicture } from "@/components/clips/clip-canvas";
import type { Shots } from "@/engine/own-shots";
import type { StreamLayout } from "@/lib/stream-layouts";
import type { shortHas } from "./short-steps";

export type AutoEditAsk = {
  offer: readonly ShortPart[];
  /** Offered, but only with an account. */
  locked?: readonly ShortPart[];
  valorant?: boolean;
  /** How its captions look, or would without a pick. */
  wears?: CaptionTemplate;
  /** What it has already: kept as it is unless something else is picked, and taken away when its part is switched off. */
  has?: ReturnType<typeof shortHas>;
  video: PreviewVideo;
};

type TabId = "style" | "video" | "hook" | "captions" | "kills";
const TABS: { id: TabId; label: string; icon: Component<{ class?: string }> }[] = [
  { id: "style", label: msg("Style"), icon: PaletteIcon },
  { id: "video", label: msg("Video"), icon: LayoutIcon },
  { id: "hook", label: msg("Hook"), icon: TypeIcon },
  { id: "captions", label: msg("Captions"), icon: CaptionsIcon },
  { id: "kills", label: msg("Kills"), icon: CrosshairIcon },
];

/** Worth a first look; the rest are under All. */
const FIRST_TITLES = ["streamer", "heavy", "italic", "yellow-caps", "white-box", "comic"];
const FIRST_OPENINGS = ["focus", "swoosh", "cleanPunch", "flash", "shockwave", "riser"];
const FIRST_SOUNDS = ["boom", "pipe", "bonk", "fahhh", "airHorn"];
const firstOnes = <T extends { id: string }>(all: readonly T[], ids: readonly string[]) => [...ids.flatMap((id) => all.find((item) => item.id === id) ?? []), ...all.filter(({ id }) => !ids.includes(id))];

type Size = "small" | "medium" | "large";
const SIZES: { id: Size; label: string }[] = [
  { id: "small", label: msg("Small") },
  { id: "medium", label: msg("Medium") },
  { id: "large", label: msg("Large") },
];
const SIZE: Record<Size, number> = { small: 0.8, medium: 1, large: 1.2 };
const sizeOf = (picked: string | undefined): Size => SIZES.find(({ id }) => id === picked)?.id ?? "medium";

const WORDS = [...["1", "2", "3", "4"].map((id) => ({ id, label: id })), { id: "auto", label: msg("Auto") }];
const PACES: { id: ShortPace | "off"; label: string }[] = [
  { id: "off", label: msg("Off") },
  { id: "light", label: msg("Gentle") },
  { id: "normal", label: msg("Normal") },
  { id: "tight", label: msg("Strong") },
];
const HITS: { id: KillHit | "none"; label: string }[] = [
  { id: "zoom", label: msg("Zoom and glow") },
  { id: "glow", label: msg("Glow") },
  { id: "flash", label: msg("Flash") },
  { id: "none", label: msg("None") },
];
const KILL_MOTIONS: { id: KillfeedAnimation; label: string }[] = [
  { id: "slide", label: msg("Slide") },
  { id: "fade", label: msg("Fade") },
  { id: "none", label: msg("None") },
];
const KILL_NAMES: { id: KillNames; label: string }[] = [
  { id: "players", label: msg("Players") },
  { id: "agents", label: msg("Agents") },
];
const NONE = { id: "" as const, label: msg("None") };
const TAGS: { id: TalkerTag | ""; label: string }[] = [NONE, { id: "name", label: msg("Name") }, { id: "picture", label: msg("With picture") }];
const ONLY_LAYOUT = Object.fromEntries(SHORT_PARTS.map((part) => [part, part === "layout"])) as ShortParts;
const MOST_TITLE = 80;
const TITLE_COLOR = "#FAE80C";

type Style<T> = { id: string; name: string; wear: T };

const captionChoices = (): Style<CaptionTemplate>[] => {
  const ready = [...new Set([...captionTemplatesFor("popular"), ...captionTemplatesFor("all")])];
  return [...ready.map((wear) => ({ id: editorCaptionStyle(wear), name: captionStyleName(wear), wear })), ...myTextStyles().map((row) => ({ id: OWN_PICK + row.id, name: ownStyleName(row), wear: ownCaptionTemplate(row) }))];
};
const titleChoices = (): Style<TitleLook>[] => [
  ...firstOnes(HOOK_LOOKS.map(({ look, label }) => ({ id: look as string, name: t(label), wear: { look } })), FIRST_TITLES),
  ...myTextStyles().map((row) => ({ id: OWN_PICK + row.id, name: ownStyleName(row), wear: { own: row.style } })),
];

export function AutoEditDialog(props: { ask: AutoEditAsk | null; onGo(parts: ShortParts, looks: ShortLooks): void; onClose(): void }) {
  const world = useWorld();
  // Still filled in as it fades out.
  const [ask, setAsk] = createSignal<AutoEditAsk | null>(null);
  const [parts, setParts] = createSignal<ShortParts>(USUAL_PARTS);
  /** Picked here, or for the last video. */
  const [picks, setPicks] = createSignal<StylePicks>({});
  const [layout, setLayout] = createSignal<string>();
  const [text, setText] = createSignal("");
  const [tab, setTab] = createSignal<TabId>("style");
  const [open, setOpen] = createSignal<Record<string, boolean>>({});
  /** Something was picked for this video. */
  const [touched, setTouched] = createSignal(false);
  const [own, setOwn] = createSignal<StyleChoice | null>(null);
  const [shown, setShown] = createSignal<{ part: ShortPart } | null>(null);
  let page: HTMLDivElement | undefined;

  /** Parts that start some way for this video, whatever was chosen for the last. */
  const given = (next: AutoEditAsk): Partial<ShortParts> => {
    const { captions, title, opening, hookSounds } = next.has ?? {};
    return { ...(captions ? { captions: true } : {}), ...(title ? { title: true } : {}), ...(opening ? { opening: true } : hookSounds ? { opening: false } : {}) };
  };
  /** Someone worked on how it looks already, so it starts out kept that way. */
  const finished = (next: AutoEditAsk) => !!(next.has?.title || next.has?.opening || next.has?.hookSounds || next.has?.grade);
  createEffect(
    on(
      () => props.ask,
      (next) => {
        if (!next) return stopEffects();
        setShown(null);
        setOpen({});
        setTab("style");
        setTouched(false);
        setOwn(ownStyle());
        setText(next.has?.title?.text ?? "");
        setLayout(undefined);
        setPicks(finished(next) ? {} : lastStyles());
        // A part there's no choice about here mustn't read as one that was switched off.
        const last = finished(next) ? USUAL_PARTS : lastParts();
        setParts({ ...USUAL_PARTS, ...Object.fromEntries(next.offer.filter((part) => !next.locked?.includes(part)).map((part) => [part, last[part]])), ...given(next) });
        setAsk(next);
      },
    ),
  );
  onCleanup(stopEffects);

  const offered = (part: ShortPart) => !!ask()?.offer.includes(part);
  const locked = (part: ShortPart) => !!ask()?.locked?.includes(part);
  const possible = (part: ShortPart): boolean => !locked(part) && (!PART_NEEDS[part] || isOn(PART_NEEDS[part]!));
  const isOn = (part: ShortPart): boolean => parts()[part] && possible(part);
  const chosen = () => chosenParts(parts(), ask()?.offer ?? [], ask()?.locked ?? []);
  const any = () => !!ask()?.offer.some(isOn) || !!layout() || !!picks().grade;

  const show = (part: ShortPart) => setShown({ part });
  /** The ready style it's in, or none once something in it was changed. */
  const style = createMemo(() => {
    const now = { picks: picks(), parts: parts() };
    // A title with sounds of its own starts out without an opening.
    return styleOf(now) ?? (ask()?.has?.hookSounds && !touched() ? styleOf(now, ["opening"]) : undefined);
  });
  const change = (next: { picks?: StylePicks; parts?: Partial<ShortParts> }) => {
    batch(() => {
      setTouched(true);
      if (next.picks) setPicks((now) => ({ ...now, ...next.picks }));
      if (next.parts) setParts((now) => ({ ...now, ...next.parts }));
    });
    if (!style()) setOwn({ picks: picks(), parts: parts() });
  };
  const turn = (part: ShortPart, to: boolean) => {
    change({ parts: { [part]: to } });
    show(part);
  };
  const pick = (part: ShortPart, picks: StylePicks, parts?: Partial<ShortParts>) => {
    change({ picks, parts });
    show(part);
  };
  const wear = (next: StyleChoice) => {
    batch(() => {
      setTouched(true);
      setPicks(next.picks);
      setParts(next.parts);
    });
    show("title");
  };

  // One picked before may have been deleted since.
  const picked = <T extends { id: string }>(all: readonly T[], id: string | undefined) => all.find((item) => item.id === id);

  const wornCaptions = createMemo((): Style<CaptionTemplate> | null => {
    const wear = ask()?.wears;
    if (!wear) return null;
    const own = myTextStyles().find((row) => ownCaptionTemplate(row).look === wear.look);
    const ready = captionTemplateOf(wear.look, wear.preset);
    return { id: own ? OWN_PICK + own.id : ready ? editorCaptionStyle(ready) : "worn", name: own ? ownStyleName(own) : ready ? captionStyleName(ready) : t("Your style"), wear };
  });
  const captionStyles = createMemo(() => {
    const all = captionChoices();
    return wornCaptions()?.id === "worn" ? [wornCaptions()!, ...all] : all;
  });
  const caption = (from = picks()) => picked(captionStyles(), from.captions) ?? wornCaptions() ?? captionStyles()[0]!;
  /** The one colour of its own a style's motion has; a look brings the others itself. */
  const captionSlot = (from = picks()) => {
    const { look, preset } = caption(from).wear;
    const { slots } = CAPTION_PRESET_OPTIONS.find(({ name }) => name === preset) ?? { slots: [] };
    return slots.length === 1 && !(look && preset === "pop") ? slots[0]! : null;
  };
  const captionColor = () => picks().captionColor ?? caption().wear.colors?.[0] ?? hex(captionSlot()?.defaultColor ?? 0xffffff);
  const captionWear = (from = picks()) => (captionSlot(from) && from.captionColor ? { ...caption(from).wear, colors: [from.captionColor] } : caption(from).wear);

  const titleStyles = createMemo(titleChoices);
  const usualTitle = createMemo(() => titleStyle(templateForNewClips()?.hook));
  const title = (from = picks()) => picked(titleStyles(), from.title ?? ask()?.has?.title?.style) ?? picked(titleStyles(), usualTitle().own ? ownPickOf(usualTitle().own!) : hookLookOf({ ...usualTitle(), text: "" })) ?? titleStyles()[0]!;
  const titleMotion = (from = picks()): HookMotion => picked(HOOK_MOTIONS, from.titleMotion)?.id ?? ask()?.has?.title?.motion ?? hookMotionOf({ ...usualTitle(), text: "" });

  const titleColor = (from = picks()) => from.titleColor ?? ask()?.has?.title?.color;
  const titleSize = (from = picks()) => (from.titleSize ? HOOK_SIZE * SIZE[sizeOf(from.titleSize)] : ask()?.has?.title?.size);
  const titleSizeId = (): Size => {
    const now = (titleSize() ?? HOOK_SIZE) / HOOK_SIZE;
    return SIZES.reduce((best, { id }) => (Math.abs(SIZE[id] - now) < Math.abs(SIZE[best] - now) ? id : best), "medium" as Size);
  };

  const layouts = createMemo(() => {
    const game = ask()?.valorant ? GAMES.find(({ id }) => id === "valorant") : undefined;
    return [...STREAM_LAYOUTS, ...GAME_LAYOUTS.filter(({ id }) => game && id.startsWith(`${game.id}-`))];
  });
  const [found] = createResource(() => ask()?.video.found, (look) => look.catch(() => null));
  const layoutNow = () => layout() ?? ask()?.video.drawn?.id ?? settled(found)?.layout;
  const canLayOut = () => offered("layout") || (!!ask()?.video.drawn && ask()!.video.source.width > ask()!.video.source.height);

  const openings = firstOnes(HOOK_CAMERAS, FIRST_OPENINGS);
  const opening = (from = picks()) => (parts().opening ? (picked(HOOK_CAMERAS, from.opening)?.id ?? picked(HOOK_CAMERAS, ask()?.has?.opening)?.id ?? "focus") : "");
  const pace = () => picked(PACES, picks().pace)?.id ?? "normal";
  const hit = (from = picks()) => (isOn("zoom") ? (picked(HITS, from.hit)?.id ?? "zoom") : "none");
  // A riser builds up to a moment, so it would end well after the kill.
  const sounds = [NONE, ...firstOnes(SOUND_FX, FIRST_SOUNDS).filter(({ id }) => id !== "riser")];
  const sound = () => picked(sounds, picks().killSound)?.id ?? "";
  const tag = (from = picks()) => picked(TAGS, from.tag)?.id || undefined;
  const gradeLook = (from = picks()) => from.grade ?? ask()?.has?.grade?.look ?? "";
  const grade = (from = picks()) => {
    const look = picked(LOOK_OPTIONS, gradeLook(from))?.id;
    return from.grade === undefined ? ask()?.has?.grade : look ? { look, lookAmount: 100 } : {};
  };

  /** Everything as it's shown here. */
  const looksOf = (from: StylePicks): ShortLooks => {
    const { captionSize, words, killMotion, killNames, killSize, killShine } = from;
    return {
      layout: layoutNow(),
      grade: grade(from),
      captions: { wear: captionWear(from), words, size: SIZE[sizeOf(captionSize)] },
      title: { ...title(from).wear, text: text(), color: titleColor(from), motion: titleMotion(from), size: titleSize(from) },
      opening: opening(from) || undefined,
      tag: tag(from),
      kills: { hit: (hit(from) === "none" ? "zoom" : hit(from)) as KillHit, motion: picked(KILL_MOTIONS, killMotion)?.id, names: picked(KILL_NAMES, killNames)?.id, size: SIZE[sizeOf(killSize)], shine: !!killShine },
    } as ShortLooks;
  };
  const looks = createMemo(() => looksOf(picks()));
  /** What to change: only what isn't so already, as what a video has stays as it is. */
  const changes = (): ShortLooks => {
    const { has, video } = ask()!;
    const { captions, words, captionSize, captionColor, titleColor: colorPick, titleSize: sizePick, title: titlePick, titleMotion: motionPick, grade: gradePick } = picks();
    const all = looks();
    const retitled = !has?.title || text().trim() !== has.title.text.trim() || !!(titlePick || motionPick || colorPick || sizePick);
    return {
      ...(layout() && layout() !== video.drawn?.id ? { layout: layout() } : {}),
      ...(gradePick === undefined || (!gradePick && !has?.grade) ? {} : { grade: all.grade }),
      ...(pace() === "off" ? {} : { pace: pace() as ShortPace }),
      captions: { ...(picked(captionStyles(), captions) || captionColor ? { wear: captionWear() } : {}), ...(words ? { words } : {}), ...(captionSize && captionSize !== "medium" ? { size: all.captions!.size } : {}) },
      ...(retitled ? { title: all.title } : {}),
      ...(opening() && opening() !== has?.opening ? { opening: all.opening } : {}),
      ...(all.tag ? { tag: all.tag } : {}),
      kills: { ...all.kills, ...(sound() ? { sound: sound() } : {}) },
    };
  };

  const go = () => {
    const now = ask()!;
    const own = new Set<ShortPart>(Object.keys(given(now)) as ShortPart[]);
    if (touched() || !finished(now)) {
      rememberParts(parts(), now.offer.filter((part) => !locked(part) && !own.has(part)));
      rememberStyles(picks());
    }
    if (!style()) rememberOwnStyle({ picks: picks(), parts: parts() });
    props.onGo(chosen(), changes());
  };

  const row = (part: NamedPart) => (
    <Show when={offered(part)}>
      <PartCard part={part} on={isOn(part)} possible={possible(part)} locked={locked(part)} onTurn={(to) => turn(part, to)} />
    </Show>
  );
  const more = (name: string, all: string, fewer: string) => <MoreButton open={!!open()[name]} more={all} fewer={fewer} onOpen={(to) => setOpen((now) => ({ ...now, [name]: to }))} />;
  const moreStyles = (name: string) => more(name, t("All styles"), t("Fewer styles"));
  const tabs = () => TABS.filter(({ id }) => (id === "captions" ? offered("captions") : id === "kills" ? offered("kills") : id === "hook" ? offered("title") || offered("opening") : true));
  const note = (part: ShortPart) => (locked(part) ? t("Needs a free account") : undefined);

  const asset = () => {
    const main = ask() && mainVideo(world);
    const found = main && findGeometryAsset(world, main.video);
    return found?.type === "VIDEO" ? found : undefined;
  };

  const cam = () => ask()?.video.drawn?.crops.facecam ?? settled(found)?.crops.facecam;
  /** Whether a layout can be shown on the video itself: what it has no facecam for would be cut out of the game. */
  const ownPicture = ({ crops }: StreamLayout) => !crops.some(({ id }) => id === "facecam2" || (id === "facecam" && !found.loading && !cam()));

  const stylePage = (_shots: () => Shots | null, still: () => ClipPicture | null) => {
    const tile = (label: string, selected: () => boolean, choice: () => StyleChoice) => (
      <EditedTile
        video={ask()!.video}
        valorant={!!ask()!.valorant}
        parts={chosenParts(choice().parts, ask()!.offer, [])}
        looks={looksOf(choice().picks)}
        picture={still()}
        label={label}
        selected={selected()}
        onClick={() => wear(choice())}
      />
    );
    return (
      <Section title={t("Pick a style")} trailing={<Show when={locked("captions")}><span class="text-xs text-muted-foreground">{t("Captions need a free account")}</span></Show>}>
        <div role="group" aria-label={t("Style")} class="grid grid-cols-5 gap-2">
          <For each={SHORT_STYLES}>{(item) => tile(t(item.label), () => style()?.id === item.id, () => inStyle(item, { picks: picks(), parts: parts() }))}</For>
          <Show
            when={own()}
            fallback={
              <button
                type="button"
                class="flex aspect-[9/16] w-full flex-col items-center justify-center gap-2.5 rounded-md bg-foreground/5 px-3 text-center text-[13px] text-muted-foreground outline-none transition-colors hover:bg-foreground/10 hover:text-foreground focus-ring"
                onClick={() => openTab("captions")}
              >
                <PlusIcon class="size-5" />
                {t("Make your own")}
              </button>
            }
          >
            {tile(t("Your own"), () => !style(), () => own()!)}
          </Show>
        </div>
      </Section>
    );
  };

  const videoPage = (_shots: () => Shots | null, still: () => ClipPicture | null) => (
    <>
      <Show when={canLayOut()}>
        <Section title={t("Layout")} {...(offered("layout") ? { on: isOn("layout"), onTurn: (to: boolean) => turn("layout", to) } : {})} trailing={more("layout", t("All layouts"), t("Fewer layouts"))}>
          <Tiles label={t("Layout")} items={layouts()} picked={layoutNow()} across={6} first={6} all={open().layout} late={settled(found)}>
            {(item) => {
              const choose = () => {
                setLayout(item.id);
                show("layout");
              };
              return (
                <Show when={ownPicture(item)} fallback={<LayoutTile layout={item} label="over" selected={layoutNow() === item.id} onClick={choose} />}>
                  <EditedTile video={ask()!.video} valorant={false} parts={ONLY_LAYOUT} looks={{ layout: item.id, grade: grade() }} picture={still()} label={t(item.label)} selected={layoutNow() === item.id} onClick={choose} />
                </Show>
              );
            }}
          </Tiles>
        </Section>
      </Show>
      <Section title={t("Color")}>
        <Tiles label={t("Color")} items={[NONE, ...LOOK_OPTIONS]} picked={gradeLook()} across={6}>
          {({ id, label }) => <GradeTile over label={t(label)} values={{ ...NEUTRAL_GRADE, look: id, lookAmount: 100 }} asset={asset()} selected={gradeLook() === id} onClick={() => pick("layout", { grade: id })} />}
        </Tiles>
      </Section>
      <Show when={offered("cuts")}>
        <Section title={t("Cuts")}>
          <Show when={!locked("cuts")} fallback={row("cuts")}>
            <Choice
              label={t("Cut quiet parts")}
              class="w-80"
              options={PACES}
              value={isOn("cuts") ? pace() : "off"}
              onChange={(id) => {
                change({ parts: { cuts: id !== "off" }, ...(id !== "off" ? { picks: { pace: id } } : {}) });
              }}
            />
          </Show>
        </Section>
      </Show>
    </>
  );

  const hookPage = (shots: () => Shots | null) => (
    <>
      <Show when={offered("title")}>
        <Section title={t("Hook title")} on={isOn("title")} onTurn={(to) => turn("title", to)} trailing={<Show when={isOn("title")}>{moreStyles("title")}</Show>}>
          <textarea
            class={cx(fieldControlBase, "h-16 resize-none rounded-lg px-3.5 py-2.5 text-sm")}
            maxLength={MOST_TITLE}
            aria-label={t("Hook title")}
            placeholder={ask()?.valorant ? t("Leave empty and it's written from your kills") : t("Type a title")}
            value={text()}
            onInput={(event) => {
              setText(event.currentTarget.value);
              show("title");
            }}
            onKeyDown={(event) => event.key !== "Escape" && event.stopPropagation()}
          />
          <Tiles label={t("Style")} items={titleStyles()} picked={title().id} across={5} named first={5} all={open().title}>
            {(style) => {
              const sample = <TitleSample look={style.wear.own ? ownLook(style.wear.own) : getTextLook(style.wear.look)!} />;
              return (
                <PresetTile label={style.name} aspect="16 / 9" selected={title().id === style.id} onClick={() => pick("title", { title: style.id })}>
                  {() => sample}
                </PresetTile>
              );
            }}
          </Tiles>
          <Choice label={t("Comes in")} class="w-[26rem]" options={HOOK_MOTIONS} value={titleMotion()} onChange={(id) => pick("title", { titleMotion: id })} />
          <Cards>
            <Choice label={t("Size")} options={SIZES} value={titleSizeId()} onChange={(id) => pick("title", { titleSize: id })} />
          </Cards>
          <Colors label={t("Highlight color")} value={titleColor() ?? TITLE_COLOR} yellow={TITLE_COLOR} onChange={(color) => pick("title", { titleColor: color })} />
        </Section>
      </Show>
      <Section title={t("Opening")} trailing={more("opening", t("All openings"), t("Fewer openings"))}>
        <Tiles label={t("Opening")} items={[NONE, ...openings]} picked={opening()} across={6} first={6} all={open().opening}>
          {(item) => {
            const choose = () => pick("opening", item.id ? { opening: item.id } : {}, { opening: !!item.id });
            return (
              <Show when={"layer" in item && item} fallback={<PlainTile shots={shots()} label={t(item.label)} selected={!opening()} onClick={choose} />}>
                {(camera) => <OpeningTile camera={camera()} shots={shots()} selected={opening() === item.id} onClick={choose} />}
              </Show>
            );
          }}
        </Tiles>
      </Section>
    </>
  );

  const captionsPage = () => (
    <Section title={t("Captions")} note={note("captions")} locked={locked("captions")} on={isOn("captions")} onTurn={(to) => turn("captions", to)} trailing={<Show when={isOn("captions")}>{moreStyles("captions")}</Show>}>
      <Tiles label={t("Style")} items={captionStyles()} picked={caption().id} across={5} named first={15} all={open().captions}>
        {(style) => (
          <PresetTile label={style.name} aspect="16 / 9" selected={caption().id === style.id} onClick={() => pick("captions", { captions: style.id, captionColor: undefined })}>
            {(playing) => <CaptionSample template={style.wear} playing={playing} />}
          </PresetTile>
        )}
      </Tiles>
      <Show when={captionSlot()}>{(slot) => <Colors label={t(slot().label)} value={captionColor()} onChange={(color) => pick("captions", { captionColor: color })} />}</Show>
      <Cards>
        <Choice label={t("Words at once")} options={WORDS} value={picks().words ? String(picks().words) : "auto"} onChange={(id) => pick("captions", { words: Number(id) || undefined })} />
        <Choice label={t("Size")} options={SIZES} value={sizeOf(picks().captionSize)} onChange={(id) => pick("captions", { captionSize: id })} />
        {row("shake")}
        <Show when={offered("teammates")}>
          <Choice label={t("Teammate names")} class="w-60" options={TAGS} value={(isOn("teammates") && tag()) || ""} onChange={(id) => pick("teammates", { tag: id || undefined }, { teammates: !!id })} />
        </Show>
      </Cards>
    </Section>
  );

  const killsPage = (shots: () => Shots | null) => (
    <>
      <Section title={t("Killfeed")} on={isOn("kills")} onTurn={(to) => turn("kills", to)}>
        <Cards>
          <Choice label={t("Comes in")} options={KILL_MOTIONS} value={picked(KILL_MOTIONS, picks().killMotion)?.id ?? "slide"} onChange={(id) => pick("kills", { killMotion: id })} />
          <Choice label={t("Names")} options={KILL_NAMES} value={picked(KILL_NAMES, picks().killNames)?.id ?? "players"} onChange={(id) => pick("kills", { killNames: id })} />
          <Choice label={t("Size")} options={SIZES} value={sizeOf(picks().killSize)} onChange={(id) => pick("kills", { killSize: id })} />
          <Card>
            <div class="flex-1">
              <SwitchRow label={t({ message: "Shine", context: "a light that sweeps across" })} checked={!!picks().killShine} onChange={(to) => pick("kills", { killShine: to ? "on" : "" })} />
            </div>
          </Card>
        </Cards>
      </Section>
      <Section title={t("On each kill")}>
        <div class={cx("transition-opacity", !isOn("kills") && "opacity-40")} inert={!isOn("kills") || undefined}>
          <Tiles label={t("On each kill")} items={HITS} picked={hit()} across={4}>
            {({ id, label }) => {
              const choose = () => pick("zoom", id === "none" ? {} : { hit: id }, { zoom: id !== "none" });
              return id === "none" ? <PlainTile aspect="4 / 3" shots={shots()} label={t(label)} selected={hit() === id} onClick={choose} /> : <KillHitTile aspect="4 / 3" hit={id} shots={shots()} label={t(label)} selected={hit() === id} onClick={choose} />;
            }}
          </Tiles>
        </div>
      </Section>
      <Section title={t("Sound on each kill")}>
        <div class={cx("transition-opacity", !isOn("kills") && "opacity-40")} inert={!isOn("kills") || undefined}>
          <Tiles label={t("Sound on each kill")} items={sounds} picked={sound()} across={4}>
            {({ id, label }) => (
              <button
                type="button"
                aria-pressed={sound() === id}
                class={cx(
                  "flex h-10 min-w-0 items-center gap-2.5 rounded-lg px-3 text-xs outline-none transition-colors focus-ring",
                  sound() === id ? "bg-foreground/10 text-foreground inset-ring-2 inset-ring-primary" : "bg-foreground/5 text-muted-foreground hover:bg-foreground/10 hover:text-foreground",
                )}
                onClick={() => {
                  change({ picks: { killSound: id } });
                  if (id) tryEffect(id);
                  else stopEffects();
                }}
              >
                <Show when={id} fallback={<VolumeOffIcon class="size-3.5 shrink-0" />}>
                  <PlayIcon class="size-3.5 shrink-0 fill-current" stroke-width={0} />
                </Show>
                <span class="truncate">{t(label)}</span>
              </button>
            )}
          </Tiles>
        </div>
      </Section>
    </>
  );
  const PAGES = { style: stylePage, video: videoPage, hook: hookPage, captions: captionsPage, kills: killsPage };
  // The frames are only looked for while the window is open.
  const Page = (page: { id: TabId }) => {
    const shots = useOwnShots();
    return PAGES[page.id](shots, createMemo(() => stillOf(shots())));
  };
  const openTab = (id: TabId) => {
    setTab(id);
    page?.scrollTo(0, 0);
  };

  return (
    <Dialog open={!!props.ask} onOpenChange={(open) => !open && props.onClose()}>
      <DialogPortal>
        <DialogContent
          class="flex h-[856px] max-h-[calc(100dvh-2rem)] w-[min(1240px,calc(100%-2rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-none"
          onOpenAutoFocus={(event: Event) => event.preventDefault()}
        >
          <div class="flex h-13 shrink-0 items-center border-b border-border px-6">
            <DialogTitle class="text-[15px] font-semibold">{t("Auto-edit")}</DialogTitle>
          </div>
          <div class="flex min-h-0 flex-1">
            <Show when={ask()} keyed>
              {(_) => (
                <div class="flex min-h-0 min-w-0 flex-1 flex-col">
                  <div class="shrink-0 px-6 pt-5">
                    <div role="tablist" aria-label={t("Auto-edit")} class="grid auto-cols-fr grid-flow-col gap-1 rounded-lg bg-foreground/5 p-1">
                      <For each={tabs()}>
                        {({ id, label, icon: Icon }) => (
                          <button
                            type="button"
                            role="tab"
                            aria-selected={tab() === id}
                            class={cx("flex h-8 min-w-0 items-center justify-center gap-2 rounded-md px-2 text-[13px] font-medium outline-none transition-colors focus-ring", tab() === id ? "bg-foreground/10 text-foreground" : "text-muted-foreground hover:text-foreground")}
                            onClick={() => openTab(id)}
                          >
                            <Icon class="size-4 shrink-0" />
                            <span class="truncate">{t(label)}</span>
                          </button>
                        )}
                      </For>
                    </div>
                  </div>
                  <div ref={page} role="tabpanel" class="flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto px-6 pt-6 pb-6">
                    <Show when={tab()} keyed>
                      {(id) => <Page id={id} />}
                    </Show>
                  </div>
                </div>
              )}
            </Show>
            <Show when={ask()?.video} keyed>
              {(video) => (
                <div class="grid w-[396px] shrink-0 place-items-center border-l border-border bg-black/4 py-5 max-lg:w-[320px] max-md:hidden dark:bg-black/25">
                  <AutoEditPreview video={video} valorant={ask()!.offer.includes("kills")} parts={chosen()} looks={looks()} shown={shown()} />
                </div>
              )}
            </Show>
          </div>
          <div class="flex h-16 shrink-0 items-center gap-1 border-t border-border px-6">
            <Button variant="ghost" class="-ml-3 h-9 px-3 text-muted-foreground hover:text-foreground" onClick={() => props.onClose()}>
              {t("Cancel")}
            </Button>
            <Button class="ml-auto h-9 min-w-44 gap-1.5 px-5" disabled={!any()} onClick={go}>
              <ZapIcon class="size-3.5 fill-current" stroke-width={2} />
              {t("Auto-edit")}
            </Button>
          </div>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

/** The video's own moment that the tiles are drawn on. */
function stillOf(shots: Shots | null): ClipPicture | null {
  if (!shots) return null;
  const { width, height } = shots.first.picture as ImageBitmap;
  const canvas = Object.assign(document.createElement("canvas"), { width, height, videoWidth: width, videoHeight: height });
  canvas.getContext("2d")!.drawImage(shots.first.picture, 0, 0);
  return canvas;
}

const hex = (color: number) => `#${color.toString(16).padStart(6, "0").toUpperCase()}`;

function CaptionSample(props: { template: CaptionTemplate; playing: boolean }) {
  const words = t("Pick a style").split(/\s+/).filter(Boolean);
  const time = usePreviewClock(() => props.playing, { loop: captionLoopSeconds(words.length), still: captionStillSeconds(words.length) });
  return <CaptionTemplateLook template={props.template} words={words} time={time} />;
}

function TitleSample(props: { look: TextLook }) {
  return (
    <>
      <LightGround when={isBlack(props.look.box)} />
      <TextStyleLook style={{ ...props.look, name: "", sample: msg("Wait for it") }} />
    </>
  );
}
