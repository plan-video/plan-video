/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A clip's music, and the person's own music kept on this device for every clip: uploaded, dropped in, or read from a link.

import Music from "lucide-solid/icons/sixteenth-notes";
import Pause from "lucide-solid/icons/pause";
import Play from "lucide-solid/icons/play";
import { For, Show, createSignal, onCleanup, onMount } from "solid-js";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { FieldGroup, fieldControl } from "@/components/publish/controls";
import { Button } from "@/components/ui/button";
import { SliderRow } from "@/components/ui/slider-row";
import { readSound } from "@/lib/clip-audio";
import { clipLength } from "@/lib/clip-cuts";
import { MOST_FADE_SECONDS, MUSIC_FADES, MUSIC_VOLUME, clock, newImageId, type ClipEdit, type ClipMusic } from "@/lib/clip-studio";
import { forgetMusic, keepMusic, musicList, uploadedFile, type SavedMusic } from "@/lib/clip-uploads";
import { t } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";

import { Section, VolumeRow } from "./inspector-parts";
import { SongPart } from "./song-part";

/** A long WAV is about this; anything bigger is rarely music for a short clip. */
const MOST_BYTES = 100 * 1024 * 1024;
/** Reading a link waits for the clips service to fetch the whole song. */
const LINK_TIMEOUT_MS = 4 * 60_000;

type MusicProps = {
  clip: ClipEdit;
  update(change: (clip: ClipEdit) => void): void;
};

const value = (text: string) => <span class="text-xs tabular-nums text-foreground">{text}</span>;
const looksLikeLink = (text: string) => /^(https?:\/\/)?[\w-]+(\.[\w-]+)+\/\S+$/i.test(text.trim());

const [saved, setSaved] = createSignal<SavedMusic[]>([]);
/** False until the list has been read once, so an empty one isn't shown as empty too soon. */
const [listed, setListed] = createSignal(false);
const refresh = () =>
  musicList()
    .then(setSaved)
    .catch(() => {})
    .finally(() => setListed(true));

function pickMusic(onPicked: (files: File[]) => void) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "audio/*";
  input.multiple = true;
  input.onchange = () => {
    if (input.files?.length) onPicked([...input.files]);
  };
  input.click();
}

/** The song behind a YouTube or SoundCloud link, fetched by the clips service. */
async function linkedMusic(link: string, signal: AbortSignal): Promise<{ file: File; title: string }> {
  const session = supabase ? (await supabase.auth.getSession()).data.session : null;
  if (!session) throw new Error(t("Sign in to add music from a link."));
  const response = await fetch(`/api/clips/music?${new URLSearchParams({ link: link.trim() })}`, {
    headers: { Authorization: `Bearer ${session.access_token}` },
    signal: AbortSignal.any([signal, AbortSignal.timeout(LINK_TIMEOUT_MS)]),
  }).catch((error: unknown) => {
    throw signal.aborted ? error : new Error(t("Couldn't reach plan.video. Try again in a moment."));
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error || t("That link couldn't be read. Try again in a moment."));
  }
  let title = "";
  try {
    title = decodeURIComponent(response.headers.get("x-music-title") ?? "").trim();
  } catch {
    // Named after the file instead.
  }
  title ||= t("Music");
  return { file: new File([await response.blob()], `${title}.m4a`, { type: "audio/mp4" }), title };
}

/** Plays one saved song at a time, to hear before picking it. */
function useTryOut() {
  const audio = new Audio();
  const [playing, setPlaying] = createSignal<string | null>(null);
  let url: string | null = null;
  const stop = () => {
    audio.pause();
    setPlaying(null);
  };
  audio.onended = stop;
  onCleanup(() => {
    stop();
    if (url) URL.revokeObjectURL(url);
  });
  const toggle = async (id: string) => {
    if (playing() === id) return stop();
    setPlaying(id);
    try {
      const file = await uploadedFile(id);
      if (playing() !== id) return;
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(file);
      audio.src = url;
      await audio.play();
    } catch {
      if (playing() === id) setPlaying(null);
    }
  };
  return { playing, toggle, stop };
}

export function MusicPage(props: MusicProps) {
  const music = () => props.clip.music;
  const setMusic = (change: Partial<ClipMusic>) =>
    props.update((clip) => {
      if (clip.music) clip.music = { ...clip.music, ...change };
    });

  const use = (song: SavedMusic, clipId = props.clip.id) => {
    // Added while another clip was opened, the song is only kept.
    if (props.clip.id !== clipId) return;
    props.update((clip) => {
      if (clip.music?.file === song.id) return;
      clip.music = {
        file: song.id,
        name: song.name,
        seconds: song.seconds,
        from: 0,
        volume: clip.music?.volume ?? MUSIC_VOLUME,
        fadeIn: clip.music?.fadeIn ?? MUSIC_FADES.fadeIn,
        fadeOut: clip.music?.fadeOut ?? MUSIC_FADES.fadeOut,
        ...(clip.music?.at ? { at: clip.music.at } : {}),
      };
    });
  };

  return (
    <>
      <Show when={music()}>
        {(shown) => (
          <Section title={t("On this clip")}>
            <div class="flex h-10 items-center gap-2 rounded-md bg-accent pr-1 pl-2.5 text-xs">
              <Music class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span class="min-w-0 flex-1 truncate font-medium text-foreground" title={shown().name}>
                {shown().name}
              </span>
              <span class="shrink-0 tabular-nums text-muted-foreground">{clock(shown().seconds)}</span>
              <button
                type="button"
                class="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring"
                aria-label={t("Remove music")}
                title={t("Remove music")}
                onClick={() =>
                  props.update((clip) => {
                    delete clip.music;
                  })
                }
              >
                <Icon name="trash" class="size-4" />
              </button>
            </div>
            <SongPart music={shown()} length={Math.min(shown().length ?? Infinity, clipLength(props.clip) - (shown().at ?? 0))} onFrom={(from) => setMusic({ from })} />
            <VolumeRow label={t("Volume")} value={shown().volume} onChange={(volume) => setMusic({ volume })} />
            <div class="grid grid-cols-2 gap-4">
              <FadeSlider label={t("Fade in")} value={shown().fadeIn ?? 0} onChange={(fadeIn) => setMusic({ fadeIn })} />
              <FadeSlider label={t("Fade out")} value={shown().fadeOut ?? 0} onChange={(fadeOut) => setMusic({ fadeOut })} />
            </div>
          </Section>
        )}
      </Show>
      <Section title={music() ? t("Change song") : undefined}>
        <MusicPicker
          used={music()?.file}
          useLabel={t("Use on this clip")}
          target={() => {
            const id = props.clip.id;
            return (song) => use(song, id);
          }}
        />
      </Section>
    </>
  );
}

type MusicSource = {
  /** The song in use, ticked in the list. */
  used?: string;
  /** Asked as a file or link starts to load: what to do with the song once it's here. */
  target(): (song: SavedMusic) => void;
};

/** The person's own music, and the ways to add to it: a file, a drop or a link. */
export function createMyMusic(props: MusicSource) {
  onMount(refresh);
  const [adding, setAdding] = createSignal(false);
  const [link, setLink] = createSignal("");
  const [fetching, setFetching] = createSignal(false);
  const [over, setOver] = createSignal(false);
  const tryOut = useTryOut();

  /** Keeps the file in the person's music, or finds it there already; null when it can't be music. */
  const keep = async (file: File, name: string, from?: string): Promise<SavedMusic | null> => {
    if (file.size > MOST_BYTES) {
      toast(t("That file is too big"), { description: t("Pick one under 100 MB.") });
      return null;
    }
    const seconds = await readSound(file);
    if (!seconds) {
      toast(t("That file can't be used as music"), { description: t("Try an MP3, WAV or M4A.") });
      return null;
    }
    const rounded = Math.round(seconds * 100) / 100;
    const known = saved().find((song) => song.name === name && Math.abs(song.seconds - rounded) < 0.05);
    if (known) return known;
    const song: SavedMusic = { id: newImageId(), name, seconds: rounded, addedAt: Date.now(), ...(from ? { link: from } : {}) };
    await keepMusic(song, file);
    setSaved((list) => [song, ...list]);
    return song;
  };

  const addFiles = async (files: File[]) => {
    const audio = files.filter((file) => file.type.startsWith("audio/") || /\.(mp3|wav|m4a|aac|ogg|opus|flac|webm)$/i.test(file.name));
    if (!audio.length) return void toast(t("That file can't be used as music"), { description: t("Try an MP3, WAV or M4A.") });
    const use = props.target();
    setAdding(true);
    try {
      let first: SavedMusic | null = null;
      for (const file of audio) {
        const song = await keep(file, file.name.replace(/\.[^.]+$/, "").trim() || t("Music"));
        first ??= song;
      }
      if (first) use(first);
    } catch (error) {
      toast.error(t("The music couldn't be added"), { description: (error as Error).message });
    } finally {
      setAdding(false);
    }
  };

  let linkAbort: AbortController | undefined;
  onCleanup(() => linkAbort?.abort());
  const addLink = async (text: string) => {
    if (!looksLikeLink(text) || fetching()) return;
    linkAbort?.abort();
    const own = (linkAbort = new AbortController());
    const use = props.target();
    setFetching(true);
    try {
      const found = await linkedMusic(text, own.signal);
      const song = await keep(found.file, found.title, text.trim());
      if (song) {
        use(song);
        setLink("");
      }
    } catch (error) {
      if (!own.signal.aborted) toast(t("That link can't be added"), { description: error instanceof Error ? error.message : undefined });
    } finally {
      if (linkAbort === own) setFetching(false);
    }
  };

  const remove = async (song: SavedMusic) => {
    if (tryOut.playing() === song.id) tryOut.stop();
    setSaved((list) => list.filter((entry) => entry.id !== song.id));
    await forgetMusic(song.id).catch(() => {});
    toast(t("Removed from your music"), {
      description: props.used === song.id ? t("It stays on this clip.") : undefined,
      action: {
        label: t("Undo"),
        onClick: () =>
          void uploadedFile(song.id)
            .then((file) => keepMusic(song, file))
            .then(refresh)
            .catch(() => {}),
      },
    });
  };

  const hasFiles = (event: DragEvent) => !!event.dataTransfer?.types.includes("Files");
  /** For the element songs can be dropped on. */
  const drop = {
    onDragEnter: (event: DragEvent) => void (hasFiles(event) && setOver(true)),
    onDragOver: (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    },
    onDragLeave: (event: DragEvent & { currentTarget: HTMLElement }) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
    },
    onDrop: (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setOver(false);
      void addFiles([...(event.dataTransfer?.files ?? [])]);
    },
  };
  const linkField = {
    type: "url",
    inputmode: "url",
    get value() {
      return link();
    },
    get disabled() {
      return fetching();
    },
    onInput: (event: InputEvent & { currentTarget: HTMLInputElement }) => setLink(event.currentTarget.value),
    onPaste: (event: ClipboardEvent) => {
      const text = event.clipboardData?.getData("text") ?? "";
      if (looksLikeLink(text)) queueMicrotask(() => void addLink(text));
    },
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key === "Enter") void addLink(link());
    },
  } as const;

  return {
    songs: saved,
    listed,
    adding,
    upload: () => pickMusic((files) => void addFiles(files)),
    linkReady: () => looksLikeLink(link()),
    fetching,
    addLink: () => void addLink(link()),
    linkField,
    remove,
    tryOut,
    over,
    drop,
  };
}

export function MusicPicker(props: MusicSource & { useLabel: string }) {
  const { songs, adding, upload, linkReady, fetching, addLink, linkField, remove, tryOut, over, drop } = createMyMusic(props);

  return (
    <div class="-m-1.5 flex flex-col gap-3 rounded-lg p-1.5 transition-shadow" classList={{ "ring-1 ring-primary bg-primary/5": over() }} {...drop}>
      <Button variant="secondary" class="h-9 w-full gap-2" disabled={adding()} title={t("Upload music, or drop it here")} onClick={upload}>
        <Show when={!adding()} fallback={<Icon name="spinner-loader" class="size-4 animate-spin" />}>
          <Icon name="upload" class="size-4" />
        </Show>
        {t("Upload music")}
      </Button>
      <div class="flex items-center gap-3 text-xxs text-muted-foreground" aria-hidden="true">
        <span class="h-px flex-1 bg-border" />
        {t("or")}
        <span class="h-px flex-1 bg-border" />
      </div>
      <div class="flex flex-col gap-1.5">
        <div class="flex gap-1.5">
          <input
            class={`${fieldControl} h-9 min-w-0 flex-1`}
            placeholder={t("YouTube or SoundCloud link")}
            aria-label={t("Paste a YouTube or SoundCloud link")}
            {...linkField}
          />
          <Button variant={linkReady() || fetching() ? "default" : "secondary"} class="h-9 shrink-0 px-3" disabled={fetching() || !linkReady()} onClick={addLink}>
            <Show when={!fetching()} fallback={<Icon name="spinner-loader" class="size-4 animate-spin" />}>
              {t("Add")}
            </Show>
          </Button>
        </div>
        <Show when={fetching()}>
          <p class="text-xxs text-muted-foreground" aria-live="polite">
            {t("Getting the music… A long song takes a few seconds.")}
          </p>
        </Show>
      </div>
      <Show when={songs().length}>
        <FieldGroup label={t("Your music")} class="mt-1 gap-2">
          <ul class="flex max-h-72 flex-col gap-0.5 overflow-y-auto">
            <For each={songs()}>
              {(song) => {
                const inUse = () => props.used === song.id;
                return (
                  <li class="group flex h-8 shrink-0 items-center gap-1 rounded-md pr-1 pl-0.5" classList={{ "bg-accent": inUse(), "hover:bg-accent": !inUse() }}>
                    <button
                      type="button"
                      class="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-ring"
                      aria-label={tryOut.playing() === song.id ? t("Pause") : t("Play")}
                      title={tryOut.playing() === song.id ? t("Pause") : t("Play")}
                      onClick={() => void tryOut.toggle(song.id)}
                    >
                      <Show when={tryOut.playing() === song.id} fallback={<Play class="size-3.5 fill-current" aria-hidden="true" />}>
                        <Pause class="size-3.5 fill-current" aria-hidden="true" />
                      </Show>
                    </button>
                    <button
                      type="button"
                      class="flex h-full min-w-0 flex-1 items-center gap-2 rounded text-left text-xs outline-none focus-ring"
                      aria-pressed={inUse()}
                      title={inUse() ? song.name : props.useLabel}
                      onClick={() => props.target()(song)}
                    >
                      <span class="min-w-0 flex-1 truncate" classList={{ "text-foreground": inUse(), "text-muted-foreground group-hover:text-foreground": !inUse() }}>
                        {song.name}
                      </span>
                      <Show when={inUse()} fallback={<span class="shrink-0 text-xxs tabular-nums text-muted-foreground">{clock(song.seconds)}</span>}>
                        <span class="shrink-0 text-foreground" title={t("On this clip")}>
                          <Icon name="confirm-check" class="size-3.5" />
                        </span>
                      </Show>
                    </button>
                    <button
                      type="button"
                      class="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground opacity-0 outline-none transition-opacity hover:bg-secondary-pressing hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100 focus-ring [@media(hover:none)]:opacity-100"
                      aria-label={t("Remove from your music")}
                      title={t("Remove from your music")}
                      onClick={() => void remove(song)}
                    >
                      <Icon name="trash" class="size-3.5" />
                    </button>
                  </li>
                );
              }}
            </For>
          </ul>
        </FieldGroup>
      </Show>
    </div>
  );
}

function FadeSlider(props: { label: string; value: number; onChange(seconds: number): void }) {
  return (
    <SliderRow
      label={props.label}
      value={props.value}
      min={0}
      max={MOST_FADE_SECONDS}
      step={0.1}
      values={value(props.value ? t("{seconds} s", { seconds: props.value.toFixed(1) }) : t("Off"))}
      onChange={(next) => props.onChange(Math.round(next * 10) / 10)}
    />
  );
}
