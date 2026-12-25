/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A project has three names that come apart: the id (the URL, the world's key), the
// folder (moves on rename) and the display name.

import { createContext, createMemo, createSignal, onCleanup, useContext, type Accessor, type JSX } from 'solid-js';

import { useAuth } from '@/context/auth';
import { changeClipOfProject, clipOfProject } from '@/lib/clip-of-project';
import { keepDraft, refreshProject, renameProject } from '@/projects';

import type { ClipEdit } from '@/lib/clip-studio';
import type { ProjectInfo } from '@/projects';

export type ProjectContextValue = {
	id: Accessor<string>;
	dir: Accessor<string>;
	name: Accessor<string>;
	rename: (displayName: string) => Promise<void>;
	refresh: () => Promise<void>;
	/** The clip in Clip Studio it was made from, once found; none for a project of its own. */
	clip: Accessor<ClipEdit | null>;
	changeClip: (change: (clip: ClipEdit) => void) => void;
	/** Something was changed or made from it: a clip only being looked at is a project from then on. */
	keep: () => void;
};

const ProjectContext = createContext<ProjectContextValue>();

export function ProjectProvider(props: { project: ProjectInfo; children: JSX.Element }) {
	// Seeded once: the subtree is keyed on the project, so another one arrives as a new provider.
	const [info, setInfo] = createSignal(props.project);

	// Memos, not plain reads: `dir` re-mounts the scene when it changes, and a
	// refresh that found nothing new must not look like a move.
	const id = createMemo(() => info().id);
	const dir = createMemo(() => info().dir);
	const name = createMemo(() => info().displayName);

	const auth = useAuth();
	const [clip, setClip] = createSignal<ClipEdit | null>(null);
	let gone = false;
	onCleanup(() => (gone = true));
	const failed = (error: unknown) => console.warn('[projects] could not reach the clip it was made from', error);
	clipOfProject(auth.user()?.id, id()).then((found) => !gone && setClip(found), failed);
	const changeClip = (change: (clip: ClipEdit) => void): void => {
		changeClipOfProject(auth.user()?.id, id(), change).then((changed) => !gone && changed && setClip(changed), failed);
	};

	let kept = false;
	const keep = (): void => {
		if (kept) return;
		kept = true;
		void keepDraft(dir()).catch((error: unknown) => {
			kept = false;
			console.error('[projects] could not keep the draft', error);
		});
		changeClip((made) => void (made.edited = true));
	};

	const rename = async (displayName: string): Promise<void> => {
		keep();
		setInfo(await renameProject(dir(), displayName));
		changeClip((made) => {
			if (made.project) made.project.title ??= made.title;
			made.title = displayName;
		});
	};

	const refresh = async (): Promise<void> => {
		const next = await refreshProject(dir());
		if (next) setInfo(next);
	};

	return (
		<ProjectContext.Provider value={{ id, dir, name, rename, refresh, clip, changeClip, keep }}>
			{props.children}
		</ProjectContext.Provider>
	);
}

export function useProject(): ProjectContextValue {
	const project = useContext(ProjectContext);
	if (!project) throw new Error('useProject must be used within a ProjectProvider');
	return project;
}
