/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Twitch's most viewed clips, to add to this project: a streamer's, a category's, or the busiest categories' together.

import { For, Match, Show, Switch, createEffect, createMemo, createResource, createSignal, on, onCleanup, type JSX } from "solid-js";
import ChevronDownIcon from "lucide-solid/icons/chevron-down";
import ClapperboardIcon from "lucide-solid/icons/clapperboard";
import CloudOffIcon from "lucide-solid/icons/cloud-off";
import SearchXIcon from "lucide-solid/icons/search-x";

import { CHANNEL_ORDERS, ChannelPicture, viewCount, type ChannelOrder } from "@/components/clips/channels";
import { SMALL_MENU } from "@/components/clips/clip-list";
import { quietTitle } from "@/components/clips/stream-picker";
import { StreamerInput, StreamerList, createStreamerSuggestions } from "@/components/clips/streamer-suggest";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Icon } from "@/components/ui/icon";
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from "@/components/ui/popover";
import { agoOf } from "@/components/vods/vod-shared";
import { useAuth } from "@/context/auth";
import { calmTitle } from "@/lib/calm-title";
import { cx } from "@/lib/cva";
import { askForAccount, inGuestMode } from "@/lib/guest";
import { intlLocale, msg, t } from "@/lib/i18n";
import { loadStreamChannels, streamChannels } from "@/lib/stream-channels";
import { fetchStretch } from "@/lib/stream-clips";
import { TOP_LANGUAGES, fetchCategories, fetchTopClips, twitchLogin, type Streamer, type TopClip, type TopPeriod, type TwitchCategory } from "@/lib/twitch-clips";

import { ClipTile, ClipsLoading, type ClipAdder } from "./clip-tile";
import { ClipViewer, type WatchableClip } from "./clip-viewer";
import { FIELD, FIELD_INPUT, MEDIA_GRID, MEDIA_GRID_CLASS, MediaNotice } from "./media-tile";

const PERIODS: { id: TopPeriod; label: string }[] = [
  { id: "day", label: msg("Last 24 hours") },
  { id: "week", label: msg("Last 7 days") },
  { id: "month", label: msg("Last 30 days") },
  { id: "all", label: msg("All time") },
];
const ANY = "any";
const TYPING_MS = 250;

type Category = Pick<TwitchCategory, "id" | "name"> & { picture?: string | null };

// Kept while another tab is open.
const [streamer, setStreamer] = createSignal<string | null>(null);
const [category, setCategory] = createSignal<Category | null>(null);
const [period, setPeriod] = createSignal<TopPeriod>("week");
const [order, setOrder] = createSignal<ChannelOrder>("views");
const [pickedLanguage, setPickedLanguage] = createSignal<string>();

const appLanguage = () => (intlLocale() ?? "en").slice(0, 2);
const language = () => pickedLanguage() ?? (TOP_LANGUAGES.some((code) => code === appLanguage()) ? appLanguage() : ANY);

const ordered = (clips: TopClip[], by: ChannelOrder) => {
  const time = (clip: TopClip) => Date.parse(clip.createdAt ?? "") || 0;
  if (by === "newest") return [...clips].sort((a, b) => time(b) - time(a));
  if (by === "longest") return [...clips].sort((a, b) => b.seconds - a.seconds);
  return clips;
};

export function TwitchClipsPanel(props: { adder: ClipAdder }) {
  const auth = useAuth();
  createEffect(() => loadStreamChannels(auth.user()?.id));
  const [watching, setWatching] = createSignal<WatchableClip | null>(null);
  let list!: HTMLDivElement;

  const asked = () =>
    streamer()
      ? { channel: streamer()!, period: period() }
      : { category: category()?.id, period: period(), language: language() === ANY ? undefined : language() };
  const [found, { refetch }] = createResource(() => (inGuestMode() ? undefined : JSON.stringify(asked())), () => fetchTopClips(asked()));
  // Never `found()`: called while it loads, it blanks the whole editor, whose nearest Suspense is around it.
  const top = () => (found.state === "ready" ? found.latest : undefined);
  const all = () => top()?.clips ?? [];
  // Twitch can't narrow a streamer's clips to a category, so theirs are narrowed here.
  const clips = createMemo(() => ordered(streamer() && category() ? all().filter((clip) => clip.category === category()!.id) : all(), order()));
  const streamerCategories = createMemo(() => [...new Map(all().flatMap((clip) => (clip.category && clip.game ? [[clip.category, { id: clip.category, name: clip.game }] as const] : []))).values()]);
  createEffect(on(clips, () => {
    list.scrollTop = 0;
  }, { defer: true }));

  const languages = createMemo(() => {
    const names = new Intl.DisplayNames([intlLocale("en")!], { type: "language" });
    return [{ id: ANY, label: t("Any language") }, ...TOP_LANGUAGES.map((code) => ({ id: code as string, label: names.of(code) ?? code }))];
  });

  return (
    <div class="flex min-h-0 flex-1 flex-col text-foreground">
      {/* One row, or two where the panel is narrow. */}
      <div class="flex shrink-0 flex-wrap items-center gap-x-1.5 gap-y-1.5 px-2 pb-3">
        <StreamerField name={top()?.channel?.name} picture={top()?.channel?.picture} />
        <div class="flex max-w-full min-w-0 items-center gap-0.5">
          <CategoryFilter options={streamer() ? streamerCategories() : undefined} />
          <Filter label={t("Time")} options={PERIODS.map((entry) => ({ id: entry.id, label: t(entry.label) }))} value={period()} onChange={setPeriod} />
          <MoreFilters languages={streamer() ? undefined : languages()} />
        </div>
      </div>
      <div ref={list} class="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        <Switch>
          <Match when={inGuestMode()}>
            <MediaNotice icon={ClapperboardIcon} title={t("With a free account, you can look through Twitch’s top clips and add them to your video.")}>
              <Button class="px-3" onClick={() => askForAccount({ reason: "clips" })}>{t("Create a free account")}</Button>
            </MediaNotice>
          </Match>
          <Match when={found.error}>
            <MediaNotice alert icon={CloudOffIcon} title={(found.error as Error).message}>
              <Button variant="secondary" class="px-3" onClick={() => void refetch()}>{t("Try again")}</Button>
            </MediaNotice>
          </Match>
          <Match when={found.loading}>
            <ClipsLoading />
          </Match>
          <Match when={!clips().length}>
            <MediaNotice icon={SearchXIcon} title={t("No clips match that. Try a longer time or another category.")} />
          </Match>
          <Match when={true}>
            <ul class={MEDIA_GRID_CLASS} style={MEDIA_GRID}>
              <For each={clips()}>
                {(clip) => <TwitchClip clip={clip} adder={props.adder} onWatch={setWatching} />}
              </For>
            </ul>
          </Match>
        </Switch>
      </div>
      <Show when={watching()} keyed>
        {(clip) => <ClipViewer clip={clip} onClose={() => setWatching(null)} />}
      </Show>
    </div>
  );
}

function TwitchClip(props: { clip: TopClip; adder: ClipAdder; onWatch(clip: WatchableClip): void }) {
  // Plain values: a clip being watched outlives its tile, when the list is read again.
  const { clip, adder } = props;
  const title = calmTitle(quietTitle(clip.title)) || t("Untitled");
  const key = JSON.stringify({ type: "twitch-clip", id: clip.id });
  const video = { ...clip, storyboard: null };
  const picture = () => <Show when={clip.thumb}>{(thumb) => <img src={thumb()} alt="" loading="lazy" decoding="async" draggable={false} class="absolute inset-0 size-full object-cover" />}</Show>;
  const adding = () => adder.adding(key);
  const add = () => void adder.add({ key, title, game: clip.game, load: (signal) => fetchStretch(video, 0, clip.seconds, { signal }) });
  const load = async (signal: AbortSignal) => {
    const { file, offset } = await fetchStretch(video, 0, clip.seconds, { signal, preview: 720 });
    return { file, at: (seconds: number) => offset + seconds };
  };

  return (
    <ClipTile
      title={title}
      detail={[streamer() ? agoOf(clip.createdAt) : clip.channel, viewCount(clip.views)].filter(Boolean).join(" · ")}
      seconds={clip.seconds}
      picture={picture()}
      adding={adding()}
      used={adder.used(key)}
      onWatch={() => props.onWatch({ title, detail: [clip.channel, viewCount(clip.views), agoOf(clip.createdAt)].filter(Boolean).join(" · "), picture, parts: [[0, clip.seconds]], load, adding, add })}
      onAdd={add}
    />
  );
}

/** Whose clips: a name or link typed here, or a streamer listed under it, the person's own channels first. */
function StreamerField(props: { name: string | undefined; picture: string | null | undefined }) {
  const [text, setText] = createSignal("");
  const [wrong, setWrong] = createSignal(false);
  const [chosen, setChosen] = createSignal<Streamer>();
  const channels = () => streamChannels().filter((channel) => channel.source === "twitch");
  const suggest = createStreamerSuggestions({
    text,
    source: () => "twitch",
    saved: channels,
    onPick: (picked) => {
      setChosen(picked);
      setText("");
      setStreamer(picked.login);
    },
  });
  /** What's known of them before their clips have been read. */
  const known = () => [chosen(), ...channels()].find((channel) => channel?.login === streamer());
  const look = (event: SubmitEvent) => {
    event.preventDefault();
    if (!text().trim()) return;
    const login = twitchLogin(text());
    setWrong(!login);
    if (!login) return;
    setText("");
    setStreamer(login);
  };

  return (
    <Show
      when={streamer()}
      fallback={
        <form
          class="relative min-w-0 flex-[1_1_10rem]"
          onSubmit={look}
        >
          <div class={FIELD}>
            <Icon name="search" class="shrink-0 text-muted-foreground" />
            <StreamerInput
              suggest={suggest}
              label={t("Streamer’s name or link")}
              placeholder={t("Streamer’s name or link")}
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
          <StreamerList suggest={suggest} class="min-w-60" />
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
          <button type="button" aria-label={t("Clear")} title={t("Clear")} class="grid size-6 shrink-0 place-items-center rounded text-muted-foreground outline-none hover:text-foreground focus-ring" onClick={() => setStreamer(null)}>
            <Icon name="close-remove-small" />
          </button>
        </div>
      )}
    </Show>
  );
}

const FILTER = "flex h-7 min-w-0 items-center gap-1 rounded-md px-2 text-xs outline-none transition-colors hover:bg-accent hover:text-foreground focus-ring data-expanded:bg-accent data-expanded:text-foreground";

function FilterWords(props: { children: JSX.Element }) {
  return (
    <>
      <span class="min-w-0 truncate">{props.children}</span>
      <ChevronDownIcon class="size-3 shrink-0" />
    </>
  );
}

function Filter<T extends string>(props: { label: string; options: { id: T; label: string }[]; value: T; onChange(value: T): void }) {
  const current = () => props.options.find((option) => option.id === props.value)?.label ?? "";
  return (
    <DropdownMenu placement="bottom-start">
      <DropdownMenuTrigger as="button" type="button" aria-label={`${props.label}: ${current()}`} class={cx(FILTER, "text-muted-foreground")}>
        <FilterWords>{current()}</FilterWords>
      </DropdownMenuTrigger>
      <DropdownMenuPortal>
        <DropdownMenuContent class={cx(SMALL_MENU, "max-h-80 overflow-y-auto")}>
          <For each={props.options}>
            {(option) => <Choice label={option.label} picked={option.id === props.value} onPick={() => props.onChange(option.id)} />}
          </For>
        </DropdownMenuContent>
      </DropdownMenuPortal>
    </DropdownMenu>
  );
}

function Choice(props: { label: string; picked: boolean; onPick(): void }) {
  return (
    <DropdownMenuItem tone="neutral" onSelect={() => props.onPick()}>
      <span class="flex-1">{props.label}</span>
      <Show when={props.picked}>
        <Icon name="confirm-check" class="-mr-1 size-5" />
      </Show>
    </DropdownMenuItem>
  );
}

/** The order, and the language where there's one to choose: seldom changed, so behind a button. */
function MoreFilters(props: { languages: { id: string; label: string }[] | undefined }) {
  const label = () => (props.languages ? `${t("Sort clips")}, ${t("Language")}` : t("Sort clips"));
  return (
    <DropdownMenu placement="bottom-end">
      <DropdownMenuTrigger as="button" type="button" aria-label={label()} title={label()} class="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-ring data-expanded:bg-accent data-expanded:text-foreground">
        <Icon name="preferences-adjust" />
      </DropdownMenuTrigger>
      <DropdownMenuPortal>
        <DropdownMenuContent class={cx(SMALL_MENU, "max-h-80 min-w-40 overflow-y-auto")}>
          <For each={CHANNEL_ORDERS.clips}>{(entry) => <Choice label={t(entry.label)} picked={order() === entry.id} onPick={() => setOrder(entry.id)} />}</For>
          <Show when={props.languages}>
            {(languages) => (
              <>
                <DropdownMenuSeparator />
                <For each={languages()}>{(entry) => <Choice label={entry.label} picked={language() === entry.id} onPick={() => setPickedLanguage(entry.id)} />}</For>
              </>
            )}
          </Show>
        </DropdownMenuContent>
      </DropdownMenuPortal>
    </DropdownMenu>
  );
}

/** `options`: the only ones there are, for a streamer; without it, any category on Twitch. */
function CategoryFilter(props: { options: Category[] | undefined }) {
  const [open, setOpen] = createSignal(false);
  const [text, setText] = createSignal("");
  const [typed, setTyped] = createSignal("");
  let timer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(timer));
  const type = (value: string) => {
    setText(value);
    clearTimeout(timer);
    timer = setTimeout(() => setTyped(value.trim().toLowerCase()), TYPING_MS);
  };
  const [found] = createResource(
    () => (open() && !props.options && !inGuestMode() ? { text: typed() } : undefined),
    ({ text }) => fetchCategories(text),
  );
  const options = (): Category[] => {
    if (props.options) return props.options.filter((option) => option.name.toLowerCase().includes(text().trim().toLowerCase()));
    return found.state === "ready" || found.state === "refreshing" ? found.latest : [];
  };
  const pick = (option: Category | null) => {
    setCategory(option);
    setOpen(false);
    clearTimeout(timer);
    setText("");
    setTyped("");
  };
  const ROW = "flex h-7 w-full min-w-0 shrink-0 items-center gap-2 rounded-md px-1.5 text-left text-xs outline-none hover:bg-accent focus-visible:bg-accent";

  return (
    <Popover placement="bottom-start" open={open()} onOpenChange={setOpen}>
      <PopoverTrigger aria-label={`${t("Category")}: ${category()?.name ?? t("All categories")}`} class={cx(FILTER, "max-w-40", category() ? "bg-secondary text-foreground" : "text-muted-foreground")}>
        <FilterWords>{category()?.name ?? t("All categories")}</FilterWords>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent class="flex max-h-80 w-60 flex-col gap-1 rounded-lg p-1.5">
          <input
            type="text"
            value={text()}
            placeholder={t("Search categories")}
            aria-label={t("Search categories")}
            autocomplete="off"
            spellcheck={false}
            class="h-7 w-full shrink-0 rounded-md bg-input px-2 text-xs text-foreground outline-none placeholder:text-muted-foreground focus-ring"
            onInput={(event) => type(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key !== "Escape") event.stopPropagation();
              if (event.key === "Enter" && text().trim() && options()[0] && !found.loading) pick(options()[0]!);
            }}
          />
          <div class="flex min-h-0 flex-1 flex-col overflow-y-auto">
            <Show when={!text().trim()}>
              <button type="button" class={ROW} aria-pressed={!category()} onClick={() => pick(null)}>
                {t("All categories")}
              </button>
            </Show>
            <For
              each={options()}
              fallback={
                <Show when={!found.loading}>
                  <p class="px-1.5 py-3 text-xs text-muted-foreground">{found.error ? (found.error as Error).message : t("Nothing matches that.")}</p>
                </Show>
              }
            >
              {(option) => (
                <button type="button" class={ROW} aria-pressed={category()?.id === option.id} onClick={() => pick(option)}>
                  <Show when={option.picture}>{(picture) => <img src={picture()} alt="" loading="lazy" class="h-6 w-4.5 shrink-0 rounded-xs object-cover" />}</Show>
                  <span class="min-w-0 flex-1 truncate">{option.name}</span>
                  <Show when={category()?.id === option.id}>
                    <Icon name="confirm-check" class="size-5 shrink-0" />
                  </Show>
                </button>
              )}
            </For>
          </div>
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}
