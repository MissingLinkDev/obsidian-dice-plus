// Where a note asks for no automatic Roll Chips: a whole note (`dice-plus:
// false` in its properties), a stretch of lines between `%% dice-plus: off %%`
// and `%% dice-plus: on %%` comments, or one roll written after a backslash
// (`\+5`, `\2d6`). Only chips found in plain text are turned off; `dice:` and
// `dice-mod:` code and the `dice-plus` fence are asked for, so they stay.
// Pure: readingView and livePreview call it with the note's source.
// CONTEXT.md: Roll Chip.
import { findRollChips, type RollChipSpan } from './rollChips';

/** The property that turns a note's automatic chips off */
export const OFF_PROPERTY = 'dice-plus';

/** Whether the note's properties turn its automatic chips off: `dice-plus: false` (or "off"). */
export function noteIsOff(frontmatter: Record<string, unknown> | undefined): boolean {
    const value = frontmatter?.[OFF_PROPERTY];
    if (value === false) return true;
    return typeof value === 'string' && /^(false|off|no)$/i.test(value.trim());
}

/** Zero-based lines, both ends included */
export interface LineRange {
    from: number;
    to: number;
}

/** A `%% dice-plus: off %%` or `%% dice-plus: on %%` comment alone on its line */
const MARKER = /^\s*%%\s*dice-plus\s*:\s*(off|on)\s*%%\s*$/i;
const FENCE = /^\s*(`{3,}|~{3,})/;

/**
 * The lines between `%% dice-plus: off %%` and the next `%% dice-plus: on %%`,
 * markers included; an `off` with no `on` runs to the end of the note.
 * Markers inside a code block are only text.
 */
export function offRanges(source: string): LineRange[] {
    if (!/dice-plus/i.test(source)) return [];
    const lines = source.split('\n');
    const ranges: LineRange[] = [];
    let offFrom: number | null = null;
    let fence: string | null = null;
    lines.forEach((line, index) => {
        const opens = FENCE.exec(line);
        if (fence) {
            if (opens && opens[1][0] === fence[0] && opens[1].length >= fence.length) fence = null;
            return;
        }
        if (opens) {
            fence = opens[1];
            return;
        }
        const marker = MARKER.exec(line);
        if (!marker) return;
        const off = marker[1].toLowerCase() === 'off';
        if (off && offFrom === null) offFrom = index;
        if (!off && offFrom !== null) {
            ranges.push({ from: offFrom, to: index });
            offFrom = null;
        }
    });
    if (offFrom !== null) ranges.push({ from: offFrom, to: lines.length - 1 });
    return ranges;
}

/** Whether a line lies in one of the ranges. */
export function lineIsOff(ranges: LineRange[], line: number): boolean {
    return ranges.some(range => line >= range.from && line <= range.to);
}

/** The chips that aren't written right after a backslash. */
export function withoutEscaped(text: string, chips: RollChipSpan[]): RollChipSpan[] {
    return chips.filter(chip => text[chip.start - 1] !== '\\');
}

/**
 * Which rolls a stretch of Markdown source writes escaped, for Reading view,
 * where `\+5` has already lost its backslash: the text of every chip written
 * after a backslash and never without one. A roll written both ways stays a
 * chip everywhere, since the rendered text can't tell them apart.
 */
export function escapedTexts(source: string, baseRoll: string): Set<string> {
    if (!source.includes('\\')) return new Set();
    const escaped = new Set<string>();
    const plain = new Set<string>();
    for (const line of source.split('\n')) {
        for (const chip of findRollChips(line, baseRoll)) {
            const text = line.slice(chip.start, chip.end);
            if (line[chip.start - 1] === '\\') escaped.add(text);
            else plain.add(text);
        }
    }
    for (const text of plain) escaped.delete(text);
    return escaped;
}
