/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Making, changing and deleting the person's own caption and title styles, for every place that lists them.

import { Show, Suspense, createSignal, lazy, type JSX } from "solid-js";
import { toast } from "somoto";

import { MOST_TEXT_STYLES, OWN_PICK, deleteTextStyle, myTextStyles, restoreClipTemplateRows, saveTextStyle, type TextStyleRow } from "@/lib/clip-templates";
import { showClipsOut } from "@/lib/clips-allowance";
import { t } from "@/lib/i18n";
import { paidToolsLocked } from "@/lib/paid-tools";

import type { OwnStyle } from "@/lib/text-styles";
import type { StyleFor } from "./text-style-editor";

const TextStyleEditor = lazy(() => import("./text-style-editor").then((module) => ({ default: module.TextStyleEditor })));

/** A style without a name goes by its place in the list. */
export const ownStyleName = (row: TextStyleRow): string => row.name || t("Style {number}", { number: myTextStyles().indexOf(row) + 1 });

/** `picked` is the style in use, as `own:` and its id when it's one of theirs. A new style is put on with `onPick`, and so is a changed one in use. */
export function createOwnStyleEditor(options: {
  for: StyleFor;
  picked(): string | null;
  picture?(): string | null | undefined;
  onPick(row: TextStyleRow): void;
  onDelete?(row: TextStyleRow): void;
}): { create(): void; edit(row: TextStyleRow): void; dialog(): JSX.Element } {
  const [editing, setEditing] = createSignal<{ row?: TextStyleRow } | null>(null);
  const [opened, setOpened] = createSignal(false);
  const open = (row?: TextStyleRow) => {
    setOpened(true);
    setEditing({ row });
  };

  const save = (style: OwnStyle, name: string) => {
    const id = editing()?.row?.id;
    // Asked before saving: what's wearing the old version matches nothing afterwards.
    const wear = !id || options.picked() === OWN_PICK + id;
    const row = saveTextStyle(style, id, name);
    if (!row) {
      toast.error(t("You can keep up to {count} styles. Delete one to make another.", { count: MOST_TEXT_STYLES }));
      return;
    }
    setEditing(null);
    if (wear) options.onPick(row);
  };

  const remove = () => {
    const row = editing()?.row;
    if (!row) return;
    setEditing(null);
    options.onDelete?.(row);
    const gone = deleteTextStyle(row.id);
    toast(t("Style deleted"), { action: { label: t("Undo"), onClick: () => restoreClipTemplateRows(gone) } });
  };

  const dialog = () => (
    <Show when={opened()}>
      <Suspense>
        <TextStyleEditor
          open={!!editing()}
          for={options.for}
          style={editing()?.row?.style}
          name={editing()?.row?.name ?? ""}
          unnamed={editing()?.row ? ownStyleName(editing()!.row!) : t("Style {number}", { number: myTextStyles().length + 1 })}
          picture={options.picture?.()}
          onSave={save}
          onDelete={editing()?.row ? remove : undefined}
          onClose={() => setEditing(null)}
        />
      </Suspense>
    </Show>
  );

  // Styles made before a downgrade, or before they were paid, can still be used and changed.
  const create = () => (paidToolsLocked() ? void showClipsOut({ code: "own_styles" }) : open());

  return { create, edit: open, dialog };
}
