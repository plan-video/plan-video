/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The caption styles as a title wears them, for the Text and Hook tabs: both read the captions' own list,
// so a style added there is in all three.

import { getTextLook, textPresetStyle } from '@plan.video/runtime';

import { CAPTION_PRESET_OPTIONS } from '@/components/sidebar-right/inspector/caption-types';
import { captionTemplatesFor, type CaptionFilter, type CaptionTemplate } from '@/lib/caption-templates';
import { HOOK_LOOKS } from '@/lib/clip-studio';
import { t } from '@/lib/i18n';

import { TEXT_MOTIONS, TEXT_STYLES, type TitleStyle } from './text-presets';

import type { CaptionPreset, TextLookName, TextPreset, WrittenLook } from '@plan.video/jsx';

export type TitleWear = { look: TextLookName | WrittenLook; preset?: undefined } | { preset: TextPreset; look?: undefined };

export const lookName = (look: string | undefined) => TEXT_STYLES.find((style) => style.id === look)?.name;

export function captionStyleName({ look, preset }: { look?: string; preset: CaptionPreset }): string {
	const worn = lookName(look);
	const motion = worn && preset === 'classic' ? undefined : CAPTION_PRESET_OPTIONS.find((option) => option.name === preset)?.label;
	return [worn, motion].filter((name) => name !== undefined).map((name) => t(name)).join(' · ');
}

/** The style a caption template gives a title. A look's motion only shows on words being said, unless a preset draws it. */
function titleWear({ look, preset }: CaptionTemplate): TitleWear {
	const drawn = look ? `${look}-${preset}` : preset;
	if (textPresetStyle(drawn)) return { preset: drawn as TextPreset };
	return { look: look! };
}

/** Those `place` has a place for come first, in its order. */
function titleWears(filter: CaptionFilter, place: (look: string) => number | undefined): TitleWear[] {
	const wears = [...new Map(captionTemplatesFor(filter).map((template) => titleWear(template)).map((wear) => [wear.preset ?? `look ${wear.look}`, wear])).values()];
	const at = (wear: TitleWear) => place(wear.look ?? '') ?? Infinity;
	return wears.sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)));
}

export function titleName({ look, preset }: TitleWear): string {
	if (!preset) return t(lookName(look) ?? '');
	const [worn, motion] = preset.split('-') as [string, CaptionPreset?];
	return motion ? captionStyleName({ look: worn, preset: motion }) : captionStyleName({ preset: preset as CaptionPreset });
}

const HOOKS = new Map(HOOK_LOOKS.map(({ look, label }, index) => [look as string, { label, index }]));

/** The Hook tab's: the looks picked for hooks, then every other. */
export function hookStyles(filter: CaptionFilter): (TitleWear & { name: string })[] {
	return titleWears(filter, (look) => HOOKS.get(look)?.index).map((wear) => {
		const hook = HOOKS.get(wear.look ?? '');
		return { ...wear, name: hook ? t(hook.label) : titleName(wear) };
	});
}

/** The Text tab's: the ones made to move, then every other. */
export function textStyles(filter: CaptionFilter): TitleStyle[] {
	return titleWears(filter, (look) => TEXT_MOTIONS.get(look)?.index).map((wear): TitleStyle => {
		const name = titleName(wear);
		// The Assistant's names for them, one each.
		if (wear.preset) {
			const [worn, motion] = wear.preset.split('-');
			const words = motion ? t(TEXT_STYLES.find((style) => style.id === worn)!.sample) : undefined;
			return { id: wear.preset === 'bubble' ? 'speech-bubble' : wear.preset, name, words, preset: wear.preset };
		}
		const { id = `${wear.look}-look`, in: comesIn, loop } = TEXT_MOTIONS.get(wear.look) ?? {};
		return { id, name, look: getTextLook(wear.look)!, in: comesIn, loop };
	});
}
