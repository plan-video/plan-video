/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, on, onMount } from "solid-js";

import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";

/** The names fillWords (lib/vod-thumb-bold.ts) fills in, in the order they're offered; "short" is a thumbnail's alone. */
const TOKENS = [
  { name: "title", label: msg("Stream title") },
  { name: "game", label: msg("Game") },
  { name: "date", label: msg("Date") },
  { name: "part", label: msg("Part") },
  { name: "channel", label: msg("Channel") },
  { name: "short", label: msg({ message: "Title, shortened", context: "The part of a stream's title that goes on its thumbnail" }) },
] as const;
const TOKEN = /\{(title|game|date|part|channel|short)\}/g;
const PILL = "mx-px inline-block rounded-sm bg-(--plane-accent-subtle) px-1 py-px align-baseline text-xs font-medium text-(--plane-accent-primary) select-none";

function pill(name: string): HTMLElement {
  const span = document.createElement("span");
  span.contentEditable = "false";
  span.dataset.token = name;
  span.className = PILL;
  span.textContent = t(TOKENS.find((one) => one.name === name)!.label);
  return span;
}

// Firefox won't put the caret after a non-editable last child, so a field ending in a pill gets an invisible character after it there.
const SLIP = typeof navigator !== "undefined" && navigator.userAgent.includes("Firefox") ? "\u200b" : "";

function endAfterPill(box: HTMLElement): Node | null {
  if (!SLIP || !(box.lastChild instanceof HTMLElement) || !box.lastChild.dataset.token) return null;
  const slip = document.createTextNode(SLIP);
  box.append(slip);
  return slip;
}

function draw(box: HTMLElement, value: string) {
  box.replaceChildren();
  let at = 0;
  for (const match of value.matchAll(TOKEN)) {
    if (match.index > at) box.append(value.slice(at, match.index));
    box.append(pill(match[1]));
    at = match.index + match[0].length;
  }
  if (at < value.length) box.append(value.slice(at));
  endAfterPill(box);
}

function read(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (!(node instanceof HTMLElement)) return "";
  if (node.dataset.token) return `{${node.dataset.token}}`;
  if (node.tagName === "BR") return "\n";
  const inner = Array.from(node.childNodes, read).join("");
  // Browsers wrap a typed line in a <div> in some cases.
  return node.tagName === "DIV" && node.previousSibling ? `\n${inner}` : inner;
}

/** A title or description template whose {title}, {game}… show as named pills, with buttons to add them. `bare`: the field alone, beside a name of its own, heard from as it's typed in. */
export function TemplateField(props: { label: string; bare?: boolean; value: string; maxLength: number; multiline?: boolean; insert?: boolean; placeholder?: string; onChange(value: string): void }) {
  let box!: HTMLDivElement;
  const text = () => {
    const value = Array.from(box.childNodes, read).join("").replace(/\u00a0/g, " ").replace(/\u200b/g, "");
    return (props.multiline ? value : value.replace(/\n/g, " ")).slice(0, props.maxLength);
  };
  const save = () => {
    const value = text();
    if (value !== props.value) props.onChange(value);
    return value;
  };
  // Braces typed by hand become pills once the field is left.
  const commit = () => draw(box, save());
  onMount(() => {
    // Firefox before 136 has no plaintext-only; paste and Enter are handled here either way.
    if (!box.isContentEditable) box.contentEditable = "true";
  });
  createEffect(on(() => props.value, (value) => {
    if (document.activeElement !== box || text() !== value) draw(box, value);
  }));

  const add = (name: string) => {
    const selection = getSelection();
    if (document.activeElement !== box || !selection?.rangeCount || !box.contains(selection.anchorNode)) {
      box.focus();
      selection?.selectAllChildren(box);
      selection?.collapseToEnd();
    }
    const range = getSelection()!.getRangeAt(0);
    range.deleteContents();
    const node = pill(name);
    range.insertNode(node);
    range.setStartAfter(endAfterPill(box) ?? node);
    range.collapse(true);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
    save();
  };

  return (
    <div class={props.bare ? "min-w-0 flex-1" : "flex flex-col gap-1.5"}>
      <Show when={!props.bare}>
        <span class="text-[13px] leading-5 font-medium text-(--plane-text-secondary)">{props.label}</span>
      </Show>
      <div
        ref={box}
        role="textbox"
        aria-label={props.label}
        aria-multiline={props.multiline ? "true" : "false"}
        contentEditable="plaintext-only"
        data-placeholder={props.placeholder ?? ""}
        class={cx(
          "w-full rounded-md px-2 py-1 text-xs leading-5 break-words whitespace-pre-wrap text-foreground outline-none focus-ring empty:before:text-(--plane-text-placeholder) empty:before:content-[attr(data-placeholder)]",
          props.multiline ? "min-h-20 border border-input py-1.5 dark:bg-input/30" : props.bare ? "min-h-7 bg-foreground/6 transition-colors hover:bg-foreground/8 pointer-coarse:min-h-9 pointer-coarse:py-2" : "min-h-7 bg-input",
        )}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter" && !props.multiline) event.preventDefault();
        }}
        onPaste={(event) => {
          event.preventDefault();
          const pasted = event.clipboardData?.getData("text/plain") ?? "";
          document.execCommand("insertText", false, props.multiline ? pasted : pasted.replace(/\s*\n\s*/g, " "));
        }}
        onInput={() => props.bare && save()}
        onBlur={commit}
      />
      <Show when={props.insert}>
        <div class="flex flex-wrap items-center gap-1.5 text-xs text-(--plane-text-placeholder)">
          {t("Add")}
          <For each={TOKENS.filter((one) => one.name !== "short")}>
            {(token) => (
              <button
                type="button"
                class="h-6 rounded-md border border-(--plane-border-subtle) px-2 text-(--plane-text-secondary) outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary) focus-ring"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => add(token.name)}
              >
                {t(token.label)}
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
