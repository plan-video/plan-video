/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { renamingFolder, setRenamingFolder } from "@/components/dashboard/library-actions";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { renameLibraryFolder, type LibraryFolder } from "@/lib/library-folders";

/** Saves on Enter or a click away; Escape keeps the old name. */
export function FolderNameInput(props: { folder: LibraryFolder; class?: string }) {
  let cancelled = false;
  return (
    <input
      ref={(el) =>
        // After the menu it was picked from has given the focus back.
        setTimeout(() => {
          el.focus();
          el.select();
        })
      }
      type="text"
      value={props.folder.name}
      maxLength={40}
      aria-label={t("Folder name")}
      class={cx("min-w-0 flex-1 bg-transparent font-medium text-(--plane-text-primary) outline-none", props.class)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key !== "Enter" && event.key !== "Escape") return;
        event.preventDefault();
        cancelled = event.key === "Escape";
        event.currentTarget.blur();
      }}
      onBlur={(event) => {
        if (renamingFolder()?.id !== props.folder.id) return;
        if (!cancelled) renameLibraryFolder(props.folder.id, event.currentTarget.value);
        setRenamingFolder(null);
      }}
    />
  );
}
