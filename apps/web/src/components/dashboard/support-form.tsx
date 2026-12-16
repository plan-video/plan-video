/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import CheckLucide from "lucide-solid/icons/check";
import LightbulbLucide from "lucide-solid/icons/lightbulb";
import MessageCircleQuestionLucide from "lucide-solid/icons/message-circle-question-mark";
import TriangleAlertLucide from "lucide-solid/icons/triangle-exclamation-point";
import { For, Show, createSignal, type JSX } from "solid-js";

import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from "@/components/ui/popover";
import { useAuth } from "@/context/auth";
import { askForAccount } from "@/lib/guest";
import { msg, t } from "@/lib/i18n";
import { site } from "@/lib/site";
import { COMMUNITY_URL, DOCS_URL } from "@/lib/site-links";
import { supabase } from "@/lib/supabase";

type Kind = "bug" | "feature" | "other";

const KINDS: { id: Kind; label: string; hint: string; icon: (props: { class?: string; "stroke-width"?: number }) => JSX.Element }[] = [
  { id: "bug", label: msg("Bug"), hint: msg("What were you doing, what did you expect, and what happened instead?"), icon: TriangleAlertLucide },
  { id: "feature", label: msg("Idea"), hint: msg("What are you trying to do, and where does plan.video get in the way?"), icon: LightbulbLucide },
  { id: "other", label: msg("Question"), hint: msg("What can we help with?"), icon: MessageCircleQuestionLucide },
];

/** The publisher's limits (services/publisher/support.mjs). */
const MESSAGE_MIN = 10;
const MESSAGE_MAX = 5000;

function browserName() {
  const agent = navigator.userAgent;
  const browser =
    /Edg\/([\d]+)/.exec(agent)?.[0].replace("Edg/", "Edge ") ??
    /OPR\/([\d]+)/.exec(agent)?.[0].replace("OPR/", "Opera ") ??
    /Firefox\/([\d]+)/.exec(agent)?.[0].replace("/", " ") ??
    /Chrome\/([\d]+)/.exec(agent)?.[0].replace("/", " ") ??
    (/Version\/([\d.]+).*Safari/.exec(agent) ? `Safari ${/Version\/([\d.]+)/.exec(agent)?.[1]}` : "");
  const system = /Mac OS X|Windows|Android|iPhone|iPad|Linux|CrOS/.exec(agent)?.[0].replace("Mac OS X", "macOS").replace("CrOS", "ChromeOS") ?? "";
  return [browser, system].filter(Boolean).join(", ") || agent.slice(0, 120);
}

/** Held by whoever shows the form, so a draft outlives the popover closing. */
export function createSupportDraft() {
  const [kind, setKind] = createSignal<Kind>("bug");
  const [message, setMessage] = createSignal("");
  const [email, setEmail] = createSignal("");
  const [sending, setSending] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [sent, setSent] = createSignal<string | null>(null);
  return { kind, setKind, message, setMessage, email, setEmail, sending, setSending, error, setError, sent, setSent };
}

export type SupportDraft = ReturnType<typeof createSupportDraft>;

export function DashboardSupportForm(props: { draft: SupportDraft; class?: string }) {
  const auth = useAuth();
  const draft = props.draft;
  const accountEmail = () => auth.user()?.email ?? "";
  const replyTo = () => (accountEmail() || draft.email()).trim();
  const hint = () => t(KINDS.find((item) => item.id === draft.kind())!.hint);

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (draft.sending()) return;
    if (auth.isGuest()) return askForAccount({ reason: "support" });
    const address = replyTo();
    if (!/^\S+@\S+\.\S+$/.test(address)) return draft.setError(t("Enter the email address we should reply to."));
    if ([...draft.message().trim()].length < MESSAGE_MIN) return draft.setError(t("Tell us a little more, so we can help."));
    draft.setError(null);
    draft.setSending(true);
    try {
      const session = supabase ? (await supabase.auth.getSession()).data.session : null;
      const response = await fetch("/api/publisher/support", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({
          kind: draft.kind(),
          email: address,
          message: draft.message(),
          page: location.pathname,
          browser: browserName(),
          language: document.documentElement.lang,
        }),
      });
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        draft.setError(payload?.error ? t(payload.error) : t("Your message couldn't be sent right now. Try again in a minute."));
        return;
      }
      draft.setSent(address);
      draft.setMessage("");
    } catch {
      draft.setError(t("Couldn't reach plan.video. Check the connection and try again."));
    } finally {
      draft.setSending(false);
    }
  };

  return (
    <Show
      when={!draft.sent()}
      fallback={
        <div class={`flex flex-col items-center gap-1 px-4 py-6 text-center ${props.class ?? ""}`} role="status">
          <span class="mb-2 grid size-9 place-items-center rounded-full bg-(--plane-accent-primary) text-white">
            <CheckLucide class="size-4" />
          </span>
          <p class="text-sm font-medium text-(--plane-text-primary)">{t("Thanks, it's sent")}</p>
          <p class="max-w-[26em] text-xs leading-5 text-balance text-(--plane-text-tertiary)">
            {t("We'll reply to {email}, usually within a day or two.", { email: draft.sent()! })}
          </p>
          <Button type="button" variant="secondary" class="mt-3" onClick={() => draft.setSent(null)}>
            {t("Send another")}
          </Button>
        </div>
      }
    >
      <form class={`flex flex-col gap-3 ${props.class ?? ""}`} onSubmit={(event) => void submit(event)} novalidate>
        <div role="radiogroup" aria-label={t("What's it about?")} class="grid grid-cols-3 gap-1">
          <For each={KINDS}>
            {(item) => (
              <label
                class="flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-md px-1.5 text-xs font-medium ring-1 ring-(--plane-border-subtle-1) transition-colors has-focus-visible:ring-(--plane-border-strong)"
                classList={{
                  "bg-(--plane-layer-3) text-(--plane-text-primary)": draft.kind() === item.id,
                  "text-(--plane-text-tertiary) hover:text-(--plane-text-primary)": draft.kind() !== item.id,
                }}
              >
                <input type="radio" name="support-kind" value={item.id} class="sr-only" checked={draft.kind() === item.id} onChange={() => draft.setKind(item.id)} />
                <item.icon class="size-[15px] shrink-0" stroke-width={1.75} />
                <span class="truncate">{t(item.label)}</span>
              </label>
            )}
          </For>
        </div>
        <Show when={!accountEmail() && !auth.isGuest()}>
          <input
            type="email"
            autocomplete="email"
            aria-label={t("Your email")}
            placeholder={t("Your email")}
            value={draft.email()}
            onInput={(event) => draft.setEmail(event.currentTarget.value)}
            class="h-8 w-full rounded-md bg-(--plane-layer-1) px-2.5 text-[13px] text-(--plane-text-primary) ring-1 ring-(--plane-border-subtle-1) outline-none placeholder:text-(--plane-text-placeholder) focus:ring-(--plane-border-strong)"
          />
        </Show>
        <textarea
          aria-label={t("Message")}
          placeholder={hint()}
          maxLength={MESSAGE_MAX}
          rows={5}
          value={draft.message()}
          onInput={(event) => {
            draft.setMessage(event.currentTarget.value);
            draft.setError(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) event.currentTarget.form?.requestSubmit();
          }}
          class="min-h-24 w-full resize-y rounded-md bg-(--plane-layer-1) px-2.5 py-2 text-[13px] leading-5 text-(--plane-text-primary) ring-1 ring-(--plane-border-subtle-1) outline-none placeholder:text-(--plane-text-placeholder) focus:ring-(--plane-border-strong)"
        />
        <Show when={draft.error()}>
          <p role="alert" class="text-xs leading-5 text-(--plane-danger-text)">{draft.error()}</p>
        </Show>
        <div class="flex justify-end">
          <Button type="submit" disabled={draft.sending()}>
            {draft.sending() ? t("Sending…") : t("Send")}
          </Button>
        </div>
      </form>
    </Show>
  );
}

function FooterLink(props: { href: string; children: JSX.Element }) {
  return (
    <a href={props.href} target="_blank" rel="noopener" class="flex items-center gap-1 rounded-sm outline-none hover:text-(--plane-text-primary) focus-ring">
      {props.children}
      <PlaneIcon name="external" class="size-3" />
    </a>
  );
}

export function DashboardSupportButton() {
  const draft = createSupportDraft();
  const [open, setOpen] = createSignal(false);

  return (
    <Popover
      placement="bottom-end"
      open={open()}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next && draft.sent()) draft.setSent(null);
      }}
    >
      <PopoverTrigger
        as="button"
        type="button"
        class="mr-1 flex h-7 shrink-0 items-center gap-1.5 rounded-md bg-(--plane-layer-1) px-2.5 text-[13px] font-medium text-(--plane-text-primary) ring-1 ring-(--plane-border-subtle-1) outline-none press hover:bg-(--plane-layer-1-hover) focus-ring data-expanded:bg-(--plane-layer-transparent-active)"
      >
        <PlaneIcon name="support" class="size-3.5 text-(--plane-text-secondary)" />
        {t("Support")}
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent class="w-80 rounded-xl border-(--plane-border-strong) p-0">
          <div class="px-3.5 pt-3">
            <p class="text-sm font-medium text-(--plane-text-primary)">{t("How can we help?")}</p>
          </div>
          <DashboardSupportForm draft={draft} class="p-3.5" />
          <div class="flex items-center gap-4 border-t border-(--plane-border-subtle) px-3.5 py-2.5 text-xs text-(--plane-text-tertiary)">
            <Show when={site}>
              <FooterLink href={DOCS_URL}>{t("Docs")}</FooterLink>
            </Show>
            <FooterLink href={COMMUNITY_URL}>{t("Discord community")}</FooterLink>
          </div>
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}
