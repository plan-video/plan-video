/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * A family name that reads the same quoted or not, in CSS and in a canvas's `font`: words of letters, digits and
 * hyphens, each starting with a letter. Every WebFonts name is one.
 */
export const isFamilyName = (name: string): boolean => name.length <= 64 && /^[A-Za-z][A-Za-z0-9-]*( [A-Za-z][A-Za-z0-9-]*)*$/.test(name);

export const WebFonts = {
	Inter: {
		weights: ['100', '200', '300', '400', '500', '600', '700', '800', '900'],
		url: 'https://fonts.gstatic.com/s/inter/v20/UcCo3FwrK3iLTcviYwYZ8UA3.woff2',
	},
	Geologica: {
		weights: ['100', '200', '300', '400', '500', '600', '700', '800', '900'],
		url: 'https://fonts.gstatic.com/s/geologica/v1/oY1l8evIr7j9P3TN9YwNAdyjzUyDKkKdAGOJh1UlCDUIhAIdhCZOn1fLsig7jfvCCPHZckUWE1lELWNN-w.woff2',
	},
	Nunito: {
		weights: ['200', '300', '400', '500', '600', '700', '800', '900'],
		url: 'https://fonts.gstatic.com/s/nunito/v26/XRXV3I6Li01BKofINeaBTMnFcQ.woff2',
	},
	Figtree: {
		weights: ['300', '400', '500', '600', '700', '800', '900'],
		url: 'https://fonts.gstatic.com/s/figtree/v5/_Xms-HUzqDCFdgfMm4S9DaRvzig.woff2',
	},
	Urbanist: {
		weights: ['100', '200', '300', '400', '500', '600', '700', '800', '900'],
		url: 'https://fonts.gstatic.com/s/urbanist/v15/L0x-DF02iFML4hGCyMqlbS1miXK2.woff2',
	},
	Montserrat: {
		weights: ['100', '200', '300', '400', '500', '600', '700', '800', '900'],
		url: 'https://fonts.gstatic.com/s/montserrat/v26/JTUSjIg1_i6t8kCHKm459WlhyyTh89Y.woff2',
	},
	Bangers: {
		weights: ['400'],
		url: 'https://fonts.gstatic.com/s/bangers/v20/FeVQS0BTqb0h60ACH55Q2J5hm24.woff2',
	},
	Chewy: {
		weights: ['400'],
		url: 'https://fonts.gstatic.com/s/chewy/v18/uK_94ruUb-k-wn52KjI9OPec.woff2',
	},
	Rubik: {
		weights: ['300', '400', '500', '600', '700', '800', '900'],
		url: 'https://fonts.gstatic.com/s/rubik/v31/iJWKBXyIfDnIV7nBrXyw023e.woff2',
	},
	Anton: {
		weights: ['400'],
		url: 'https://fonts.gstatic.com/s/anton/v27/1Ptgg87LROyAm3Kz-C8CSKlv.woff2',
	},
	'Luckiest Guy': {
		weights: ['400'],
		url: 'https://fonts.gstatic.com/s/luckiestguy/v25/_gP_1RrxsjcxVyin9l9n_j2hTd52ijl7aQ.woff2',
	},
	'Lilita One': {
		weights: ['400'],
		url: 'https://fonts.gstatic.com/s/lilitaone/v17/i7dPIFZ9Zz-WBtRtedDbYEF8RXi4EwQ.woff2',
	},
	'Permanent Marker': {
		weights: ['400'],
		url: 'https://fonts.gstatic.com/s/permanentmarker/v16/Fh4uPib9Iyv2ucM6pGQMWimMp004La2Cf5b6jlg.woff2',
	},
	'Rubik Mono One': {
		weights: ['400'],
		url: 'https://fonts.gstatic.com/s/rubikmonoone/v20/UqyJK8kPP3hjw6ANTdfRk9YSN983TKUJcOj8.woff2',
	},
	'Bebas Neue': {
		weights: ['400'],
		url: 'https://fonts.gstatic.com/s/bebasneue/v16/JTUSjIg69CK48gW7PXoo9WlhyyTh89Y.woff2',
	},
	'Titan One': {
		weights: ['400'],
		url: 'https://fonts.gstatic.com/s/titanone/v17/mFTzWbsGxbbS_J5cQcjClDgm-khykw.woff2',
	},
	Fredoka: {
		weights: ['300', '400', '500', '600', '700'],
		url: 'https://fonts.gstatic.com/s/fredoka/v17/X7n64b87HvSqjb_WIi2yDCRwoQ_k7367_DWu89XgHPyh.woff2',
	},
	'Playfair Display': {
		weights: ['400', '500', '600', '700', '800', '900'],
		url: 'https://fonts.gstatic.com/s/playfairdisplay/v40/nuFiD-vYSZviVYUb_rj3ij__anPXDTzYgEM86xQ.woff2',
	},
	'Great Vibes': {
		weights: ['400'],
		url: 'https://fonts.gstatic.com/s/greatvibes/v21/RWmMoKWR9v4ksMfaWd_JN9XFiaQoDmlr.woff2',
	},
	Sacramento: {
		weights: ['400'],
		url: 'https://fonts.gstatic.com/s/sacramento/v17/buEzpo6gcdjy0EiZMBUG4C0f_f5Iai0.woff2',
	},
	'Source Code Pro': {
		weights: ['200', '300', '400', '500', '600', '700', '800', '900'],
		url: 'https://fonts.gstatic.com/s/sourcecodepro/v22/HI_SiYsKILxRpg3hIP6sJ7fM7PqlPevWnsUnxg.woff2',
	},
} as const;

export const FONT_WEIGHTS = {
	'100': 'Thin',
	'200': 'Extra Light',
	'300': 'Light',
	'400': 'Normal',
	'500': 'Medium',
	'600': 'Semi Bold',
	'700': 'Bold',
	'800': 'Extra Bold',
	'900': 'Black',
} as const;
