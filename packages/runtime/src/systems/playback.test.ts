/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { expect, it, vi } from 'vitest';

import { GeometryType } from '../constants';
import { createEntity } from '../actions/entities';
import { setPlayhead, togglePlayback } from '../actions/playback';
import { AudioDecoderHandle, AudioPlayback, ChildOf, Computed, Geometry, Hidden, Mode, Playback, Root, Scene, Time, Trim } from '../traits';
import { createRuntimeWorld } from '../world/create-world';
import { playbackSystem } from './playback';

import type { AudioDecoder } from '../media/audio';

function setup(name: string) {
	vi.stubGlobal('AudioContext', class {});
	const world = createRuntimeWorld(name);
	const scene = createEntity(world);
	scene.add(Geometry({ value: GeometryType.RECT }));
	scene.add(Scene);
	scene.add(Trim({ start: 0, end: 60 }));
	scene.add(ChildOf(world.get(Root)!));
	scene.add(Playback);
	scene.set(Playback, { loop: false });
	world.set(Mode, { value: 'realtime' });
	const frame = (delta: number) => {
		world.set(Time, { delta });
		playbackSystem(world);
		return scene.get(Computed)!.localTime;
	};
	return { world, scene, frame };
}

it('stops at the end, says so, and plays again from the start', () => {
	const { world, scene, frame } = setup('stops');
	togglePlayback(world, scene);
	frame(1000);
	const heard: boolean[] = [];
	world.onChange(Playback, (entity) => heard.push(entity.get(Playback)!.playing));
	expect(frame(1500)).toBe(60);
	expect(heard).toEqual([false]);

	togglePlayback(world, scene);
	expect(frame(0)).toBe(0);
	expect(scene.get(Playback)!.playing).toBe(true);
	expect(frame(1000)).toBe(30);
});

it('starts a loop from its first frame, not its last', () => {
	const { world, scene, frame } = setup('loops');
	scene.set(Playback, { loop: true });
	togglePlayback(world, scene);
	expect(frame(0)).toBe(0);
	expect(frame(1000)).toBe(30);
});

it('places the sound anew when the playhead jumps while playing, and only then', () => {
	const { world, scene, frame } = setup('jumps');
	const placed = () => scene.get(AudioPlayback)!.timelineOffsetInSeconds;
	togglePlayback(world, scene);
	frame(0);
	frame(500);
	expect(placed()).toBe(0);
	setPlayhead(world, scene, 40);
	frame(0);
	expect(placed()).toBeCloseTo(40 / 30);
	frame(100);
	expect(placed()).toBeCloseTo(40 / 30);
});

it('stops the sound of a clip the moment it, or what holds it, is hidden', () => {
	const { world, scene } = setup('hides');
	const clip = createEntity(world);
	const fill = createEntity(world);
	clip.add(ChildOf(scene));
	fill.add(ChildOf(clip));
	const reset = vi.fn();
	fill.add(AudioDecoderHandle);
	fill.set(AudioDecoderHandle, { reset } as unknown as AudioDecoder);
	clip.add(Hidden);
	expect(reset).toHaveBeenCalledOnce();
});
