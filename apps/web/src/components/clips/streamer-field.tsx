/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, createSignal } from "solid-js";

import { FIELD, FIELD_INPUT } from "@/components/sidebar-left/media-tile";
import { Icon } from "@/components/ui/icon";
import { t } from "@/lib/i18n";
import { streamChannels } from "@/lib/stream-channels";
import { twitchLogin, type Streamer } from "@/lib/twitch-clips";

import { ChannelPicture } from "./channels";
import { StreamerInput, StreamerList, createStreamerSuggestions } from "./streamer-suggest";

/** Which streamer: a name or link typed here, or one listed under it, the person's own channels first. `name` and `picture` once they're known. */
export function StreamerField(props: { login: string | null; name: string | undefined; picture: string | null | undefined; label?: string; listClass?: string; onPick(login: string | null): void }) {
  const [text, setText] = createSignal("");
  const [wrong, setWrong] = createSignal(false);
  const [chosen, setChosen] = createSignal<Streamer>();
  const label = () => props.label ?? t("Streamer’s name or link");
  const channels = () => streamChannels().filter((channel) => channel.source === "twitch");
  const suggest = createStreamerSuggestions({
    text,
    source: () => "twitch",
    saved: channels,
    onPick: (picked) => {
      setChosen(picked);
      setText("");
      props.onPick(picked.login);
    },
  });
  /** What's known of them before the rest has been read. */
  const known = () => [chosen(), ...channels()].find((channel) => channel?.login === props.login);
  const look = (event: SubmitEvent) => {
    event.preventDefault();
    if (!text().trim()) return;
    const login = twitchLogin(text());
    setWrong(!login);
    if (!login) return;
    setText("");
    props.onPick(login);
  };

  return (
    <Show
      when={props.login}
      fallback={
        <form
          class="relative min-w-0 flex-[1_1_10rem]"
          onSubmit={look}
        >
          <div class={FIELD}>
            <Icon name="search" class="shrink-0 text-muted-foreground" />
            <StreamerInput
              suggest={suggest}
              label={label()}
              placeholder={label()}
              invalid={wrong()}
              value={text()}
              class={FIELD_INPUT}
              onText={(typed) => {
                setText(typed);
                setWrong(false);
              }}
              onKey={(event) => {
                event.stopPropagation();
                if (event.key === "Escape") setText("");
              }}
            />
          </div>
          <StreamerList suggest={suggest} class={props.listClass} />
          <Show when={wrong()}>
            <p class="px-1 pt-1 text-xxs text-destructive" role="alert">{t("Enter a Twitch streamer’s name, or paste a link to their channel.")}</p>
          </Show>
        </form>
      }
    >
      {(login) => (
        <div class="flex h-7 min-w-0 flex-[1_1_10rem] items-center gap-2 rounded-md bg-input pr-1 pl-2">
          <ChannelPicture channel={{ picture: props.picture ?? known()?.picture ?? null, source: "twitch" }} />
          <span class="min-w-0 flex-1 truncate text-xs font-450">{props.name ?? known()?.name ?? login()}</span>
          <button type="button" aria-label={t("Clear")} title={t("Clear")} class="grid size-6 shrink-0 place-items-center rounded text-muted-foreground outline-none hover:text-foreground focus-ring" onClick={() => props.onPick(null)}>
            <Icon name="close-remove-small" />
          </button>
        </div>
      )}
    </Show>
  );
}
