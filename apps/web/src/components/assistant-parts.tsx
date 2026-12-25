/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// How an answer looks, for the dashboard's Assistant and the editor's.

import CheckLucide from "lucide-solid/icons/check";
import XLucide from "lucide-solid/icons/x";
import { For, Match, Show, Switch } from "solid-js";

import { Markdown } from "@/agent-chat/markdown";
import { Shimmer } from "@/ai-editor/elements";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";

import type { StepStatus } from "@/lib/agent-tools";

/** Nothing in it loads from elsewhere. */
export function Prose(props: { text: string }) {
  return (
    <div class="assistant-prose text-(--plane-text-primary)">
      <Markdown text={props.text} local />
    </div>
  );
}

export type StepView = { name: string; status: StepStatus | "thinking" };

/** Each state has its own shape, so it reads without colour. */
export function StepMark(props: { status: StepView["status"] }) {
  return (
    <Switch>
      <Match when={props.status === "done"}>
        <span class="grid size-4 shrink-0 place-items-center rounded-full bg-(--plane-layer-3) text-(--plane-text-secondary)">
          <CheckLucide class="size-2.5" stroke-width={3} aria-hidden="true" />
        </span>
      </Match>
      <Match when={props.status === "error"}>
        <span class="grid size-4 shrink-0 place-items-center rounded-full bg-(--plane-danger-subtle) text-(--plane-danger-text)">
          <XLucide class="size-2.5" stroke-width={3} aria-hidden="true" />
        </span>
      </Match>
      <Match when={props.status === "running"}>
        <span class="size-4 shrink-0 animate-spin rounded-full border-[1.5px] border-(--plane-border-strong) border-t-(--plane-accent-primary) motion-reduce:animate-none" />
      </Match>
      <Match when={props.status === "waiting"}>
        <span class="grid size-4 shrink-0 place-items-center rounded-full border-[1.5px] border-(--plane-accent-primary)">
          <span class="size-1.5 rounded-full bg-(--plane-accent-primary)" />
        </span>
      </Match>
      <Match when={props.status === "thinking"}>
        <span class="grid size-4 shrink-0 place-items-center">
          <span class="size-1.5 animate-pulse rounded-full bg-(--plane-text-tertiary) motion-reduce:animate-none" />
        </span>
      </Match>
    </Switch>
  );
}

export function Steps(props: { steps: readonly StepView[]; label(name: string, status: StepStatus): string }) {
  return (
    <ol class="flex flex-col" aria-label={t("What the Assistant did")}>
      <For each={props.steps}>
        {(step, index) => {
          const moving = () => step.status === "running" || step.status === "thinking";
          return (
            <li class="relative flex h-6 items-center gap-2.5 text-[12px] leading-5">
              <StepMark status={step.status} />
              <Show when={index() < props.steps.length - 1}>
                <span aria-hidden="true" class="absolute top-5 left-[7.5px] h-2 w-px bg-(--plane-border-subtle)" />
              </Show>
              <Show
                when={moving()}
                fallback={
                  <span
                    class={cx(
                      "min-w-0 truncate",
                      step.status === "error" && "text-(--plane-danger-text)",
                      step.status === "waiting" && "text-(--plane-text-secondary)",
                      step.status === "done" && "text-(--plane-text-tertiary)",
                    )}
                  >
                    {t(props.label(step.name, step.status as StepStatus))}
                  </span>
                }
              >
                <span class="min-w-0 truncate">
                  <Shimmer>{step.status === "thinking" ? t("Thinking") : t(props.label(step.name, "running"))}</Shimmer>
                </span>
              </Show>
            </li>
          );
        }}
      </For>
    </ol>
  );
}

export type AnswerGroup = { kind: "text"; text: string } | { kind: "steps"; steps: StepView[] };
export type ShownPart = { kind: "text"; text: string } | { kind: "tool"; name: string; status: StepView["status"] };

export function grouped(parts: readonly ShownPart[]): AnswerGroup[] {
  const groups: AnswerGroup[] = [];
  for (const part of parts) {
    const last = groups[groups.length - 1];
    if (part.kind === "text") groups.push({ kind: "text", text: part.text });
    else if (last?.kind === "steps") last.steps.push({ name: part.name, status: part.status });
    else groups.push({ kind: "steps", steps: [{ name: part.name, status: part.status }] });
  }
  return groups;
}
