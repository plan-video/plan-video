/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Words read aloud on a clip: the hook, texts and captions as they show, and voiceovers typed in at the playhead.

import Play from "lucide-solid/icons/play";
import { For, Show, createMemo, createSignal, type JSX } from "solid-js";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import {
  FieldGroup,
  fieldControlBase,
} from "@/components/publish/controls";
import { Button } from "@/components/ui/button";
import { SliderRow } from "@/components/ui/slider-row";
import { VoicePicker } from "@/components/voice/voice-picker";
import { showUpgradeDialog } from "@/components/upgrade-dialog";
import {
  VOICEOVER_VOLUME,
  captionVoiceLines,
  hookVoiceReady,
  isVoiceover,
  type Voiceover,
} from "@/lib/clip-sound-effects";
import { clock, newImageId, type ClipEdit } from "@/lib/clip-studio";
import { uploadedFile } from "@/lib/clip-uploads";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import {
  MOST_VOICE_CHARACTERS,
  VoiceRefused,
  lastVoice,
  rememberVoice,
  voiceOf,
} from "@/lib/voiceover";

import { textVoiceReady, type ClipText } from "@/lib/clip-texts";

import { madeCaptionVoice, makeClipVoice, unvoicedLines } from "./clip-voice";
import { showInspectorTab } from "./clip-inspector";
import { Section } from "./inspector-parts";

type VoiceProps = {
  clip: ClipEdit;
  update(change: (clip: ClipEdit) => void): void;
  /** The playhead, in broadcast seconds. */
  at: number;
  onSeek(at: number): void;
};

function refused(error: unknown, title: string) {
  if (error instanceof VoiceRefused && error.asked) return;
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof VoiceRefused && error.spent)
    toast(title, {
      description: message,
      action: { label: t("Upgrade"), onClick: showUpgradeDialog },
    });
  else toast.error(title, { description: message });
}

let hearing: HTMLAudioElement | null = null;
/** Plays a voice once, as it's made, so the person hears what they got. */
async function hear(file: string) {
  hearing?.pause();
  const audio = new Audio(URL.createObjectURL(await uploadedFile(file)));
  audio.onended = () => URL.revokeObjectURL(audio.src);
  hearing = audio;
  void audio.play().catch(() => {});
}

/** A text box with the Text to speech button in its bottom row, so the voice sits with the words it reads. */
export function SpokenBox(props: { children: JSX.Element; button: JSX.Element }) {
  return (
    <div class="flex min-w-0 flex-col rounded-md border border-(--border-input) bg-input transition-colors focus-within:border-primary">
      {props.children}
      <div class="flex px-1.5 pb-1.5">{props.button}</div>
    </div>
  );
}

/** For a textarea inside SpokenBox, which draws the border. */
export const spokenTextarea =
  "w-full min-w-0 resize-none bg-transparent px-2 py-1.5 text-xs text-foreground outline-none placeholder:text-muted-foreground";

export function TtsButton(props: {
  on: boolean;
  disabled?: boolean;
  /** Just the icon, for a row with little room. */
  compact?: boolean;
  onChange(on: boolean): void;
}) {
  return (
    <button
      type="button"
      aria-pressed={props.on}
      aria-label={props.compact ? t("Text to speech") : undefined}
      title={props.compact ? t("Text to speech") : undefined}
      disabled={props.disabled}
      class="flex h-6 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full text-xs outline-none transition-colors focus-ring disabled:cursor-not-allowed disabled:opacity-50"
      classList={{
        "w-6": props.compact,
        "px-2": !props.compact,
        "bg-primary text-primary-foreground": props.on,
        "bg-accent text-muted-foreground hover:text-foreground": !props.on,
      }}
      onClick={() => props.onChange(!props.on)}
    >
      <Icon name="volume" class="size-3.5" />
      <Show when={!props.compact}>{t("Text to speech")}</Show>
    </button>
  );
}

/** Which clip's hook voice is being made, kept outside the tab so switching tabs doesn't lose it. */
const [makingHook, setMakingHook] = createSignal<string | null>(null);

async function makeHookVoice(clip: ClipEdit, update: VoiceProps["update"]) {
  const voice = clip.hook.voice?.voice;
  const text = clip.hook.text.trim();
  if (!voice || !text || makingHook() === clip.id) return;
  setMakingHook(clip.id);
  try {
    const made = await makeClipVoice(text, voice);
    // The clip open now may be another, or the voice picked again since.
    update((open) => {
      if (open.id === clip.id && open.hook.voice?.voice === voice)
        open.hook.voice = {
          voice,
          file: made.file,
          text: made.text,
          seconds: made.seconds,
        };
    });
    void hear(made.file);
  } catch (error) {
    refused(error, t("The hook's voice couldn't be made"));
  } finally {
    setMakingHook(null);
  }
}

export function HookVoiceButton(props: VoiceProps) {
  return (
    <TtsButton
      on={!!props.clip.hook.voice}
      onChange={(on) => {
        props.update((clip) => {
          if (on) clip.hook.voice = { voice: lastVoice() };
          else delete clip.hook.voice;
        });
        if (on) showInspectorTab("hook");
      }}
    />
  );
}

/** Under the hook's words: a voice that says them as the hook comes in. */
export function HookVoiceField(props: VoiceProps) {
  const voice = () => props.clip.hook.voice;
  const making = () => makingHook() === props.clip.id;
  /** Picked but not made yet, or made for other words: either way it stays silent until made. */
  const unmade = () =>
    !!voice() && !!props.clip.hook.text.trim() && !hookVoiceReady(props.clip);
  return (
    <>
      <Show when={voice()}>
        {(current) => (
          <FieldGroup
            label={t("Voice")}
            trailing={
              <Show
                when={making()}
                fallback={
                  <Show when={hookVoiceReady(props.clip)}>
                    <button
                      type="button"
                      class="tabular-nums hover:text-foreground focus-ring rounded"
                      title={t("Play it")}
                      onClick={() => void hear(current().file!)}
                    >
                      {clock(current().seconds ?? 0, true)}
                    </button>
                  </Show>
                }
              >
                <span class="flex items-center gap-1">
                  <Icon name="spinner-loader" class="size-3.5 animate-spin" />
                  {t("Making the voice…")}
                </span>
              </Show>
            }
          >
            {/* Picking plays the voice's free sample; the hook's own words are made only on the button, or on export. */}
            <VoicePicker
              compact
              value={current().voice}
              onChange={(id) => {
                rememberVoice(id);
                props.update((clip) => {
                  clip.hook.voice = { voice: id };
                });
              }}
            />
            <Show when={unmade() && !making()}>
              <Show
                when={current().file}
                fallback={
                  <Button
                    variant="secondary"
                    class="mt-1 w-full"
                    onClick={() => void makeHookVoice(props.clip, props.update)}
                  >
                    {t("Make the voice")}
                  </Button>
                }
              >
                <div class="mt-1 flex items-center justify-between gap-2 rounded-md bg-accent px-2 py-1.5 text-xs text-muted-foreground">
                  <span class="min-w-0">
                    {t("The words changed since the voice was made.")}
                  </span>
                  <Button
                    variant="secondary"
                    class="shrink-0"
                    onClick={() => void makeHookVoice(props.clip, props.update)}
                  >
                    {t("Update")}
                  </Button>
                </div>
              </Show>
            </Show>
          </FieldGroup>
        )}
      </Show>
    </>
  );
}

/** Which texts' voices are being made, by id, kept outside the panel so closing it doesn't lose them. */
const [makingTexts, setMakingTexts] = createSignal<ReadonlySet<string>>(
  new Set(),
);

/** Makes a text's voice for its words now; a text too short for it is stretched to fit, so the voice isn't cut off. */
export async function makeTextVoice(
  clip: ClipEdit,
  id: string,
  update: VoiceProps["update"],
) {
  const text = clip.texts?.find((entry) => entry.id === id);
  const voice = text?.voice?.voice;
  const words = text?.text.trim();
  if (!voice || !words || makingTexts().has(id)) return;
  setMakingTexts((now) => new Set(now).add(id));
  try {
    const made = await makeClipVoice(words, voice);
    update((open) => {
      const entry =
        open.id === clip.id
          ? open.texts?.find((other) => other.id === id)
          : undefined;
      if (entry?.voice?.voice !== voice) return;
      entry.voice = {
        voice,
        file: made.file,
        text: made.text,
        seconds: made.seconds,
      };
      entry.seconds = Math.max(
        entry.seconds,
        Math.ceil((made.seconds + 0.3) * 10) / 10,
      );
    });
    void hear(made.file);
  } catch (error) {
    refused(error, t("The text's voice couldn't be made"));
  } finally {
    setMakingTexts((now) => {
      const next = new Set(now);
      next.delete(id);
      return next;
    });
  }
}

export function TextVoiceButton(props: {
  clip: ClipEdit;
  text: ClipText;
  update: VoiceProps["update"];
}) {
  return (
    <TtsButton
      on={!!props.text.voice}
      onChange={(on) => {
        props.update((clip) => {
          const text = clip.texts?.find((entry) => entry.id === props.text.id);
          if (!text) return;
          if (on) text.voice = { voice: lastVoice() };
          else delete text.voice;
        });
      }}
    />
  );
}

/** Under a text's words: a voice that says them as the text comes up. */
export function TextVoiceField(props: {
  clip: ClipEdit;
  text: ClipText;
  update: VoiceProps["update"];
}) {
  const voice = () => props.text.voice;
  const making = () => makingTexts().has(props.text.id);
  const ready = () => textVoiceReady(props.text);
  const unmade = () => !!voice() && !!props.text.text.trim() && !ready();
  const set = (change: (text: ClipText) => void) =>
    props.update((clip) => {
      const text = clip.texts?.find((entry) => entry.id === props.text.id);
      if (text) change(text);
    });
  return (
    <>
      <Show when={voice()}>
        {(current) => (
          <FieldGroup
            label={t("Voice")}
            trailing={
              <Show
                when={making()}
                fallback={
                  <Show when={ready()}>
                    <button
                      type="button"
                      class="tabular-nums hover:text-foreground focus-ring rounded"
                      title={t("Play it")}
                      onClick={() => void hear(current().file!)}
                    >
                      {clock(current().seconds ?? 0, true)}
                    </button>
                  </Show>
                }
              >
                <span class="flex items-center gap-1">
                  <Icon name="spinner-loader" class="size-3.5 animate-spin" />
                  {t("Making the voice…")}
                </span>
              </Show>
            }
          >
            <VoicePicker
              compact
              value={current().voice}
              onChange={(id) => {
                rememberVoice(id);
                set((text) => {
                  text.voice = { voice: id };
                });
              }}
            />
            <Show when={unmade() && !making()}>
              <Show
                when={current().file}
                fallback={
                  <Button
                    variant="secondary"
                    class="mt-1 w-full"
                    onClick={() =>
                      void makeTextVoice(
                        props.clip,
                        props.text.id,
                        props.update,
                      )
                    }
                  >
                    {t("Make the voice")}
                  </Button>
                }
              >
                <div class="mt-1 flex items-center justify-between gap-2 rounded-md bg-accent px-2 py-1.5 text-xs text-muted-foreground">
                  <span class="min-w-0">
                    {t("The words changed since the voice was made.")}
                  </span>
                  <Button
                    variant="secondary"
                    class="shrink-0"
                    onClick={() =>
                      void makeTextVoice(
                        props.clip,
                        props.text.id,
                        props.update,
                      )
                    }
                  >
                    {t("Update")}
                  </Button>
                </div>
              </Show>
            </Show>
            <Show when={ready()}>
              <SliderRow
                label={t("Voice volume")}
                value={Math.round(
                  (props.text.volume ?? VOICEOVER_VOLUME) * 100,
                )}
                min={0}
                max={100}
                values={
                  <span class="text-xs tabular-nums text-foreground">
                    {t("{percent}%", {
                      percent: Math.round(
                        (props.text.volume ?? VOICEOVER_VOLUME) * 100,
                      ),
                    })}
                  </span>
                }
                onChange={(next) =>
                  set((text) => {
                    text.volume = Math.round(next) / 100;
                  })
                }
              />
            </Show>
          </FieldGroup>
        )}
      </Show>
    </>
  );
}

/** Which clip's caption voices are being made, and how far along, kept outside the tab so switching tabs doesn't lose it. */
const [makingCaptions, setMakingCaptions] = createSignal<{
  clip: string;
  done: number;
  of: number;
} | null>(null);

async function makeCaptionVoices(clip: ClipEdit, update: VoiceProps["update"]) {
  const voice = clip.captions.voice?.voice;
  if (!voice || makingCaptions()) return;
  const id = clip.id;
  setMakingCaptions({ clip: id, done: 0, of: unvoicedLines(clip).length });
  // The clip open now may be another, or the voice picked again since.
  const same = (open: ClipEdit) =>
    open.id === id && open.captions.voice?.voice === voice;
  try {
    const made = await madeCaptionVoice(clip, (entry, done, of) => {
      setMakingCaptions({ clip: id, done, of });
      update((open) => {
        if (same(open))
          open.captions.voice!.made = [
            ...(open.captions.voice!.made ?? []),
            entry,
          ];
      });
    });
    update((open) => {
      if (same(open) && made) open.captions.voice!.made = made.made;
    });
  } catch (error) {
    refused(error, t("The captions' voice couldn't be made"));
  } finally {
    setMakingCaptions(null);
  }
}

export function CaptionVoiceButton(props: VoiceProps & { compact?: boolean }) {
  const lines = createMemo(() => captionVoiceLines(props.clip).length);
  return (
    <TtsButton
      compact={props.compact}
      on={!!props.clip.captions.voice}
      disabled={!lines() && !props.clip.captions.voice}
      onChange={(on) => {
        props.update((clip) => {
          if (on) clip.captions.voice = { voice: lastVoice() };
          else delete clip.captions.voice;
        });
        if (on) showInspectorTab("captions");
      }}
    />
  );
}

/** In the Captions tab: a voice that reads each line as it shows. */
export function CaptionVoiceField(props: VoiceProps) {
  const voice = () => props.clip.captions.voice;
  const making = () => {
    const now = makingCaptions();
    return now?.clip === props.clip.id ? now : null;
  };
  const missing = createMemo(() =>
    voice() ? unvoicedLines(props.clip).length : 0,
  );
  const volume = () => voice()?.volume ?? VOICEOVER_VOLUME;
  return (
    <>
      <Show when={voice()}>
        {(current) => (
          <FieldGroup
            label={t("Voice")}
            trailing={
              <Show when={making()}>
                {(now) => (
                  <span class="flex items-center gap-1 tabular-nums">
                    <Icon name="spinner-loader" class="size-3.5 animate-spin" />
                    {t("Making the voices… {done}/{of}", {
                      done: now().done,
                      of: now().of,
                    })}
                  </span>
                )}
              </Show>
            }
          >
            <VoicePicker
              compact
              value={current().voice}
              onChange={(id) => {
                rememberVoice(id);
                props.update((clip) => {
                  clip.captions.voice = {
                    voice: id,
                    ...(clip.captions.voice?.volume !== undefined
                      ? { volume: clip.captions.voice.volume }
                      : {}),
                  };
                });
              }}
            />
            <Show when={missing() && !making()}>
              <Show
                when={current().made?.length}
                fallback={
                  <Button
                    variant="secondary"
                    class="mt-1 w-full"
                    onClick={() =>
                      void makeCaptionVoices(props.clip, props.update)
                    }
                  >
                    {t("Make the voices")}
                  </Button>
                }
              >
                <div class="mt-1 flex items-center justify-between gap-2 rounded-md bg-accent px-2 py-1.5 text-xs text-muted-foreground">
                  <span class="min-w-0">
                    {t(
                      "{count, plural, one {# line changed since the voices were made.} other {# lines changed since the voices were made.}}",
                      { count: missing() },
                    )}
                  </span>
                  <Button
                    variant="secondary"
                    class="shrink-0"
                    onClick={() =>
                      void makeCaptionVoices(props.clip, props.update)
                    }
                  >
                    {t("Update")}
                  </Button>
                </div>
              </Show>
            </Show>
            <Show when={current().made?.length}>
              <SliderRow
                label={t("Voice volume")}
                value={Math.round(volume() * 100)}
                min={0}
                max={100}
                values={
                  <span class="text-xs tabular-nums text-foreground">
                    {t("{percent}%", { percent: Math.round(volume() * 100) })}
                  </span>
                }
                onChange={(next) =>
                  props.update((clip) => {
                    if (clip.captions.voice)
                      clip.captions.voice.volume = Math.round(next) / 100;
                  })
                }
              />
            </Show>
          </FieldGroup>
        )}
      </Show>
    </>
  );
}

/** Words typed in, read aloud from the playhead; the captions show them too. */
export function VoiceoverSection(props: VoiceProps) {
  const [text, setText] = createSignal("");
  const [voice, setVoice] = createSignal(lastVoice());
  const [making, setMaking] = createSignal(false);
  const voiceovers = createMemo(() =>
    (props.clip.effects ?? []).filter(isVoiceover).sort((a, b) => a.at - b.at),
  );
  const volume = () => voiceovers()[0]?.volume ?? VOICEOVER_VOLUME;
  const at = () =>
    Math.round(
      Math.min(props.clip.end - 0.05, Math.max(props.clip.start, props.at)) *
        100,
    ) / 100;

  const add = async () => {
    const words = text().trim();
    if (!words || making()) return;
    const clipId = props.clip.id;
    const start = at();
    setMaking(true);
    try {
      const made = await makeClipVoice(words, voice());
      props.update((clip) => {
        if (clip.id !== clipId) return;
        const entry: Voiceover = {
          id: newImageId(),
          at: start,
          volume: clip.effects?.find(isVoiceover)?.volume ?? VOICEOVER_VOLUME,
          file: made.file,
          name: made.text,
          seconds: made.seconds,
          voice: { voice: voice(), text: made.text, words: made.words },
        };
        clip.effects = [...(clip.effects ?? []), entry];
      });
      setText("");
      void hear(made.file);
    } catch (error) {
      refused(error, t("The voiceover couldn't be made"));
    } finally {
      setMaking(false);
    }
  };

  const remove = (id: string) =>
    props.update((clip) => {
      clip.effects = clip.effects?.filter((effect) => effect.id !== id);
      if (!clip.effects?.length) delete clip.effects;
    });

  return (
    <>
      <Section title={t("Voiceover")}>
        <Show when={voiceovers().length}>
          <FieldGroup label={t("On this clip")} class="gap-2">
            <ul class="flex flex-col gap-1">
              <For each={voiceovers()}>
                {(entry) => (
                  <li class="flex h-8 items-center gap-2 rounded-md bg-accent pl-1 pr-1">
                    <button
                      type="button"
                      class="h-6 shrink-0 rounded px-1.5 text-xs tabular-nums text-muted-foreground outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring"
                      title={t("Go to it")}
                      onClick={() => props.onSeek(entry.at)}
                    >
                      {clock(Math.max(0, entry.at - props.clip.start), true)}
                    </button>
                    <button
                      type="button"
                      class="grid size-6 shrink-0 place-items-center rounded-full text-muted-foreground outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring"
                      aria-label={t("Play it")}
                      title={t("Play it")}
                      onClick={() => void hear(entry.file)}
                    >
                      <Play class="size-3 translate-x-px" fill="currentColor" aria-hidden="true" />
                    </button>
                    <span
                      class="min-w-0 flex-1 truncate text-xs text-foreground"
                      title={entry.voice.text}
                    >
                      {entry.voice.text}
                    </span>
                    <span class="shrink-0 text-xs text-muted-foreground">
                      {voiceOf(entry.voice.voice).name}
                    </span>
                    <button
                      type="button"
                      class="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring"
                      aria-label={t("Remove")}
                      title={t("Remove")}
                      onClick={() => remove(entry.id)}
                    >
                      <Icon name="trash" class="size-3.5" />
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </FieldGroup>
          <SliderRow
            label={t("Voiceover volume")}
            value={Math.round(volume() * 100)}
            min={0}
            max={100}
            values={
              <span class="text-xs tabular-nums text-foreground">
                {t("{percent}%", { percent: Math.round(volume() * 100) })}
              </span>
            }
            onChange={(next) =>
              props.update((clip) => {
                for (const effect of clip.effects ?? [])
                  if (isVoiceover(effect)) effect.volume = Math.round(next) / 100;
              })
            }
          />
        </Show>
        <FieldGroup
          label={t("What the voice says")}
          trailing={
            <Show when={text().length}>
              <span class="tabular-nums">
                {text().length}/{MOST_VOICE_CHARACTERS}
              </span>
            </Show>
          }
        >
          <textarea
            class={cx(fieldControlBase, "min-h-16 resize-none py-1.5")}
            maxLength={MOST_VOICE_CHARACTERS}
            placeholder={t("Type what the voice says")}
            aria-label={t("What the voice says")}
            value={text()}
            onInput={(event) => setText(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey))
                void add();
            }}
          />
        </FieldGroup>
        <FieldGroup label={t("Voice")}>
          <VoicePicker
            value={voice()}
            onChange={(id) => {
              setVoice(id);
              rememberVoice(id);
            }}
          />
        </FieldGroup>
        <Button
          class="w-full"
          disabled={!text().trim() || making()}
          onClick={() => void add()}
        >
          <Show
            when={making()}
            fallback={t("Add voiceover at {time}", {
              time: clock(Math.max(0, at() - props.clip.start), true),
            })}
          >
            <Icon name="spinner-loader" class="size-4 animate-spin" />
            {t("Making the voice…")}
          </Show>
        </Button>
      </Section>
      <ReadAloud {...props} />
    </>
  );
}

/** The captions and hook, read aloud by their own voices, switched on from here as well as from their tabs. */
function ReadAloud(props: VoiceProps) {
  const captions = () => props.clip.captions.on && (!!props.clip.captions.voice || captionVoiceLines(props.clip).length > 0);
  const hook = () => props.clip.hook.on && !!props.clip.hook.text.trim();
  const row = (label: string, tab: "captions" | "hook", voice: string | undefined, button: JSX.Element) => (
    <div class="flex h-9 items-center gap-2 rounded-md bg-accent pr-1.5 pl-1">
      <button
        type="button"
        class="flex h-7 min-w-0 flex-1 items-baseline gap-2 rounded px-1.5 text-left outline-none hover:bg-(--plane-layer-transparent-hover) focus-ring"
        title={t("Open {label}", { label })}
        onClick={() => showInspectorTab(tab)}
      >
        <span class="shrink-0 self-center text-xs text-foreground">{label}</span>
        <Show when={voice}>
          {(id) => <span class="min-w-0 truncate self-center text-xs text-muted-foreground">{voiceOf(id()).name}</span>}
        </Show>
      </button>
      {button}
    </div>
  );
  return (
    <Show when={captions() || hook()}>
      <Section title={t("Read aloud")}>
        <div class="flex flex-col gap-1">
          <Show when={captions()}>{row(t("Captions"), "captions", props.clip.captions.voice?.voice, <CaptionVoiceButton {...props} />)}</Show>
          <Show when={hook()}>{row(t("Hook"), "hook", props.clip.hook.voice?.voice, <HookVoiceButton {...props} />)}</Show>
        </div>
      </Section>
    </Show>
  );
}
