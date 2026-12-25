/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, For, createResource, onCleanup } from 'solid-js';
import { cx } from '@/lib/cva';
import { t } from '@/lib/i18n';
import { settled } from '@/utils/signal';
import { getAssetFile } from '@plan.video/runtime';
import { deriveThumbnail, DEFAULT_THUMBNAIL_WIDTH, derivePeaks } from '@plan.video/assets';

import type { Asset as LibraryAsset, AssetCache, AudioAsset, VideoAsset, ImageAsset } from '@plan.video/assets';

export type ThumbnailAsset = {
  id: string;
  type: string;
  mimeType: string;
  handle: { getFile(): Promise<File> };
  width?: number;
  height?: number;
  stat?: { mtime: number };
  lastModified?: number;
};

type Asset = ThumbnailAsset;

const keyOf = (asset: Asset): string => `${asset.id}:${asset.stat?.mtime ?? asset.lastModified ?? ''}`;

type ThumbnailSize = {
  width: number;
  height: number;
};

// Requests round up to one of these so the cache keeps few variants. Keep
// DEFAULT_THUMBNAIL_WIDTH in the list: it is the width stored without a variant.
const THUMBNAIL_WIDTHS = [64, 128, DEFAULT_THUMBNAIL_WIDTH, 600, 1200];

// Device pixels and `object-cover` (a 16:9 asset in a square box scales by its
// height) both upscale the bitmap and multiply, so both count or it blurs.
// Never wider than the asset itself.
function sourceWidth(asset: Asset, size?: ThumbnailSize): number {
  if (!size) return DEFAULT_THUMBNAIL_WIDTH;

  const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
  const aspect = asset.width && asset.height ? asset.width / asset.height : 1;
  const needed = dpr * Math.max(size.width, size.height * aspect);

  const width = THUMBNAIL_WIDTHS.find(candidate => candidate >= needed) ?? THUMBNAIL_WIDTHS.at(-1)!;
  return asset.width ? Math.min(width, Math.ceil(asset.width)) : width;
}

function MediaThumbnail(props: { asset: Asset; width: number; whole?: boolean; cache?: AssetCache }) {
  let objectUrl: string | undefined;

  const releaseUrl = () => {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = undefined;
  };

  const key = () => `${keyOf(props.asset)}:${props.width}:${props.cache ? 'cached' : ''}`;

  const loadThumbnail = async () => {
    releaseUrl();

    try {
      let blob: Blob | null = null;

      if (props.cache) {
        blob = await props.cache.thumbnail(props.asset as LibraryAsset, props.width);
      } else {
        const file = await getAssetFile(props.asset as unknown as ImageAsset | VideoAsset);
        blob = await deriveThumbnail(file, props.asset.mimeType, props.width);
      }
      objectUrl = blob ? URL.createObjectURL(blob) : undefined;

      return objectUrl;
    } catch {
      return undefined;
    }
  }

  const [url] = createResource(key, loadThumbnail);

  onCleanup(releaseUrl);

  const apart = () => props.whole && (props.asset.height ?? 0) > (props.asset.width ?? 0);

  return (
    <Show when={settled(url)}>
      <Show when={apart()}>
        <img src={settled(url)!} alt="" class="absolute inset-0 size-full scale-125 object-cover blur-lg brightness-50 select-none" />
      </Show>
      <img src={settled(url)!} alt="" class={cx("absolute inset-0 size-full select-none", apart() ? "object-contain" : "object-cover")} />
    </Show>
  );
}

function TranscriptThumbnail() {
  return (
    <div class="absolute inset-0 bg-caption-background overflow-clip rounded-sm">
      <div class="absolute top-1 left-1 h-4 px-1 flex items-center bg-overlay rounded-sm">
        <span class="text-xxs text-white">{t('Captions')}</span>
      </div>
      <div class="absolute top-9 left-1 right-0 bottom-1 flex items-center gap-0.5 overflow-clip">
        <div class="bg-caption-accent h-full rounded-sm shrink-0" style={{ width: '37px', 'min-width': '16px' }} />
        <div class="bg-caption-accent h-full rounded-sm shrink-0" style={{ width: '16px' }} />
        <div class="bg-caption-accent h-full rounded-sm shrink-0" style={{ width: '36px', 'min-width': '16px' }} />
        <div class="bg-caption-accent h-full rounded-sm shrink-0" style={{ width: '37px', 'min-width': '16px' }} />
      </div>
    </div>
  );
}

const WAVE_BARS = 36;

function AudioThumbnail(props: { asset: Asset; cache?: AssetCache }) {
  const loadPeaks = async () => {
    if (props.cache) {
      return props.cache.peaks(props.asset as unknown as AudioAsset | VideoAsset);
    }

    const file = await getAssetFile(props.asset as unknown as AudioAsset | VideoAsset);
    return derivePeaks(file);
  }

  const key = () => keyOf(props.asset);

  const [bins] = createResource(key, loadPeaks);

  /** Shares of the loudest one, so a quiet sound still has a shape. */
  const bars = () => {
    const values = settled(bins);
    if (!values?.length) return [];
    const each = values.length / WAVE_BARS;
    const loudest = Math.max(1, ...values);
    return Array.from({ length: Math.min(WAVE_BARS, values.length) }, (_, bar) => Math.max(...values.slice(Math.floor(bar * each), Math.max(Math.floor(bar * each) + 1, Math.floor((bar + 1) * each)))) / loudest);
  };

  return (
    <div class="absolute inset-0 grid place-items-center bg-audio-background/55 px-[7%]">
      <div class="flex h-1/2 w-full items-center gap-[1.5%]">
        <For each={bars()}>{(value) => <div class="min-h-0.5 flex-1 rounded-full bg-audio-primary" style={{ height: `${value * 100}%` }} />}</For>
      </div>
    </div>
  );
}

type AssetThumbnailProps = {
  asset: Asset;
  class?: string;
  draggable?: boolean;
  size?: ThumbnailSize;
  cache?: AssetCache;
  /** An upright picture is shown whole, over a blurred copy of itself, not cut to fill the box. */
  whole?: boolean;
}

export function AssetThumbnail(props: AssetThumbnailProps) {
  const width = () => sourceWidth(props.asset, props.size);

  return (
    <div class={cx('relative', props.class)} draggable={props.draggable}>
      <Show when={props.asset.mimeType.startsWith('image') || props.asset.mimeType.startsWith('video')}>
        <MediaThumbnail asset={props.asset} whole={props.whole} width={width()} cache={props.cache} />
      </Show>
      <Show when={props.asset.mimeType.startsWith('audio')}>
        <AudioThumbnail asset={props.asset} cache={props.cache} />
      </Show>
      <Show when={props.asset.type === 'TRANSCRIPT'}>
        <TranscriptThumbnail />
      </Show>
      <div class="absolute inset-0 bg-transparent" />
    </div>
  );
}
