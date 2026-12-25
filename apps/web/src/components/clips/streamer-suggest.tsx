/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Streamers offered under a field while a name is typed, so nobody has to know how it's spelled.

import { For, Show, createEffect, createMemo, createResource, createSignal, createUniqueId, on, onCleanup } from "solid-js";

import { cx } from "@/lib/cva";
import { inGuestMode } from "@/lib/guest";
import { t } from "@/lib/i18n";
import { compactNumber } from "@/lib/social-analytics";
import { streamChannelId, type StreamChannel } from "@/lib/stream-channels";
import { fetchStreamers, type Streamer } from "@/lib/twitch-clips";

import { SourceMark } from "./source-mark";

import type { StreamSource } from "@/lib/stream-clips";

const TYPING_MS = 200;
/** A link is opened as it is, and one letter fits everyone. */
const isName = (text: string) => text.length >= 2 && !/[/:]|\.(tv|com)\b/i.test(text);
const matches = (streamer: Pick<Streamer, "name" | "login">, text: string) =>
  streamer.name.toLowerCase().includes(text) || streamer.login.toLowerCase().includes(text.replace(/\s+/g, ""));

export type StreamerSuggestions = ReturnType<typeof createStreamerSuggestions>;

/** `saved`: the person's own channels, offered first and before anything is typed. */
export function createStreamerSuggestions(props: { text(): string; source(): StreamSource; saved?(): StreamChannel[]; onPick(streamer: Streamer): void }) {
  const id = createUniqueId();
  const [open, setOpen] = createSignal(false);
  const [at, setAt] = createSignal(-1);
  const typed = createMemo(() => props.text().trim().toLowerCase());
  const [settled, setSettled] = createSignal("");
  createEffect(
    on(typed, (text) => {
      setAt(-1);
      const timer = setTimeout(() => setSettled(text), TYPING_MS);
      onCleanup(() => clearTimeout(timer));
    }),
  );

  const [found] = createResource(
    () => (open() && !inGuestMode() && isName(settled()) ? `${props.source()}:${settled()}` : undefined),
    // Without suggestions the name can still be typed out, so a failed search says nothing.
    async (key) => ({ key, streamers: await fetchStreamers(key.slice(0, key.indexOf(":")) as StreamSource, key.slice(key.indexOf(":") + 1)).catch(() => []) }),
  );
  const options = createMemo<Streamer[]>(() => {
    const text = typed();
    // Never read while it first loads: that blanks the page around it, up to the nearest Suspense.
    const last = isName(text) && (found.state === "ready" || found.state === "refreshing") ? found.latest : undefined;
    const fresh = last?.key === `${props.source()}:${text}`;
    const search = (last?.streamers ?? []).filter((streamer) => streamer.source === props.source() && (fresh || matches(streamer, text)));
    const idOf = (streamer: Pick<Streamer, "source" | "login">) => streamChannelId(streamer.source, streamer.login);
    const saved = (props.saved?.() ?? [])
      .filter((channel) => matches(channel, text))
      .map((channel) => search.find((streamer) => idOf(streamer) === channel.id) ?? { source: channel.source, login: channel.login, name: channel.name, picture: channel.picture, live: false, game: "", followers: null });
    return [...saved, ...search.filter((streamer) => !saved.some((own) => idOf(own) === idOf(streamer)))];
  });
  const showing = () => open() && options().length > 0;

  const pick = (streamer: Streamer) => {
    setOpen(false);
    setAt(-1);
    props.onPick(streamer);
  };
  /** Whether the key was the list's. */
  const key = (event: KeyboardEvent): boolean => {
    if (event.isComposing) return false;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      if (!showing()) setOpen(true);
      else setAt((now) => Math.max(-1, Math.min(options().length - 1, now + (event.key === "ArrowDown" ? 1 : -1))));
      return true;
    }
    if (!showing()) return false;
    const pointed = options()[at()];
    if (event.key === "Enter" && pointed) pick(pointed);
    else if (event.key === "Escape") setOpen(false);
    else {
      if (event.key === "Enter") setOpen(false);
      return false;
    }
    event.preventDefault();
    event.stopPropagation();
    return true;
  };

  return { id, at, setAt, setOpen, options, showing, pick, key };
}

/** The field the suggestions are for. `onKey` gets the keys they had no use for. */
export function StreamerInput(props: {
  suggest: StreamerSuggestions;
  value: string;
  onText(text: string): void;
  onKey?(event: KeyboardEvent): void;
  onPaste?(event: ClipboardEvent): void;
  ref?(input: HTMLInputElement): void;
  label?: string;
  placeholder: string;
  invalid?: boolean;
  class: string;
}) {
  const { suggest } = props;
  return (
    <input
      ref={(input) => props.ref?.(input)}
      type="text"
      role="combobox"
      aria-expanded={suggest.showing()}
      aria-controls={suggest.id}
      aria-autocomplete="list"
      aria-activedescendant={suggest.showing() && suggest.at() >= 0 ? `${suggest.id}-${suggest.at()}` : undefined}
      aria-label={props.label}
      aria-invalid={props.invalid}
      placeholder={props.placeholder}
      autocomplete="off"
      autocapitalize="off"
      spellcheck={false}
      value={props.value}
      class={props.class}
      onFocus={() => suggest.setOpen(true)}
      onClick={() => suggest.setOpen(true)}
      onBlur={() => suggest.setOpen(false)}
      onInput={(event) => {
        props.onText(event.currentTarget.value);
        suggest.setOpen(true);
      }}
      onPaste={(event) => props.onPaste?.(event)}
      // Not Solid's own, which runs at the document: too late to keep Escape from closing what's around the field.
      on:keydown={(event) => {
        if (!suggest.key(event)) props.onKey?.(event);
      }}
    />
  );
}

/** Put beside the field, in a box that is `relative`. */
export function StreamerList(props: { suggest: StreamerSuggestions; class?: string }) {
  const { suggest } = props;
  const detail = (streamer: Streamer) =>
    [
      streamer.login.startsWith("@") ? streamer.login : `@${streamer.login}`,
      streamer.game || (streamer.followers !== null && t("{count} followers", { count: compactNumber(streamer.followers) })),
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <Show when={suggest.showing()}>
      <ul
        id={suggest.id}
        role="listbox"
        aria-label={t("Channels")}
        class={cx("absolute top-full left-0 z-30 mt-1 max-h-72 w-full overflow-y-auto overscroll-contain rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg", props.class)}
        // Keeps the field focused: leaving it closes the list.
        onMouseDown={(event) => event.preventDefault()}
      >
        <For each={suggest.options()}>
          {(streamer, index) => (
            <li
              ref={(row) => createEffect(() => suggest.at() === index() && row.scrollIntoView({ block: "nearest" }))}
              id={`${suggest.id}-${index()}`}
              role="option"
              aria-selected={suggest.at() === index()}
              class={cx("flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5", suggest.at() === index() && "bg-accent")}
              onPointerMove={() => suggest.setAt(index())}
              onClick={() => suggest.pick(streamer)}
            >
              <StreamerPicture streamer={streamer} />
              <span class="flex min-w-0 flex-1 flex-col">
                <span class="truncate text-xs leading-4 font-medium text-foreground">{streamer.name}</span>
                <span class="truncate text-[10px] leading-4 text-muted-foreground">{detail(streamer)}</span>
              </span>
              <Show when={streamer.live}>
                <span class="shrink-0 rounded bg-destructive px-1 text-[10px] leading-4 font-medium text-white">{t("Live")}</span>
              </Show>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}

function StreamerPicture(props: { streamer: Streamer }) {
  const [broken, setBroken] = createSignal(false);
  return (
    <Show when={props.streamer.picture && !broken()} fallback={<SourceMark id={props.streamer.source} class="size-7 rounded-full" />}>
      <img src={props.streamer.picture!} alt="" class="size-7 shrink-0 rounded-full bg-muted object-cover" referrerpolicy="no-referrer" onError={() => setBroken(true)} />
    </Show>
  );
}
