/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useWorld } from "@plan.video/koota-solid";
import { Show, createEffect, onCleanup } from "solid-js";

import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { useAutoCaptions } from "@/components/genai/use-auto-captions";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuth } from "@/context/auth";
import { useProject } from "@/context/project";
import { cx } from "@/lib/cva";
import { editorChat, editorChatOpen, loadEditorChats, openEditorChat, setEditorChatOpen } from "@/lib/editor-chat";
import { t } from "@/lib/i18n";
import { emoteChannel, loadEmoteChannel } from "@/lib/twitch-emotes";

/** Once for the open project, wherever its button is drawn. */
export function useEditorChat() {
  const world = useWorld();
  const project = useProject();
  const auth = useAuth();
  const { captionScene } = useAutoCaptions();
  onCleanup(
    openEditorChat({
      world,
      get dir() {
        return project.dir();
      },
      projectId: project.id(),
      projectName: project.name,
      captionScene,
      emoteChannel: async () => {
        await loadEmoteChannel(auth.user()?.id);
        return emoteChannel();
      },
    }),
  );
  createEffect(() => void loadEditorChats(auth.user()?.id));
}

export function ChatButton() {
  return (
    <Tooltip placement="top">
      <TooltipTrigger
        as={Button}
        variant="ghost"
        aria-label={t("Assistant")}
        aria-expanded={editorChatOpen()}
        aria-controls="editor-chat"
        class={cx("relative h-8 gap-1.5 rounded-md px-2 text-foreground hover:text-foreground", editorChatOpen() && "bg-secondary hover:bg-secondary-hover")}
        onClick={() => setEditorChatOpen(!editorChatOpen())}
        data-tour="assistant"
      >
        <PlaneIcon name="agent" class="size-4" />
        <span class="@max-[26rem]:hidden">{t("Assistant")}</span>
        <Show when={editorChat.busy && !editorChatOpen()}>
          <span aria-hidden="true" class="absolute top-1 right-1 size-1.5 rounded-full bg-primary" />
        </Show>
      </TooltipTrigger>
      <TooltipContent>{t("Assistant")}</TooltipContent>
    </Tooltip>
  );
}
