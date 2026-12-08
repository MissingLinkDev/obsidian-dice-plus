// dice-mod write-back for the Obsidian Plugin: a `dice-mod:` Roll Chip
// rewrites its own span in the note. Rolled, it becomes `dice-mod: 4d6kh3 =
// 14`, which shows as the total and can be rerolled, reset to the bare chip,
// or kept as plain text. A chip's own text (`dice-mod: [Stats] 4d6kh3`) stays
// through all of it. Pure; the chip's handlers pass the note through
// vault.process with it. CONTEXT.md: Roll Chip.

/** The chip's own text as its code writes it: `[Stats] `, or nothing. */
const textPart = (text?: string) => (text ? `[${text}] ` : '');

/** The code a rolled chip leaves in the note, with its backticks. */
export function rolledCode(notation: string, total: number | string, text?: string): string {
    return `\`dice-mod: ${textPart(text)}${notation} = ${total}\``;
}

/** The code of the chip before it rolled, with its backticks. */
export function unrolledCode(notation: string, text?: string): string {
    return `\`dice-mod: ${textPart(text)}${notation}\``;
}

/** Which chip was rolled: its code text, the line it rendered on, and which of its kind on that line. */
export interface ModChipTarget {
    /** The inline code's text, without backticks: `dice-mod: 4d6kh3` */
    code: string;
    /** Zero-based line; null when the renderer could not tell */
    line: number | null;
    /** Which occurrence of this exact code on that line, from zero */
    nth: number;
}

/** Where the nth `span` starts in `text`, or -1. */
function nthIndex(text: string, span: string, nth: number): number {
    let at = -1;
    for (let i = 0; i <= nth; i++) {
        at = text.indexOf(span, at + 1);
        if (at < 0) return -1;
    }
    return at;
}

/**
 * The note with the chip's span replaced. If the span is no
 * longer where the chip rendered (the note changed meanwhile), the only such
 * span in the note is taken instead. Null when there is none or several, so
 * nothing is written rather than another roll overwritten.
 */
export function replaceModChip(note: string, target: ModChipTarget, result: string): string | null {
    const span = `\`${target.code}\``;
    const lines = note.split('\n');
    if (target.line !== null && target.line < lines.length) {
        const text = lines[target.line];
        const at = nthIndex(text, span, target.nth);
        if (at >= 0) {
            lines[target.line] = text.slice(0, at) + result + text.slice(at + span.length);
            return lines.join('\n');
        }
    }
    const at = note.indexOf(span);
    // Gone, or several left: guessing could overwrite another roll
    if (at < 0 || note.indexOf(span, at + 1) >= 0) return null;
    return note.slice(0, at) + result + note.slice(at + span.length);
}
