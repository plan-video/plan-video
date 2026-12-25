/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useNavigate } from "@solidjs/router";
import CalendarPlusIcon from "lucide-solid/icons/calendar-plus";
import { toast } from "somoto";
import { useWorld } from "@plan.video/koota-solid";

import { handOffWords } from "@/components/publish/handoff";
import { clipExportSettings } from "@/components/sidebar-right/inspector/export-templates";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useProject } from "@/context/project";
import { useDerived } from "@/engine/hooks";
import { hasSomethingToPost } from "@/engine/post-scene";
import { useProjectConfig } from "@/engine/project-config";
import { appRoute } from "@/hooks/use-project-route";
import { track } from "@/lib/analytics";
import { clipLook } from "@/lib/clip-analytics";
import { t } from "@/lib/i18n";
import { queueTemplate } from "@/lib/post-templates";
import { handPostVideo, type PostVideo } from "@/projects/post-export";

export function useSchedulePost() {
  const navigate = useNavigate();
  const world = useWorld();
  const project = useProject();
  const config = useProjectConfig();

  return (video?: Omit<PostVideo, "key">) => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (!video?.made && !hasSomethingToPost(world)) {
      toast(t("Nothing to publish yet"), { description: t("Add a clip first.") });
      return;
    }
    const post = config()?.post();
    if (post) queueTemplate(post);
    const id = project.id();
    const clip = project.clip();
    project.keep();
    if (clip) {
      if (clip.caption || clip.title) handOffWords({ key: id, caption: clip.caption, title: clip.title });
      project.changeClip((made) => void (made.scheduled = true));
      track("clip_scheduled", clipLook(clip));
    }
    const settings = clipExportSettings(clip?.project?.fps);
    handPostVideo(id && (video || settings) ? { key: id, ...(settings ? { settings } : {}), ...video } : null);
    navigate(id ? `${appRoute("new-post")}&project=${encodeURIComponent(id)}` : appRoute("new-post"));
  };
}

export function SchedulePostButton() {
  const world = useWorld();
  const schedulePost = useSchedulePost();
  const ready = useDerived(() => hasSomethingToPost(world));

  return (
    <Tooltip disabled={ready()}>
      <TooltipTrigger as="div" class="shrink-0">
        <Button class="h-7 gap-1.5 px-2.5" aria-label={t("Schedule post")} disabled={!ready()} onClick={() => schedulePost()} data-tour="schedule-post">
          <CalendarPlusIcon class="size-3.5" stroke-width={2} />
          <span class="max-lg:hidden">{t("Schedule post")}</span>
        </Button>
      </TooltipTrigger>
      <TooltipContent>{t("Add a clip first.")}</TooltipContent>
    </Tooltip>
  );
}
