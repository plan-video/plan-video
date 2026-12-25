/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createSignal } from "solid-js";
import { createStore, reconcile, unwrap } from "solid-js/store";

import { cadencePhrase, localDateKey } from "@/components/calendar/utils";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { TimePicker } from "@/components/publish/date-time-picker";
import { PlatformPicker, Segmented, fieldControl, fieldControlBase } from "@/components/publish/controls";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogPortal } from "@/components/ui/dialog";
import { cx } from "@/lib/cva";
import { intlLocale, msg, t } from "@/lib/i18n";
import { createTemplate, updateTemplate, type PostTemplate, type TemplateDraft, type TemplateWhen } from "@/lib/post-templates";
import { SOCIAL_PLATFORMS, captionLength, hashtagCount, listNames } from "@/lib/social";
import { VAULT_KINDS, createVaultItem, normalizeHashtags, updateVaultItem, vaultKind, type VaultDraft, type VaultKind } from "@/lib/vault";

export type EditingText = { id: string | null; draft: VaultDraft };
export type EditingTemplate = { id: string | null; draft: TemplateDraft };

const TITLE_PLACEHOLDER: Record<VaultKind, string> = {
  caption: msg("Product launch"),
  hashtags: msg("Gaming"),
  snippet: msg("Link in bio"),
};

const BODY_PLACEHOLDER: Record<VaultKind, string> = {
  caption: msg("Write the caption the way you post it."),
  hashtags: msg("gaming, #fps clips highlights"),
  snippet: msg("Follow for more. Link in bio."),
};

const KIND_WORDS: Record<VaultKind, { add: string; edit: string }> = {
  caption: { add: msg("New caption"), edit: msg("Edit caption") },
  hashtags: { add: msg("New hashtag set"), edit: msg("Edit hashtag set") },
  snippet: { add: msg("New snippet"), edit: msg("Edit snippet") },
};

export function tooLongFor(body: string): string[] {
  const length = captionLength(body);
  const tags = hashtagCount(body);
  return SOCIAL_PLATFORMS.filter(
    (platform) => length > platform.captionLimit || (platform.maxHashtags !== undefined && tags > platform.maxHashtags),
  ).map((platform) => platform.name);
}

export function TextEditor(props: { editing: EditingText; onClose(): void; onCreated(id: string): void; onDelete(id: string): void }) {
  const [draft, setDraft] = createStore<VaultDraft>({ ...props.editing.draft });
  const [error, setError] = createSignal<string | null>(null);
  let body: HTMLTextAreaElement | undefined;
  const isNew = () => props.editing.id === null;
  const kind = () => vaultKind(draft.kind);

  const tags = () => (draft.kind === "hashtags" ? normalizeHashtags(draft.body) : "");
  const tagCount = () => hashtagCount(draft.kind === "hashtags" ? tags() : draft.body);
  const misfits = () => tooLongFor(draft.kind === "hashtags" ? tags() : draft.body);
  const tightest = () => SOCIAL_PLATFORMS.reduce((low, platform) => (platform.captionLimit < low.captionLimit ? platform : low));

  const save = () => {
    const id = props.editing.id;
    if (id === null) {
      const made = createVaultItem(draft);
      if ("error" in made) return setError(made.error);
      props.onCreated(made.id);
    } else {
      const failed = updateVaultItem(id, draft);
      if (failed) return setError(failed);
    }
    props.onClose();
  };

  const remove = () => {
    if (props.editing.id === null) return;
    props.onDelete(props.editing.id);
    props.onClose();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      save();
    }
  };

  return (
    <Dialog open preventScroll={false} onOpenChange={(open) => !open && props.onClose()}>
      <DialogPortal>
        <DialogContent
          showCloseButton={false}
          class="flex w-[520px] max-w-11/12 flex-col gap-0 overflow-hidden rounded-xl border-border p-0"
          onKeyDown={onKeyDown}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            body?.focus();
          }}
        >
          <div class="flex h-11 items-center gap-2 border-b border-border pl-4 pr-1.5">
            <p class="min-w-0 flex-1 truncate text-xs text-foreground">
              {isNew() ? t(KIND_WORDS[kind().id].add) : t(KIND_WORDS[kind().id].edit)}
            </p>
            <Button size="icon-square" variant="ghost" aria-label={t("Close")} onClick={() => props.onClose()}>
              <Icon name="close-remove" class="text-foreground" />
            </Button>
          </div>

          <div class="flex flex-col gap-4 px-4 py-4">
            <Segmented
              label={t("Kind")}
              options={VAULT_KINDS.map((option) => ({ id: option.id, label: option.singular }))}
              value={draft.kind}
              onChange={(next) => {
                setDraft("kind", next);
                setError(null);
              }}
            />

            <label class="flex flex-col gap-1">
              <span class="text-xs text-muted-foreground">{t("Name")}</span>
              <input
                class={fieldControl}
                placeholder={t(TITLE_PLACEHOLDER[draft.kind])}
                value={draft.title}
                onInput={(event) => setDraft("title", event.currentTarget.value)}
              />
            </label>

            <label class="flex flex-col gap-1">
              <span class="flex items-center justify-between text-xs text-muted-foreground">
                {draft.kind === "hashtags" ? t("Hashtags") : t("Text")}
                <Show
                  when={draft.kind !== "hashtags"}
                  fallback={<span class="tabular-nums">{t("{count, plural, one {# hashtag} other {# hashtags}}", { count: tagCount() })}</span>}
                >
                  <span class="tabular-nums">
                    {t("{count, plural, one {{number} character} other {{number} characters}}", {
                      count: captionLength(draft.body),
                      number: captionLength(draft.body).toLocaleString(intlLocale()),
                    })}
                  </span>
                </Show>
              </span>
              <textarea
                ref={body}
                class={cx(fieldControlBase, "min-h-40 resize-y py-2 leading-relaxed")}
                placeholder={t(BODY_PLACEHOLDER[draft.kind])}
                value={draft.body}
                onInput={(event) => {
                  setDraft("body", event.currentTarget.value);
                  setError(null);
                }}
              />
            </label>

            <Show when={draft.kind === "hashtags" && tags()}>
              <div class="flex flex-col gap-1.5">
                <span class="text-xs text-muted-foreground">{t("Saved as")}</span>
                <div class="flex flex-wrap gap-1">
                  <For each={tags().split(" ")}>
                    {(tag) => <span class="rounded-md bg-primary/12 px-1.5 py-0.5 text-xs text-primary">{tag}</span>}
                  </For>
                </div>
              </div>
            </Show>

            <Show when={draft.kind === "hashtags" && !tags()}>
              <p class="text-xs text-muted-foreground">{t("Separate them with spaces or commas. The # is added for you.")}</p>
            </Show>

            <Show when={draft.kind !== "hashtags" && draft.body.trim()}>
              <p
                class="text-xs"
                classList={{
                  "text-meter-yellow": captionLength(draft.body) > tightest().captionLimit,
                  "text-muted-foreground": captionLength(draft.body) <= tightest().captionLimit,
                }}
              >
                {captionLength(draft.body) <= tightest().captionLimit
                  ? t("Fits every platform, {platform} included.", { platform: tightest().name })
                  : t("Too long for {platforms}.", { platforms: misfits().join(", ") })}
              </p>
            </Show>

            <Show when={draft.kind === "hashtags" && misfits().length}>
              <p class="text-xs text-meter-yellow">{t("More hashtags than {platforms} allows.", { platforms: misfits().join(", ") })}</p>
            </Show>

            <Show when={error()}>
              <p class="text-xs text-destructive">{t(error() ?? "")}</p>
            </Show>
          </div>

          <div class="flex items-center gap-2 border-t border-border px-4 py-3">
            <Show when={!isNew()}>
              <Button variant="ghost" class="-ml-2 text-destructive" onClick={remove}>
                {t("Delete")}
              </Button>
            </Show>
            <span class="flex-1" />
            <Button variant="secondary" onClick={() => props.onClose()}>
              {t("Cancel")}
            </Button>
            <Button class="px-3" disabled={!draft.body.trim()} onClick={save}>
              {isNew() ? t("Save") : t("Save changes")}
            </Button>
          </div>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

const WHEN_OPTIONS: { id: TemplateWhen; label: string }[] = [
  { id: "none", label: msg("No set time") },
  { id: "time", label: msg("At a time") },
  { id: "queue", label: msg({ message: "Auto-schedule", context: "short label" }) },
];

function repeatLabel(repeat: string): string | null {
  return repeat ? cadencePhrase(repeat, localDateKey(new Date())) : null;
}

export function whenLabel(template: Pick<PostTemplate, "when" | "time" | "repeat">): string {
  if (template.when === "queue") return t("Next free time");
  if (template.when === "none") return t("No set time");
  const repeats = repeatLabel(template.repeat);
  return repeats ? t("At {time}, {repeats}", { time: template.time, repeats }) : t("At {time}", { time: template.time });
}

export function copyDraft(template: TemplateDraft): TemplateDraft {
  return structuredClone({
    name: template.name,
    platforms: [...template.platforms],
    accounts: unwrap(template.accounts),
    caption: template.caption,
    overrides: unwrap(template.overrides),
    settings: unwrap(template.settings),
    signature: template.signature,
    thread: unwrap(template.thread),
    when: template.when,
    time: template.time,
    repeat: template.repeat,
  });
}

export function TemplateEditor(props: { editing: EditingTemplate; onClose(): void; onCreated(id: string): void; onDelete(id: string): void }) {
  const [draft, setDraft] = createStore<TemplateDraft>(copyDraft(props.editing.draft));
  const [error, setError] = createSignal<string | null>(null);
  let name: HTMLInputElement | undefined;
  const isNew = () => props.editing.id === null;
  const own = () => draft.platforms.filter((id) => draft.overrides[id] !== undefined);

  const save = () => {
    const id = props.editing.id;
    if (id === null) {
      const made = createTemplate(draft);
      if ("error" in made) return setError(made.error);
      props.onCreated(made.id);
    } else {
      const failed = updateTemplate(id, draft);
      if (failed) return setError(failed);
    }
    props.onClose();
  };

  const remove = () => {
    if (props.editing.id === null) return;
    props.onDelete(props.editing.id);
    props.onClose();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      save();
    }
  };

  return (
    <Dialog open preventScroll={false} onOpenChange={(open) => !open && props.onClose()}>
      <DialogPortal>
        <DialogContent
          showCloseButton={false}
          class="flex max-h-[min(720px,90vh)] w-[600px] max-w-11/12 flex-col gap-0 overflow-hidden rounded-xl border-border p-0"
          onKeyDown={onKeyDown}
          onOpenAutoFocus={(event: Event) => {
            event.preventDefault();
            name?.focus();
          }}
        >
          <div class="flex h-11 shrink-0 items-center gap-2 border-b border-border pl-4 pr-1.5">
            <p class="min-w-0 flex-1 truncate text-xs text-foreground">{isNew() ? t("New template") : t("Edit template")}</p>
            <Button size="icon-square" variant="ghost" aria-label={t("Close")} onClick={() => props.onClose()}>
              <Icon name="close-remove" class="text-foreground" />
            </Button>
          </div>

          <div class="flex min-h-0 flex-col gap-4 overflow-y-auto px-4 py-4">
            <label class="flex flex-col gap-1">
              <span class="text-xs text-muted-foreground">{t("Name")}</span>
              <input
                ref={name}
                class={fieldControl}
                placeholder={t("Weekly clip")}
                value={draft.name}
                onInput={(event) => {
                  setDraft("name", event.currentTarget.value);
                  setError(null);
                }}
              />
            </label>

            <div class="flex flex-col gap-1.5">
              <span class="text-xs text-muted-foreground">{t("Post to")}</span>
              <PlatformPicker
                value={draft.platforms}
                accounts={draft.accounts}
                onChange={(ids, accounts) => {
                  setDraft("platforms", ids);
                  setDraft("accounts", reconcile(accounts));
                  setError(null);
                }}
              />
            </div>

            <label class="flex flex-col gap-1">
              <span class="flex items-center justify-between text-xs text-muted-foreground">
                {t("Caption")}
                <span class="tabular-nums">
                  {t("{count, plural, one {{number} character} other {{number} characters}}", {
                    count: captionLength(draft.caption),
                    number: captionLength(draft.caption).toLocaleString(intlLocale()),
                  })}
                </span>
              </span>
              <textarea
                class={cx(fieldControlBase, "min-h-32 resize-y py-2 leading-relaxed")}
                placeholder={t("Write the caption the posts start with. You can change it on each post.")}
                value={draft.caption}
                onInput={(event) => {
                  setDraft("caption", event.currentTarget.value);
                  setError(null);
                }}
              />
            </label>
            <Show when={own().length}>
              <p class="-mt-2 text-xs text-muted-foreground">
                {t(
                  "{count, plural, one {{names} keeps a caption of its own, from the post it was saved from.} other {{names} keep captions of their own, from the post it was saved from.}}",
                  { count: own().length, names: listNames(own()) },
                )}
              </p>
            </Show>
            <Show when={draft.thread.length}>
              <p class="-mt-2 flex items-center gap-1 text-xs text-muted-foreground">
                <span class="min-w-0 flex-1">
                  {t("{count, plural, one {Keeps a thread of # follow-up, from the post it was saved from.} other {Keeps a thread of # follow-ups, from the post it was saved from.}}", {
                    count: draft.thread.length,
                  })}
                </span>
                <button type="button" class="shrink-0 rounded-md text-foreground underline-offset-2 hover:underline focus-ring" onClick={() => setDraft("thread", [])}>
                  {t("Remove")}
                </button>
              </p>
            </Show>

            <div class="flex flex-col gap-1.5">
              <span class="text-xs text-muted-foreground">{t("Goes out")}</span>
              <div class="flex items-center gap-2">
                <Segmented label={t("Goes out")} class="flex-1" options={WHEN_OPTIONS} value={draft.when} onChange={(next) => setDraft("when", next)} />
                <Show when={draft.when === "time"}>
                  <div class="w-32 shrink-0">
                    <TimePicker label={t("Time")} value={draft.time} onChange={(time) => setDraft("time", time)} />
                  </div>
                </Show>
              </div>
              <Show when={draft.when === "time" && draft.repeat}>
                <p class="flex items-center gap-1 text-xs text-muted-foreground">
                  <span class="min-w-0 flex-1 truncate">{t("Repeats {repeats}.", { repeats: repeatLabel(draft.repeat) })}</span>
                  <button type="button" class="rounded-md text-foreground underline-offset-2 hover:underline focus-ring" onClick={() => setDraft("repeat", "")}>
                    {t("Post once")}
                  </button>
                </p>
              </Show>
              <Show when={draft.when === "queue"}>
                <p class="text-xs text-muted-foreground">{t("Each post takes the next free time in Auto-schedule.")}</p>
              </Show>
            </div>

            <Show when={error()}>
              <p class="text-xs text-destructive">{t(error() ?? "")}</p>
            </Show>
          </div>

          <div class="flex shrink-0 items-center gap-2 border-t border-border px-4 py-3">
            <Show when={!isNew()}>
              <Button variant="ghost" class="-ml-2 text-destructive" onClick={remove}>
                {t("Delete")}
              </Button>
            </Show>
            <span class="flex-1" />
            <Button variant="secondary" onClick={() => props.onClose()}>
              {t("Cancel")}
            </Button>
            <Button class="px-3" disabled={!draft.name.trim()} onClick={save}>
              {isNew() ? t("Save") : t("Save changes")}
            </Button>
          </div>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
