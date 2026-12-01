/**
 * Comparaison mot à mot de deux textes bruts.
 * Adapté d'EmDash (packages/admin/src/lib/revision-diff/text-diff.ts et tokens.ts),
 * licence MIT, © 2026 Cloudflare Inc. Version sans marques de mise en forme.
 */

import { createInterner, lcsPairs } from './lcs';

export type SegmentChange = 'same' | 'added' | 'removed';

export interface DiffSegment {
	text: string;
	change: SegmentChange;
}

export interface TextDiff {
	changed: boolean;
	/** Textes trop longs pour être comparés : seul le nouveau texte est rendu. */
	whole: boolean;
	segments: DiffSegment[];
}

interface Token {
	text: string;
	start: number;
	word: boolean;
}

interface Hunk {
	changed: boolean;
	oldStart: number;
	oldEnd: number;
	newStart: number;
	newEnd: number;
}

interface TokenOp {
	same: boolean;
	oldStart: number;
	oldEnd: number;
	newStart: number;
	newEnd: number;
}

/** Au-delà, la table LCS (4 octets par case) dépasserait quelques Mo par texte. */
const MAX_CELLS = 1_000_000;
const WHITESPACE = /\s/u;

let segmenter: Intl.Segmenter | null = null;

function tokenize(text: string): Token[] {
	segmenter ??= new Intl.Segmenter('fr', { granularity: 'word' });
	return Array.from(segmenter.segment(text), ({ segment, index, isWordLike }) => ({
		text: segment,
		start: index,
		word: isWordLike === true
	}));
}

export function diffWords(before: string, after: string): TextDiff {
	if (before === after) {
		return { changed: false, whole: false, segments: after ? [{ text: after, change: 'same' }] : [] };
	}

	const oldTokens = tokenize(before);
	const newTokens = tokenize(after);
	const hunks = diffHunks(before, after, oldTokens, newTokens);
	if (!hunks) {
		return { changed: true, whole: true, segments: after ? [{ text: after, change: 'same' }] : [] };
	}

	const segments: DiffSegment[] = [];
	for (const hunk of hunks) {
		const removed = before.slice(hunk.oldStart, hunk.oldEnd);
		const added = after.slice(hunk.newStart, hunk.newEnd);
		if (!hunk.changed) {
			append(segments, { text: added, change: 'same' });
			continue;
		}
		append(segments, { text: removed, change: 'removed' });
		append(segments, { text: added, change: 'added' });
	}
	return { changed: true, whole: false, segments };
}

/**
 * Raccourcit les longs passages inchangés à `context` caractères de part et
 * d'autre des modifications, pour qu'une phrase retouchée dans une longue
 * biographie se lise sans tout le texte autour.
 */
export function withContext(segments: readonly DiffSegment[], context = 60): DiffSegment[] {
	return segments.map((segment, index) => {
		if (segment.change !== 'same' || segment.text.length <= context * 2 + 1) return segment;
		const isFirst = index === 0;
		const isLast = index === segments.length - 1;
		if (isFirst && isLast) return segment;
		const head = isFirst ? '' : segment.text.slice(0, context).trimEnd();
		const tail = isLast ? '' : segment.text.slice(-context).trimStart();
		const text = isFirst ? `… ${tail}` : isLast ? `${head} …` : `${head} … ${tail}`;
		return { text, change: 'same' };
	});
}

function append(segments: DiffSegment[], segment: DiffSegment): void {
	if (!segment.text) return;
	const last = segments.at(-1);
	if (last && last.change === segment.change) last.text += segment.text;
	else segments.push({ ...segment });
}

function diffHunks(
	oldText: string,
	newText: string,
	oldTokens: readonly Token[],
	newTokens: readonly Token[]
): Hunk[] | null {
	const intern = createInterner();
	const a = intern(oldTokens.map((token) => token.text));
	const b = intern(newTokens.map((token) => token.text));

	let start = 0;
	while (start < a.length && start < b.length && a[start] === b[start]) start++;
	let oldEnd = a.length;
	let newEnd = b.length;
	while (oldEnd > start && newEnd > start && a[oldEnd - 1] === b[newEnd - 1]) {
		oldEnd--;
		newEnd--;
	}

	if ((oldEnd - start) * (newEnd - start) > MAX_CELLS) return null;

	const matches: Array<[number, number]> = [];
	for (let index = 0; index < start; index++) matches.push([index, index]);
	for (const [i, j] of lcsPairs(a.subarray(start, oldEnd), b.subarray(start, newEnd))) {
		matches.push([start + i, start + j]);
	}
	for (let offset = 0; oldEnd + offset < a.length; offset++) {
		matches.push([oldEnd + offset, newEnd + offset]);
	}

	const ops = tokenOps(matches, a.length, b.length);
	return trimHunks(foldHunks(ops, oldText, newText, oldTokens, newTokens), oldText, newText);
}

function tokenOps(
	matches: ReadonlyArray<readonly [number, number]>,
	oldLength: number,
	newLength: number
): TokenOp[] {
	const ops: TokenOp[] = [];
	let oldPosition = 0;
	let newPosition = 0;
	for (const [i, j] of matches) {
		if (i > oldPosition || j > newPosition) {
			ops.push({ same: false, oldStart: oldPosition, oldEnd: i, newStart: newPosition, newEnd: j });
		}
		const last = ops.at(-1);
		if (last?.same && last.oldEnd === i && last.newEnd === j) {
			last.oldEnd = i + 1;
			last.newEnd = j + 1;
		} else {
			ops.push({ same: true, oldStart: i, oldEnd: i + 1, newStart: j, newEnd: j + 1 });
		}
		oldPosition = i + 1;
		newPosition = j + 1;
	}
	if (oldPosition < oldLength || newPosition < newLength) {
		ops.push({
			same: false,
			oldStart: oldPosition,
			oldEnd: oldLength,
			newStart: newPosition,
			newEnd: newLength
		});
	}
	return ops;
}

/**
 * A tiny unchanged stretch between two changes (only spaces and punctuation, or one short word)
 * joins the change around it, so a rewritten phrase reads as one replacement.
 */
function foldHunks(
	ops: readonly TokenOp[],
	oldText: string,
	newText: string,
	oldTokens: readonly Token[],
	newTokens: readonly Token[]
): Hunk[] {
	const hunks: Hunk[] = [];
	ops.forEach((op, index) => {
		const range = {
			oldStart: oldTokens[op.oldStart]?.start ?? oldText.length,
			oldEnd: oldTokens[op.oldEnd]?.start ?? oldText.length,
			newStart: newTokens[op.newStart]?.start ?? newText.length,
			newEnd: newTokens[op.newEnd]?.start ?? newText.length
		};
		const last = hunks.at(-1);
		const joinsLast =
			last?.changed === true &&
			(!op.same ||
				(index + 1 < ops.length &&
					isTiny(oldTokens, op, oldText.slice(range.oldStart, range.oldEnd))));
		if (last && joinsLast) {
			last.oldEnd = range.oldEnd;
			last.newEnd = range.newEnd;
		} else {
			hunks.push({ changed: !op.same, ...range });
		}
	});
	return hunks;
}

function isTiny(tokens: readonly Token[], op: TokenOp, text: string): boolean {
	let words = 0;
	for (let index = op.oldStart; index < op.oldEnd; index++) {
		if (tokens[index]?.word) words++;
	}
	return words === 0 || (words === 1 && text.trim().length <= 3);
}

/** Keeps whitespace shared by both sides of a replacement out of the change. */
function trimHunks(hunks: readonly Hunk[], oldText: string, newText: string): Hunk[] {
	const trimmed: Hunk[] = [];
	for (const hunk of hunks) {
		if (!hunk.changed || hunk.oldStart === hunk.oldEnd || hunk.newStart === hunk.newEnd) {
			trimmed.push(hunk);
			continue;
		}
		let lead = 0;
		while (
			hunk.oldStart + lead < hunk.oldEnd &&
			hunk.newStart + lead < hunk.newEnd &&
			sharedWhitespace(oldText[hunk.oldStart + lead], newText[hunk.newStart + lead])
		) {
			lead++;
		}
		let tail = 0;
		while (
			hunk.oldEnd - tail > hunk.oldStart + lead &&
			hunk.newEnd - tail > hunk.newStart + lead &&
			sharedWhitespace(oldText[hunk.oldEnd - tail - 1], newText[hunk.newEnd - tail - 1])
		) {
			tail++;
		}
		const middle: Hunk = {
			changed: true,
			oldStart: hunk.oldStart + lead,
			oldEnd: hunk.oldEnd - tail,
			newStart: hunk.newStart + lead,
			newEnd: hunk.newEnd - tail
		};
		if (lead > 0) {
			trimmed.push({ ...hunk, changed: false, oldEnd: middle.oldStart, newEnd: middle.newStart });
		}
		if (middle.oldStart < middle.oldEnd || middle.newStart < middle.newEnd) trimmed.push(middle);
		if (tail > 0) {
			trimmed.push({ ...hunk, changed: false, oldStart: middle.oldEnd, newStart: middle.newEnd });
		}
	}
	return trimmed;
}

function sharedWhitespace(a: string | undefined, b: string | undefined): boolean {
	return a !== undefined && a === b && WHITESPACE.test(a);
}
