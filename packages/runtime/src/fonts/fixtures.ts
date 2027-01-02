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
	'TikTok Sans': {
		weights: ['300', '400', '500', '600', '700', '800', '900'],
		url: 'https://fonts.gstatic.com/s/tiktoksans/v8/70luu7g-Lm8OXGnh_Ow1sUfFMmlnhbRF425wxXH-UGeud7XItbaHtxhggMrrmAvSNAHtMV6x5NBNB5OD2bXk.woff2',
	},
	'Inter Tight': {
		weights: ['100', '200', '300', '400', '500', '600', '700', '800', '900'],
		url: 'https://fonts.gstatic.com/s/intertight/v9/NGSwv5HMAFg6IuGlBNMjxLsH8ahuQ2e8.woff2',
	},
	'Bricolage Grotesque': {
		weights: ['200', '300', '400', '500', '600', '700', '800'],
		url: 'https://fonts.gstatic.com/s/bricolagegrotesque/v10/3y9H6as8bTXq_nANBjzKo3IeZx8z6up5BeSl5jBNz_19PpbpMXuECpwUxJBOm_OJWiawA1XphjhQYg.woff2',
	},
	Unbounded: {
		weights: ['200', '300', '400', '500', '600', '700', '800', '900'],
		url: 'https://fonts.gstatic.com/s/unbounded/v12/Yq6W-LOTXCb04q32xlpwu8ZfvRIkSQ.woff2',
	},
	// Roboto Flex at its widest: the file holds every width, and only the face can ask for one.
	'Roboto Flex Wide': {
		stretch: '151%',
		weights: ['400', '500', '600', '700', '800', '900'],
		url: 'https://fonts.gstatic.com/s/robotoflex/v31/NaNNepOXO_NexZs0b5QrzlOHb8wCikXpYqmZsWI-__OGbt8jZktqc2V3Zs0KvDLdBP8SBZtOs2IifRuUZQMsPJtUsR4DEK6cULNeUx9XgTnH37Ha_FIAp4Fm0PP1hw45DntW2x0wZGzhPmr1YNMYKYn9_1IQXGwJAiUJVUMdN5YUW4O8HtSoXjC1z3QSabshNFVe3e0O5j3ZjrZCu23Qd6u4OPFu02G5.woff2',
	},
	'Archivo Black': {
		weights: ['400'],
		url: 'https://fonts.gstatic.com/s/archivoblack/v23/HTxqL289NzCGg4MzN6KJ7eW6CYyF_jzx13E.woff2',
	},
	Oswald: {
		weights: ['200', '300', '400', '500', '600', '700'],
		url: 'https://fonts.gstatic.com/s/oswald/v57/TK3iWkUHHAIjg752GT8Gl-1PKw.woff2',
	},
	'League Gothic': {
		weights: ['400'],
		url: 'https://fonts.gstatic.com/s/leaguegothic/v13/qFdR35CBi4tvBz81xy7WG7ep-BQAY7Krj7feObpH_9ahg9UYRshmq0s.woff2',
	},
	// A face has one file, so a true italic is a family of its own.
	'Barlow Condensed Italic': {
		weights: ['800'],
		url: 'https://fonts.gstatic.com/s/barlowcondensed/v13/HTxyL3I-JCGChYJ8VI-L6OO_au7B6xTrf3fmu4kGQLhExw.woff2',
	},
	'Instrument Serif': {
		weights: ['400'],
		url: 'https://fonts.gstatic.com/s/instrumentserif/v5/jizBRFtNs2ka5fXjeivQ4LroWlx-6zUTjnTLgNs.woff2',
	},
	'Instrument Serif Italic': {
		weights: ['400'],
		url: 'https://fonts.gstatic.com/s/instrumentserif/v5/jizHRFtNs2ka5fXjeivQ4LroWlx-6zAjjH7Motmp5g.woff2',
	},
	'DM Serif Display': {
		weights: ['400'],
		url: 'https://fonts.gstatic.com/s/dmserifdisplay/v17/-nFnOHM81r4j6k0gjAW3mujVU2B2G_Bx0vrx52g.woff2',
	},
	'Playfair Display Italic': {
		weights: ['400', '500', '600', '700', '800', '900'],
		url: 'https://fonts.gstatic.com/s/playfairdisplay/v40/nuFkD-vYSZviVYUb_rj3ij__anPXDTnogkk7yRZrPA.woff2',
	},
	Caveat: {
		weights: ['400', '500', '600', '700'],
		url: 'https://fonts.gstatic.com/s/caveat/v23/Wnz6HAc5bAfYB2Q7ZjYYiAzcPA.woff2',
	},
	'Special Elite': {
		weights: ['400'],
		url: 'https://fonts.gstatic.com/s/specialelite/v20/XLYgIZbkc4JPUL5CVArUVL0ntnAOSFNuQsI.woff2',
	},
} as const;

/** What a face of this family is loaded with. Every file here is upright: called italic, the browser wouldn't slant it. */
export const faceDescriptors = (family: string, weight: string): FontFaceDescriptors => {
	const config = Object.hasOwn(WebFonts, family) ? WebFonts[family as keyof typeof WebFonts] : null;
	return config && 'stretch' in config ? { weight, stretch: config.stretch } : { weight };
};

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
