/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Rendered without the editor: nothing is drawn on screen and nothing is written
// into the project's folder.

import { createEncoder } from "@plan.video/encoder";
import { mount } from "@plan.video/reconciler";
import { isUrlSource } from "@plan.video/assets";
import {
  AssetId,
  Computed,
  FrameRate,
  Hidden,
  Root,
  createRuntimeWorld,
  getActiveEntity,
  getEntityChildren,
  isCaption,
  resolveTranscript,
  store,
} from "@plan.video/runtime";

import { createCapture } from "@/engine/capture";
import { attachLibrary } from "@/engine/library";
import { MIME_TYPES, getDefaultExportTemplate, type ExportConfig } from "@/components/sidebar-right/inspector/export-templates";
import { t } from "@/lib/i18n";
import { loadOwnFonts } from "@/lib/own-fonts";
import { postableExport } from "@/lib/social-media";
import { allowedExport } from "@/lib/paid-tools";
import { watermarkFor } from "@/lib/watermark";
import { attachAi } from "@/utils/gen-ai";
import { version } from "../../package.json";

import { compileProject } from "./host";

import type { AssetLibrary } from "@plan.video/assets";
import type { Entity, World } from "koota";

import type { Capture } from "@/engine/capture";
import type { ProjectInfo } from "@/projects/types";

export type PostExportOptions = {
  /** Must pass `postableExport`; the default is Full HD. */
  settings?: ExportConfig;
  onProgress?(percent: number): void;
  signal?: AbortSignal;
  /** A file to save: on Free, a clip from Clip Studio then carries the plan.video mark. Never for a post. */
  download?: boolean;
};

export type PostExport = {
  file: File;
  credits: string[];
  words: string;
};

/** What the editor hands New post with a project: the settings to export it with, or the video it already made. */
export type PostVideo = { key: string; settings?: ExportConfig; made?: PostExport };

let handed: PostVideo | null = null;

export function handPostVideo(video: PostVideo | null) {
  handed = video;
}

export function takePostVideo(key: string): PostVideo | null {
  const found = handed?.key === key ? handed : null;
  handed = null;
  return found;
}

const canceled = () => new DOMException("The export was canceled", "AbortError");

// Not the scene's saved settings: those are for the editor's own file and may name a format a network turns away.
export async function exportProjectVideo(project: ProjectInfo, options: PostExportOptions = {}): Promise<PostExport> {
  const { signal, onProgress } = options;
  const asked = options.settings && postableExport(options.settings) ? options.settings : getDefaultExportTemplate();
  const settings = allowedExport(asked) ?? asked;
  const format = settings.format === "mov" ? "mov" : "mp4";
  const dir = project.dir;
  const world = createRuntimeWorld(project.id || project.name);
  const library = attachLibrary(world, dir);
  attachAi(world, library);

  let mounted: { dispose(): void } | undefined;
  let capture: Capture | undefined;
  try {
    const [result, , overlay] = await Promise.all([compileProject(dir), library.load(), options.download ? watermarkFor(dir) : undefined, loadOwnFonts().catch(() => {})]);
    if (!result.ok) throw new Error(result.error);
    if (signal?.aborted) throw canceled();

    mounted = mount(result.code, world);
    const root = world.get(Root);
    const scene = getActiveEntity(world) ?? (root ? getEntityChildren(world, root)[0] : undefined);
    if (!scene) throw new Error(t("The project is empty. Add a clip to it in the editor, and it exports from there."));

    capture = await createCapture(world, scene, { frameRate: settings.video?.fps, mode: "offline-video" });
    if (signal?.aborted) throw canceled();

    const encoder = await createEncoder(capture.world, {
      format,
      video: settings.video,
      audio: settings.audio,
      comment: `Made with Plan Video v${version}`,
      overlay,
      onProgress: (progress) => onProgress?.(Math.round((progress.progress / progress.total) * 100)),
    });
    signal?.addEventListener("abort", () => encoder.cancel(), { once: true });

    const rendered = await encoder.render();
    if (rendered.type === "canceled") throw canceled();
    if (rendered.type === "error") throw rendered.error;
    if (!rendered.data) throw new Error(t("The export came out empty"));

    const name = `${(project.displayName || project.name).replace(/[\\/:*?"<>|]+/g, "-").trim() || "video"}.${format}`;
    const file = new File([rendered.data], name, { type: MIME_TYPES[format], lastModified: Date.now() });
    // The capture's copy of the scene is the one its assets were bound in.
    return {
      file,
      credits: sceneCredits(capture.world, library, capture.node),
      words: await sceneWords(capture.world, library, capture.node),
    };
  } finally {
    capture?.dispose();
    mounted?.dispose();
    void library.dispose();
    world.destroy();
  }
}

export function sceneCredits(world: World, library: AssetLibrary, scene: Entity): string[] {
  const credits = new Set<string>();
  const visit = (entity: Entity) => {
    const id = entity.get(AssetId)?.value;
    const credit = id ? library.get(id)?.credit : undefined;
    if (credit) credits.add(credit);
    for (const child of getEntityChildren(world, entity)) visit(child);
  };
  visit(scene);
  return [...credits];
}

export async function sceneWords(world: World, library: AssetLibrary, scene: Entity): Promise<string> {
  const captions: Entity[] = [];
  const visit = (entity: Entity) => {
    if (entity.has(Hidden)) return;
    if (isCaption(entity)) captions.push(entity);
    for (const child of getEntityChildren(world, entity)) visit(child);
  };
  visit(scene);
  if (!captions.length) return "";

  const fps = world.get(FrameRate)?.value ?? 30;
  const computed = store(world, Computed);
  const shown: { frame: number; text: string }[] = [];
  for (const caption of captions) {
    const id = caption.get(AssetId)?.value;
    const asset = id ? library.get(id) : undefined;
    if (!asset || asset.type !== "TRANSCRIPT" || isUrlSource(asset.source)) continue;
    const transcript = await resolveTranscript(asset).catch(() => []);
    const origin = computed.origin[caption.id()] ?? 0;
    const from = computed.start[caption.id()] ?? 0;
    const to = computed.end[caption.id()] ?? Infinity;
    for (const segment of transcript) {
      for (const word of segment.words) {
        const frame = origin + word.start * fps;
        if (frame >= from && frame <= to && word.text.trim()) shown.push({ frame, text: word.text.trim() });
      }
    }
  }
  return shown
    .sort((a, b) => a.frame - b.frame)
    .map((word) => word.text)
    .join(" ");
}
