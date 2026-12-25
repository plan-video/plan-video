/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createRoot, createSignal, type Component, type JSX } from "solid-js";
import { createStore } from "solid-js/store";
import { toast } from "somoto";
import { useWorld } from "@plan.video/koota-solid";

import { Icon } from "@/components/ui/icon";
import { comesInOneByOne, insertChat, type ChatDrag } from "@/engine/live-chat";
import type { KillfeedAnimation } from "@/engine/killfeed";
import { badgeChoices, blankLine, canReply, countFields, flagFields, hasAvatar, lookInfo, nameColors, renderChat, repliesText, type ChatBackground, type ChatLine, type ChatLook, type ChatPicture, type ChatSettings, type ChatTheme } from "@/lib/chat-art";
import { msg, t } from "@/lib/i18n";
import { createFeed, MAX_FEED_ENTRIES, plain } from "@/lib/killfeed-feed";
import { chatBadge, shrinkPicture } from "@/lib/live-chat";

import { AddButton, MoreOptions, Row, Section, Segmented, Toggle, ToggleGrid } from "./extension-ui";

export const CHAT_DRAG_TYPE = "application/x-plan-chat";

const THEMES: { id: ChatTheme; label: string }[] = [
  { id: "dark", label: msg("Dark") },
  { id: "light", label: msg("Light") },
];

const BACKGROUNDS: { id: ChatBackground; label: string }[] = [
  { id: "bubbles", label: msg("Bubble") },
  { id: "box", label: msg("Chat box") },
  { id: "none", label: msg("None") },
];

const WIDTHS = [
  { id: "narrow", label: msg("Narrow"), share: 0.8 },
  { id: "normal", label: msg("Normal"), share: 1 },
  { id: "wide", label: msg("Wide"), share: 1.35 },
];

const ANIMATIONS: { id: KillfeedAnimation; label: string }[] = [
  { id: "none", label: msg("None") },
  { id: "slide", label: msg("Slide") },
  { id: "fade", label: msg("Fade") },
];

const FIELD = "w-full rounded-md bg-input px-2.5 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:ring-1 focus:ring-ring";

/** Light and dark messages both stand out on it. */
const STAGE = "#4A4B50";

const sampleLine = () =>
  blankLine({ name: "nightowl", handle: "nightowl", text: t("NO WAY he actually hit that 😭"), badges: ["subscriber", "member", "level-24"], time: "5h", likes: "12K", replies: "48", reposts: "310", views: "96K" });

type Options = { theme: ChatTheme; background: ChatBackground; width: string; animation: KillfeedAnimation };

/** Shared by every look and kept across tabs, so the same words can be tried as another app's. */
function createChat() {
  const [options, setOptions] = createStore<Options>({ theme: "dark", background: "bubbles", width: "normal", animation: "slide" });
  /** Badges you added, as data URLs. */
  const [ownBadges, setOwnBadges] = createSignal<string[]>([]);
  return { feed: createFeed<ChatLine>(sampleLine()), options, setOptions, ownBadges, setOwnBadges };
}

let made: ReturnType<typeof createChat> | undefined;
const sharedChat = () => (made ??= createRoot(createChat));

function ChatMaker(props: { look: ChatLook }) {
  const world = useWorld();
  const { feed, options, setOptions, ownBadges, setOwnBadges } = sharedChat();
  const { spec, set: setSpec } = feed;
  const [adding, setAdding] = createSignal(false);
  let words!: HTMLTextAreaElement;

  const look = () => props.look;
  const info = () => lookInfo(look());
  const comments = () => info().kind === "comments";
  const several = () => feed.entries().length > 1;
  const replying = () => feed.selected() > 0 && canReply(look()) && spec().reply;

  const settings = (): ChatSettings => {
    const { themes, backgrounds, width } = info();
    return {
      look: look(),
      theme: themes.includes(options.theme) ? options.theme : themes[0]!,
      background: backgrounds.includes(options.background) ? options.background : (backgrounds[0] ?? "box"),
      width: Math.round(width * WIDTHS.find((choice) => choice.id === options.width)!.share),
    };
  };
  const chat = (): ChatDrag => ({ lines: plain(feed.entries()), settings: settings(), animation: options.animation });

  const add = async () => {
    setAdding(true);
    try {
      const placed = await insertChat(world, chat());
      if (!placed.length) toast(t("Open a project first."));
    } catch (error) {
      toast.error(t("Could not add the chat message"), { description: (error as Error).message });
    } finally {
      setAdding(false);
    }
  };

  const addLine = () => {
    const colors = nameColors(look());
    feed.add((line) => Object.assign(line, blankLine({ name: "viewer", handle: "viewer", color: colors[(colors.indexOf(line.color) + 1) % colors.length] ?? line.color, time: line.time })));
    words.focus();
  };
  const pick = (index: number) => {
    feed.select(index);
    words.focus();
  };

  const withPicture = async (file: File, use: (url: string) => void) => {
    try {
      use(await shrinkPicture(file));
    } catch (error) {
      toast.error(t("Could not add that picture"), { description: (error as Error).message });
    }
  };

  function Stage() {
    const [picture, setPicture] = createSignal<ChatPicture>();
    let scroller!: HTMLDivElement;
    let version = 0;
    createEffect(() => {
      const { lines, settings } = chat();
      const mine = ++version;
      renderChat(lines, settings, Math.min(Math.max(window.devicePixelRatio || 1, 2), 3))
        .then((drawn) => {
          if (mine !== version) return;
          drawn.canvas.className = "pointer-events-none block h-auto w-full";
          drawn.canvas.setAttribute("role", "img");
          drawn.canvas.setAttribute("aria-label", t("Chat preview"));
          setPicture(drawn);
        })
        .catch((error: unknown) => console.error("[chat maker]", error));
    });
    createEffect(() => {
      const row = picture()?.rows[feed.selected()];
      if (row) scroller.scrollTop = ((row.top + row.height / 2) / picture()!.height) * scroller.scrollHeight - scroller.clientHeight / 2;
    });

    return (
      <div class="sticky top-0 z-10 bg-background px-3 pb-3 pt-3">
        <div
          draggable={true}
          onDragStart={(event) => {
            event.dataTransfer?.setData(CHAT_DRAG_TYPE, JSON.stringify(chat()));
            if (event.dataTransfer) event.dataTransfer.effectAllowed = "copy";
          }}
          class="group relative cursor-grab overflow-hidden rounded-md active:cursor-grabbing"
          style={{ background: STAGE }}
        >
          <div ref={scroller} class="flex max-h-44 min-h-24 overflow-y-auto p-3">
            <Show when={picture()}>
              {(drawn) => (
                <div class="relative m-auto max-w-full" style={{ width: `${drawn().width}px` }}>
                  {drawn().canvas}
                  <Show when={several()}>
                    <For each={drawn().rows}>
                      {(row, index) => (
                        <button
                          type="button"
                          tabIndex={-1}
                          aria-label={t("Message {n}", { n: index() + 1 })}
                          class="absolute left-0 rounded-[4px] outline-2 outline-offset-1"
                          classList={{ "outline-primary": index() === feed.selected(), "outline-transparent hover:outline-primary/50": index() !== feed.selected() }}
                          style={{ top: `${(row.top / drawn().height) * 100}%`, height: `${(row.height / drawn().height) * 100}%`, width: `${(row.width / drawn().width) * 100}%` }}
                          onClick={() => pick(index())}
                        />
                      )}
                    </For>
                  </Show>
                </div>
              )}
            </Show>
          </div>
          <span class="pointer-events-none absolute bottom-1.5 right-2 flex items-center gap-0.5 rounded-sm bg-black/60 px-1.5 py-px text-[10px] text-white/70 opacity-0 transition-opacity group-hover:opacity-100">
            <Icon name="move-small" class="size-3.5" />
            {t("Drag onto the video")}
          </span>
        </div>
      </div>
    );
  }

  function Lines() {
    const picked = (index: number) => index === feed.selected();
    return (
      <Section
        label={comments() ? t("Comments") : t("Messages")}
        action={
          <Show when={several()}>
            <button
              type="button"
              title={t("Remove message {n}", { n: feed.selected() + 1 })}
              class="flex h-5 items-center gap-0.5 rounded-sm pr-1 text-xs text-muted-foreground transition-colors hover:text-foreground focus-ring"
              onClick={() => feed.remove()}
            >
              <Icon name="close-remove-small" class="size-4" />
              {t("Remove")}
            </button>
          </Show>
        }
      >
        <div role="radiogroup" aria-label={t("Messages")} class="grid gap-1" style={{ "grid-template-columns": `repeat(${MAX_FEED_ENTRIES}, minmax(0, 1fr))` }}>
          <For each={feed.entries()}>
            {(_, index) => (
              <button
                type="button"
                role="radio"
                aria-checked={picked(index())}
                aria-label={t("Message {n}", { n: index() + 1 })}
                class="h-7 rounded-md text-xs tabular-nums transition-colors focus-ring"
                classList={{
                  "bg-secondary-hover font-450 text-foreground": picked(index()),
                  "bg-accent text-muted-foreground hover:text-foreground": !picked(index()),
                }}
                onClick={() => feed.select(index())}
              >
                {index() + 1}
              </button>
            )}
          </For>
          <Show when={feed.entries().length < MAX_FEED_ENTRIES}>
            <button
              type="button"
              aria-label={t("Add a message")}
              title={t("Add a message")}
              class="grid h-7 place-items-center rounded-md bg-accent text-muted-foreground transition-colors hover:text-foreground focus-ring"
              onClick={addLine}
            >
              <Icon name="plus-add" />
            </button>
          </Show>
        </div>
        <textarea
          ref={words}
          value={spec().text}
          placeholder={t("Say something")}
          aria-label={comments() ? t("Comment") : t("Message")}
          rows={2}
          maxLength={600}
          onInput={(event) => setSpec("text", event.currentTarget.value)}
          onKeyDown={(event) => event.stopPropagation()}
          class={`min-h-14 resize-y py-2 ${FIELD}`}
        />
        <Show when={canReply(look()) && feed.selected() > 0}>
          <Toggle label={t("Reply to the one above")} on={spec().reply} onChange={(on) => setSpec("reply", on)} />
        </Show>
      </Section>
    );
  }

  function Swatches() {
    const custom = () => !nameColors(look()).includes(spec().color);
    return (
      <div class="flex flex-wrap gap-1" role="radiogroup" aria-label={t("Name color")}>
        <For each={nameColors(look())}>
          {(color) => (
            <button
              type="button"
              role="radio"
              aria-checked={spec().color === color}
              aria-label={color}
              title={color}
              class="grid size-6 place-items-center rounded-full border transition-colors focus-ring"
              classList={{
                "border-foreground": spec().color === color,
                "border-transparent hover:border-border-input": spec().color !== color,
              }}
              onClick={() => setSpec("color", color)}
            >
              <span class="size-4 rounded-full border border-black/10 dark:border-white/15" style={{ background: color }} />
            </button>
          )}
        </For>
        <label
          title={t("Any color")}
          class="relative grid size-6 cursor-pointer place-items-center rounded-full border transition-colors focus-within:ring-1 focus-within:ring-ring"
          classList={{ "border-foreground": custom(), "border-transparent hover:border-border-input": !custom() }}
        >
          <span
            class="size-4 rounded-full border border-black/10 dark:border-white/15"
            style={{ background: custom() ? spec().color : "conic-gradient(#FF0000, #FFFF00, #00FF00, #00FFFF, #0000FF, #FF00FF, #FF0000)" }}
          />
          <input
            type="color"
            aria-label={t("Any color")}
            value={spec().color}
            onInput={(event) => setSpec("color", event.currentTarget.value.toUpperCase())}
            class="absolute inset-0 size-full cursor-pointer opacity-0"
          />
        </label>
      </div>
    );
  }

  function AvatarButton() {
    let input!: HTMLInputElement;
    return (
      <span class="relative -ml-1 flex shrink-0 items-center">
        <button
          type="button"
          title={spec().avatar ? t("Change profile picture") : t("Add a profile picture")}
          aria-label={spec().avatar ? t("Change profile picture") : t("Add a profile picture")}
          class="grid size-6 place-items-center overflow-hidden rounded-full bg-[#8A8B91] focus-ring"
          onClick={(event) => {
            event.preventDefault();
            input.click();
          }}
        >
          <Show when={spec().avatar} fallback={<Icon name="plus-add" class="size-3.5 text-white" />}>
            {(url) => <img src={url()} alt="" draggable={false} class="size-full object-cover" />}
          </Show>
        </button>
        <Show when={spec().avatar}>
          <button
            type="button"
            title={t("Remove profile picture")}
            aria-label={t("Remove profile picture")}
            class="absolute -right-1 -top-1 grid size-3.5 place-items-center rounded-full bg-foreground text-background focus-ring"
            onClick={(event) => {
              event.preventDefault();
              setSpec("avatar", undefined);
            }}
          >
            <Icon name="close-remove-small" class="size-3" />
          </button>
        </Show>
        <input
          ref={input}
          type="file"
          accept="image/*"
          class="hidden"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void withPicture(file, (url) => setSpec("avatar", url));
          }}
        />
      </span>
    );
  }

  function Badges() {
    let input!: HTMLInputElement;
    const choices = () => badgeChoices(look(), settings().theme);
    /** Discord's app tag is all it shows by a name. */
    const own = () => (look() === "discord" ? [] : ownBadges());

    // In the grid's order, the way the apps line them up; another app's stay for when you go back to it.
    const toggle = (id: string) => {
      const current = spec().badges;
      const grid = [...choices().map((badge) => badge.id), ...own()];
      setSpec("badges", [...grid.filter((item) => (item === id ? !current.includes(id) : current.includes(item))), ...current.filter((item) => !grid.includes(item))]);
    };
    const remove = (url: string) => {
      feed.updateAll((line) => {
        line.badges = line.badges.filter((badge) => badge !== url);
      });
      setOwnBadges((current) => current.filter((badge) => badge !== url));
    };

    function Badge(badge: { id: string; label: string; children: JSX.Element }) {
      const on = () => spec().badges.includes(badge.id);
      return (
        <button
          type="button"
          aria-pressed={on()}
          title={badge.label}
          aria-label={badge.label}
          class="grid aspect-square w-full place-items-center rounded-md border px-1 transition-colors focus-ring"
          classList={{
            "border-primary ring-1 ring-primary": on(),
            "border-border hover:border-border-strong": !on(),
          }}
          style={{ background: settings().theme === "light" ? "#FFFFFF" : "#18181B" }}
          onClick={() => toggle(badge.id)}
        >
          {badge.children}
        </button>
      );
    }

    return (
      <div class="grid grid-cols-6 gap-1.5">
        <For each={choices()}>
          {(badge) => (
            <Badge id={badge.id} label={t(badge.label, badge.params)}>
              <Show
                when={look() === "tiktok-live" && chatBadge("tiktok", badge.id)?.pill}
                fallback={<img src={badge.url} alt="" draggable={false} class="pointer-events-none h-[18px] max-w-full object-contain" />}
              >
                {(pill) => (
                  <span
                    class="pointer-events-none flex h-3.5 items-center rounded-[4px] px-[3px] text-[10px] font-semibold leading-[11px] text-white"
                    style={{ background: pill().color, "font-family": '"TikTok Sans", Inter, sans-serif' }}
                  >
                    <img src={badge.url} alt="" draggable={false} class="size-3" />
                    <Show when={pill().text}>
                      <span class="mr-1">{pill().text}</span>
                    </Show>
                  </span>
                )}
              </Show>
            </Badge>
          )}
        </For>
        <For each={own()}>
          {(url) => (
            <div class="group/badge relative">
              <Badge id={url} label={t("Your badge")}>
                <img src={url} alt="" draggable={false} class="pointer-events-none h-[18px] max-w-full object-contain" />
              </Badge>
              <button
                type="button"
                title={t("Remove this badge")}
                aria-label={t("Remove this badge")}
                class="absolute -right-1 -top-1 grid size-4 place-items-center rounded-full bg-foreground text-background opacity-0 transition-opacity focus-ring group-hover/badge:opacity-100 focus-visible:opacity-100"
                onClick={() => remove(url)}
              >
                <Icon name="close-remove-small" class="size-3.5" />
              </button>
            </div>
          )}
        </For>
        <Show when={look() !== "discord"}>
          <button
            type="button"
            title={t("Add your own badge")}
            aria-label={t("Add your own badge")}
            class="grid aspect-square w-full place-items-center rounded-md border border-dashed border-border-input text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground focus-ring"
            onClick={() => input.click()}
          >
            <Icon name="plus-add" />
          </button>
        </Show>
        <input
          ref={input}
          type="file"
          accept="image/*"
          class="hidden"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (!file) return;
            void withPicture(file, (url) => {
              setOwnBadges((current) => (current.includes(url) ? current : [...current, url]));
              if (!spec().badges.includes(url)) setSpec("badges", [...spec().badges, url]);
            });
          }}
        />
      </div>
    );
  }

  function Field(field: { label: string; name: "handle" | "time" | "likes" | "replies" | "reposts" | "views"; placeholder: string }) {
    return (
      <label class="flex min-w-0 flex-col gap-1.5">
        <span class="truncate text-xs text-muted-foreground">{field.label}</span>
        <input
          type="text"
          value={spec()[field.name]}
          placeholder={field.placeholder}
          maxLength={40}
          onInput={(event) => setSpec(field.name, event.currentTarget.value)}
          onKeyDown={(event) => event.stopPropagation()}
          class={`h-8 ${FIELD}`}
        />
      </label>
    );
  }

  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <div class="min-h-0 flex-1 overflow-y-auto">
        <Stage />

        <div class="flex flex-col gap-5 px-3 pb-4 pt-1">
          <Lines />

          <Section label={t("Username")}>
            <div class="flex flex-col gap-2">
              <label class="flex h-8 items-center gap-2 rounded-md bg-input px-2.5 focus-within:ring-1 focus-within:ring-ring">
                <Show when={hasAvatar(look())}>
                  <AvatarButton />
                </Show>
                <input
                  type="text"
                  value={spec().name}
                  placeholder={t("Username")}
                  aria-label={t("Username")}
                  maxLength={40}
                  onInput={(event) => setSpec("name", event.currentTarget.value)}
                  onKeyDown={(event) => event.stopPropagation()}
                  class="h-full min-w-0 flex-1 bg-transparent text-xs font-450 text-foreground outline-none placeholder:text-muted-foreground"
                  style={{ color: nameColors(look()).length ? `light-dark(var(--foreground), ${spec().color})` : undefined }}
                />
              </label>
              <Show when={nameColors(look()).length}>
                <Swatches />
              </Show>
              <Show when={look() === "x"}>
                <Field name="handle" label={t("Handle")} placeholder="@handle" />
              </Show>
            </div>
          </Section>

          <Show when={badgeChoices(look()).length}>
            <Section label={t("Badges")}>
              <Badges />
            </Section>
          </Show>

          <Show when={look() === "discord"}>
            <Field name="time" label={t("Time")} placeholder="2h" />
          </Show>

          <Show when={comments()}>
            <div class="grid grid-cols-3 gap-2">
              <For each={countFields(look())}>{(count) => <Field name={count.key} label={t(count.label)} placeholder={count.placeholder} />}</For>
              <Show when={look() !== "x" && !replying()}>
                <Field name="replies" label={t("Replies")} placeholder={repliesText(look(), "48")} />
              </Show>
            </div>
            <ToggleGrid count={flagFields(look(), replying()).length}>
              <For each={flagFields(look(), replying())}>{(flag) => <Toggle label={t(flag.label)} on={spec()[flag.key]} onChange={(on) => setSpec(flag.key, on)} />}</For>
            </ToggleGrid>
          </Show>

          <MoreOptions>
            <Show when={info().themes.length > 1}>
              <Row label={t("Theme")}>
                <Segmented options={THEMES} value={settings().theme} onChange={(theme) => setOptions("theme", theme)} />
              </Row>
            </Show>
            <Show when={info().backgrounds.length}>
              <Row label={t("Background")}>
                <Segmented options={BACKGROUNDS.filter((option) => info().backgrounds.includes(option.id))} value={settings().background} onChange={(background) => setOptions("background", background)} />
              </Row>
            </Show>
            <Row label={t("Width")}>
              <Segmented options={WIDTHS} value={options.width} onChange={(width) => setOptions("width", width)} />
            </Row>
            <Row label={t("Animation")}>
              <Segmented options={ANIMATIONS} value={options.animation} onChange={(animation) => setOptions("animation", animation)} />
            </Row>
          </MoreOptions>
        </div>
      </div>

      <AddButton
        label={several() && comesInOneByOne(settings()) ? t("{count, plural, one {Add # message} other {Add # messages}}", { count: feed.entries().length }) : undefined}
        busy={adding()}
        onClick={() => void add()}
      />
    </div>
  );
}

/** Narrower than in the app, so the words can be read on a small tile. */
const COVER_WIDTH = { chat: 210, comments: 260 };

function ChatCover(props: { look: ChatLook }) {
  const [src, setSrc] = createSignal<string>();
  const { kind, backgrounds } = lookInfo(props.look);
  renderChat([{ ...sampleLine(), replies: props.look === "x" ? "48" : "" }], { look: props.look, theme: "dark", background: backgrounds.includes("bubbles") ? "bubbles" : "box", width: COVER_WIDTH[kind] }, 2)
    .then(({ canvas }) => setSrc(canvas.toDataURL("image/png")))
    .catch(() => {});
  return (
    <div class="flex h-20 w-full items-center justify-center overflow-hidden px-2" style={{ background: STAGE }}>
      <Show when={src()}>{(url) => <img src={url()} alt="" draggable={false} class="pointer-events-none max-h-full max-w-full rounded-[3px] object-contain" />}</Show>
    </div>
  );
}

export const chatPanel = (look: ChatLook): Component => () => <ChatMaker look={look} />;
export const chatCover = (look: ChatLook): Component => () => <ChatCover look={look} />;
