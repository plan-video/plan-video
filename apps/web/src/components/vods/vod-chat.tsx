/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createMemo, createResource, createSignal, on, onCleanup, onMount, type Accessor } from "solid-js";

import { Said } from "@/components/clips/stream-chat-picker";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { CHAT_DELAY, chatTimes, nameColor } from "@/lib/stream-chat";
import { chatPageAt, nextChatAt, type ReplayMessage } from "@/lib/vod-chat";
import { badgeUrlsOf, chatBox, chatFont, chatPlaceAt, chatShown, drawChat, emoteUrl, layOut, type ChatLook, type LaidOut, type VideoMessage } from "@/lib/vod-chat-draw";
import { clockOf } from "@/lib/vod-studio";

/** The newest messages the chat shows. */
const CHAT_SHOWN = 200;
/** Seconds of chat read ahead of the video, and before where it jumped to. */
const CHAT_AHEAD = 30;
const CHAT_BEHIND = 20;
/** The most messages kept read; a long play-through drops the oldest. */
const CHAT_KEPT = 1500;

type Shown = ReplayMessage & { at: number };

export type ChatReplay = {
  messages: Accessor<Shown[]>;
  failed: Accessor<boolean>;
  /** Still reading up to where the video is. */
  behind: Accessor<boolean>;
};

/** The stream's chat as it went, read from Twitch page by page a little ahead of the video, while it's `wanted`. */
export function createChatReplay(props: { vod: string; seconds: Accessor<number>; now: Accessor<number>; wanted: Accessor<boolean> }): ChatReplay {
  const [messages, setMessages] = createSignal<Shown[]>([]);
  const [reading, setReading] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  // Chat read so far covers [from, to) in seconds it was typed. A jump outside it starts again there.
  let from = -1;
  let to = -1;
  let run = 0;
  let abort: AbortController | null = null;
  let seen = new Set<string>();
  let retryAt = 0;

  const restart = (at: number) => {
    run += 1;
    abort?.abort();
    seen = new Set();
    from = to = Math.max(0, Math.floor(at - CHAT_BEHIND));
    retryAt = 0;
    setMessages([]);
    setFailed(false);
    setReading(false);
  };

  const readOn = async () => {
    if (reading() || Date.now() < retryAt) return;
    const mine = run;
    const signal = (abort = new AbortController()).signal;
    setReading(true);
    try {
      while (mine === run && to < Math.min(props.seconds(), props.now() + CHAT_DELAY + CHAT_AHEAD)) {
        const page = await chatPageAt(props.vod, to, signal);
        if (mine !== run) return;
        const fresh = page.filter((message) => message.t >= from && !seen.has(message.id));
        for (const message of fresh) seen.add(message.id);
        const times = chatTimes(fresh);
        if (fresh.length) setMessages((kept) => [...kept, ...fresh.map((message, index) => ({ ...message, at: times[index]! }))].slice(-CHAT_KEPT));
        to = nextChatAt(page, to);
      }
      if (mine === run) setFailed(false);
    } catch {
      if (mine === run && !signal.aborted) {
        setFailed(true);
        retryAt = Date.now() + 3000;
      }
    } finally {
      if (mine === run) setReading(false);
    }
  };

  createEffect(
    on([props.now, props.wanted], ([now, wanted]) => {
      if (!wanted) return;
      const typed = now + CHAT_DELAY;
      if (from < 0 || typed < from || typed > to + 60) restart(now);
      void readOn();
    }),
  );
  onCleanup(() => {
    run += 1;
    abort?.abort();
  });
  return { messages, failed, behind: () => reading() && to < props.now() + CHAT_DELAY };
}

/** The chat as it stood where the video is, keeping to the newest until it's scrolled up. */
export function ChatPane(props: { chat: ChatReplay; now: number; onSeek(at: number): void }) {
  let list!: HTMLDivElement;
  const [stuck, setStuck] = createSignal(true);
  const shown = createMemo(() => {
    const all = props.chat.messages();
    let last = all.length;
    while (last > 0 && all[last - 1]!.at > props.now) last -= 1;
    return all.slice(Math.max(0, last - CHAT_SHOWN), last);
  });
  createEffect(on(shown, () => queueMicrotask(() => list && stuck() && (list.scrollTop = list.scrollHeight))));

  return (
    <div ref={list} class="min-h-0 flex-1 overflow-y-auto px-2 pb-2 max-lg:max-h-96" onScroll={() => setStuck(list.scrollHeight - list.scrollTop - list.clientHeight < 24)}>
      <Show
        when={shown().length}
        fallback={
          <p class="px-2 py-6 text-center text-[11px] text-balance text-muted-foreground">
            {props.chat.failed() ? t("The chat couldn't be read. Try again in a moment.") : props.chat.behind() ? t("Reading the chat…") : t("Chat shows here as the video plays.")}
          </p>
        }
      >
        <ul class="flex flex-col">
          <For each={shown()}>
            {(message) => (
              <li class="flex gap-2 rounded-md px-1.5 py-0.5 text-[11px] leading-4.5">
                <button type="button" title={t("Play from here")} class="w-11 shrink-0 self-start text-left text-[10px] leading-4.5 text-muted-foreground tabular-nums outline-none hover:text-foreground focus-ring" onClick={() => props.onSeek(message.at)}>
                  {clockOf(Math.max(0, message.at))}
                </button>
                <span class="min-w-0 flex-1 break-words text-foreground">
                  <Show when={message.name}>
                    <span class="font-semibold" style={{ color: nameColor(message.color, 85) }}>
                      {message.name}
                    </span>
                    <span class="text-muted-foreground">: </span>
                  </Show>
                  <Said message={message} />
                </span>
              </li>
            )}
          </For>
        </ul>
        <Show when={props.chat.behind()}>
          <p class="px-1.5 py-1.5 text-[11px] text-muted-foreground">{t("Reading the chat…")}</p>
        </Show>
      </Show>
    </div>
  );
}

/** Pictures by address, loaded once; `loaded` changes as each arrives, so what draws them can draw again. */
const pictures = new Map<string, HTMLImageElement | null>();
const [loadedPictures, setLoadedPictures] = createSignal(0);
function pictureAt(url: string | undefined): HTMLImageElement | null {
  if (!url) return null;
  if (!pictures.has(url)) {
    pictures.set(url, null);
    const image = new Image();
    image.onload = () => {
      pictures.set(url, image);
      setLoadedPictures((n) => n + 1);
    };
    image.src = url;
  }
  return pictures.get(url) ?? null;
}

/** The chat over the player, drawn by the code services/clips draws it into the video with. */
export function ChatLayer(props: { vod: string; messages: Shown[]; now: number; look: ChatLook; onPlace(look: ChatLook): void; onPlaced(look: ChatLook): void }) {
  let canvas!: HTMLCanvasElement;
  const [dragging, setDragging] = createSignal(false);
  const [width, setWidth] = createSignal(0);
  const [found] = createResource(() => props.vod, (vod) => badgeUrlsOf(vod).catch(() => new Map<string, string>()));
  // Read only once ready: a pending read suspends the whole app.
  const badges = () => (found.state === "ready" ? found() : undefined);
  const [fonts] = createResource(() => Promise.all([document.fonts.load(chatFont(400)), document.fonts.load(chatFont(700))]).catch(() => []));
  const sources = {
    hasBadge: (id: string) => badges()?.has(id) ?? false,
    badge: (id: string) => pictureAt(badges()?.get(id)),
    emote: (id: string) => pictureAt(emoteUrl(id)),
  };
  // Laid out once each, again when what changes their room (badges, the fonts) does.
  const laidOut = createMemo(() => {
    void [props.look.badges, badges(), fonts.state];
    return new WeakMap<VideoMessage, LaidOut>();
  });
  const box = () => chatBox(props.look);

  onMount(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    observer.observe(canvas.parentElement!.parentElement!);
    onCleanup(() => observer.disconnect());
  });

  createEffect(() => {
    void loadedPictures();
    const ctx = canvas.getContext("2d");
    if (!ctx || !width()) return;
    const cache = laidOut();
    const lay = (message: Shown) => {
      let laid = cache.get(message.video);
      if (!laid) cache.set(message.video, (laid = layOut(ctx, message.video, props.look, sources)));
      return laid;
    };
    const shown = chatShown(props.messages, props.now, lay);
    const unit = (width() / 1920) * (window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(box().width * unit));
    canvas.height = Math.max(1, Math.round(box().height * unit));
    drawChat(ctx, shown, props.look, sources, unit);
  });

  // Near the middle and the edges it settles there, so it lines up without fiddling.
  const settle = (at: number) => [0, 0.5, 1].find((mark) => Math.abs(at - mark) < 0.03) ?? at;
  const drag = (event: PointerEvent & { currentTarget: HTMLDivElement }) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const frame = event.currentTarget.parentElement!.getBoundingClientRect();
    const from = box();
    const [startX, startY] = [event.clientX, event.clientY];
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    setDragging(true);
    const before = props.look;
    let look = before;
    const move = (moved: PointerEvent) => {
      const at = chatPlaceAt(before.size, from.x + ((moved.clientX - startX) * 1920) / frame.width, from.y + ((moved.clientY - startY) * 1080) / frame.height);
      look = { ...before, x: settle(at.x), y: settle(at.y) };
      props.onPlace(look);
    };
    const done = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", done);
      target.removeEventListener("pointercancel", done);
      setDragging(false);
      if (look !== before) props.onPlaced(look);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", done);
    target.addEventListener("pointercancel", done);
  };
  const nudge = (event: KeyboardEvent) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step) return;
    event.preventDefault();
    const by = event.shiftKey ? 0.1 : 0.02;
    const clamp = (at: number) => Math.min(1, Math.max(0, at));
    props.onPlaced({ ...props.look, x: clamp(props.look.x + step[0]! * by), y: clamp(props.look.y + step[1]! * by) });
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={t("Drag it on the video")}
      class={cx(
        "pointer-events-auto absolute cursor-move touch-none rounded-[3px] outline-none focus-ring",
        dragging() ? "outline-1 -outline-offset-1 outline-dashed outline-white/60" : "hover:outline-1 hover:-outline-offset-1 hover:outline-dashed hover:outline-white/60",
      )}
      style={{ left: `${(box().x / 1920) * 100}%`, top: `${(box().y / 1080) * 100}%`, width: `${(box().width / 1920) * 100}%`, height: `${(box().height / 1080) * 100}%` }}
      onPointerDown={drag}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={nudge}
    >
      <canvas ref={canvas} aria-hidden="true" class="absolute inset-0 size-full" />
    </div>
  );
}
