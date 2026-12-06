// Dice notation in note text, and the Base Roll that bare bonuses ("Stealth
// +5") roll on. Pure: rollChips.ts and the settings tab call it, and the tests
// share it. The same rules as the Dice+ Roller Link's finders; whether text is
// notation is the SDK's notation.isValid, the rules the tray rolls by.
// CONTEXT.md: Roll Chip, Base Roll.
import { notation } from '@dice-plus/sdk';

export interface FoundNotation {
    /** Offsets into the text it was found in */
    start: number;
    end: number;
    notation: string;
}

// A die term: an optional count, d, then sides or F. Not inside a word ("3d6x", "and20").
// What may follow it: anything but a word character, or a modifier's letter (keep, drop, reroll…).
const DIE = /(?<![\w.#])(\d*)[dD](\d+|F)(?=$|\W|[dkhlroimDKHLROIM])/g;
// What notation is made of after a die: numbers, operators, and keep/drop, explode,
// reroll letters attached to them. A space goes on only to more notation, never to a word.
const BODY = /^(?:[\d+\-*/()!<>=]+|[dDkKhHlLrRoOiIFmM]+|\s+(?=[\d+\-*/(]|[dD]\d))*/;
const TRAILING_JUNK = /[\s+\-*/(<>=]+$/;

/** Where text holds dice notation worth rolling: at least one die, and the tray can roll it. */
export function findNotations(text: string): FoundNotation[] {
    const found: FoundNotation[] = [];
    let after = 0;
    for (const match of text.matchAll(DIE)) {
        let start = match.index;
        if (start < after) continue;
        // Take a leading constant or opening bracket that belongs to it ("5 + 1d6", "(1d6")
        const before = /(?:\(\s*|\d+\s*[+\-*]\s*)+$/.exec(text.slice(after, start));
        if (before) start -= before[0].length;

        const tail = BODY.exec(text.slice(match.index + match[0].length))?.[0] ?? '';
        let candidate = text.slice(start, match.index + match[0].length + tail.length).replace(TRAILING_JUNK, '');
        // The longest prefix that parses: "1d20+5)" is "1d20+5"; give up past the die itself
        while (candidate.length > 0 && !isRollable(candidate)) {
            candidate = candidate.slice(0, -1).replace(TRAILING_JUNK, '');
            if (start + candidate.length < match.index + match[0].length) candidate = '';
        }
        if (!candidate) {
            after = match.index + match[0].length;
            continue;
        }
        // Words around them hide plain mentions: "roll a d20" names a die, it isn't a roll
        if (!/\d\s*[dD]/.test(candidate) && !/[+\-*/kKhHlL!rR<>]/.test(candidate.replace(/^[dD]\d+/, ''))) {
            after = match.index + match[0].length;
            continue;
        }
        const leading = candidate.length - candidate.trimStart().length;
        found.push({ start: start + leading, end: start + candidate.length, notation: candidate.trim() });
        after = start + candidate.length;
    }
    return found;
}

/**
 * Text that is a roll and nothing else: inline code (`1d20r1,2`). Notation
 * found in running text stops at commas and colons; here the author marked
 * where it ends, so all of it counts.
 */
export function wholeNotation(text: string): string | null {
    const trimmed = text.trim();
    if (!trimmed || trimmed.length > 200 || /[\n\r]/.test(trimmed)) return null;
    return isRollable(trimmed) ? trimmed : null;
}

function isRollable(candidate: string): boolean {
    if (!/[dD](\d|F)/.test(candidate)) return false;
    // Unbalanced brackets fail the check anyway, but bail early
    let depth = 0;
    for (const char of candidate) {
        if (char === '(') depth++;
        else if (char === ')' && --depth < 0) return false;
    }
    return depth === 0 && notation.isValid(candidate);
}

/** The Base Roll that turns bare bonuses off */
export const BASE_ROLL_OFF = 'off';
/** The Base Roll until the player picks another */
export const DEFAULT_BASE_ROLL = '1d20';
/** The settings tab's choices, besides Custom */
export const BASE_ROLL_PRESETS: ReadonlyArray<{ roll: string; label: string }> = [
    { roll: BASE_ROLL_OFF, label: 'Off' },
    { roll: '1d20', label: 'd20' },
    { roll: '2d12', label: '2d12' },
    { roll: '1d6', label: 'd6' },
];

export interface FoundBonus {
    /** Offsets into the text it was found in, covering the sign and digits */
    start: number;
    end: number;
    /** The Base Roll with the bonus added */
    notation: string;
}

// Every minus a note may hold: hyphen, its look-alikes (‐ ‑ ‒ –), the minus sign, small and fullwidth hyphen-minus
const MINUS = '\\-‐‑‒–−﹣－';
const SIGN = `[+${MINUS}]`;
const BONUS = new RegExp(`(${SIGN})\\s*(\\d{1,2})(?!\\d)`, 'g');
// Words after a bonus that say it is a roll's: anything else names what it adds to ("+2 AC", "+1 longsword")
const ROLL_WORDS = /^\s+(?:to\s+hit|bonus|modifier|to\s+the\s+roll)\b/i;
const WORD_AFTER = /^\s*[A-Za-z]/;
// A measure: percent, degrees, feet and inches marks
const UNIT_AFTER = /^\s*[%°'′"″]/;
// Other math around it: a number, an operator, or a bracket with a number in it before
// ("2d6 + 4", "3+5", "(1d8 + 3) +2"; "Stealth (Dex) +5" is a name), an operation after ("+5 + 2", "+12/+7")
const MATH_BEFORE = new RegExp(`(?:\\d|[*/×=+${MINUS}]|\\([^()]*\\d[^()]*\\))\\s*$`);
const MATH_AFTER = new RegExp(`^\\s*[*/×=+${MINUS}]\\s*${SIGN}?\\s*[\\d(]`);
// More of a number after it: a decimal or time ("+1.5", "+05:00"), a phone number's next group ("+44 20", "+1 (555)")
const NUMBER_AFTER = /^(?:[.,:]\d|\s+\(?\d)/;
// Stuck to a word or number: "v2+1", "B-12"
const STUCK_BEFORE = /\w$/;

/** The Base Roll with a bonus: "+0" rolls it alone; any minus subtracts. */
function withBonus(baseRoll: string, sign: string, amount: number): string {
    if (amount === 0) return baseRoll;
    return `${baseRoll}${sign === '+' ? '+' : '-'}${amount}`;
}

/** Every bare bonus in the text worth rolling, as the Base Roll plus it. */
export function findBareBonuses(text: string, baseRoll: string): FoundBonus[] {
    const found: FoundBonus[] = [];
    for (const match of text.matchAll(BONUS)) {
        const before = text.slice(Math.max(0, match.index - 20), match.index);
        const after = text.slice(match.index + match[0].length);
        if (STUCK_BEFORE.test(before) || MATH_BEFORE.test(before) || MATH_AFTER.test(after) || NUMBER_AFTER.test(after)) continue;
        if (WORD_AFTER.test(after) && !ROLL_WORDS.test(after)) continue;
        if (UNIT_AFTER.test(after)) continue;
        found.push({ start: match.index, end: match.index + match[0].length, notation: withBonus(baseRoll, match[1], Number(match[2])) });
    }
    return found;
}

const HAS_DIE = /\d*[dD](\d+|F)/;
// A label or a repeat count ("3#1d20", "3x1d20") would leave the bonus outside the roll
const LABEL_OR_REPEAT = /#|^\s*\d+\s*[xX]/;

/**
 * What the player typed as a Base Roll, cleaned: off, or a roll with at least
 * one die that still rolls with a bonus added. Null when it is neither.
 */
export function cleanBaseRoll(input: string): string | null {
    const roll = input.trim();
    if (roll.toLowerCase() === BASE_ROLL_OFF) return BASE_ROLL_OFF;
    if (!HAS_DIE.test(roll) || LABEL_OR_REPEAT.test(roll)) return null;
    return notation.isValid(roll) && notation.isValid(`${roll}+1`) ? roll : null;
}

// What would end a label and start another roll, or another label: '#' and ','.
// Maths operators keep a look-alike, since they carry meaning in a name ("Will-o'-Wisp").
const LOOK_ALIKE: Record<string, string> = { '+': '＋', '-': '‐', '−': '‐', '/': '∕' };
// Characters nobody sees: controls, zero-width spaces and joiners, soft hyphens, BOMs
const INVISIBLE = /[\p{Cc}\p{Cf}]/gu;

/** A note's text as a label that stays one: no roll-breaking characters, single spaces. */
export function cleanLabel(text: string | undefined): string {
    return (text ?? '')
        .replace(INVISIBLE, '')
        .replace(/[*#]/g, '')
        .replace(/,/g, ' ')
        .replace(/[+\-−/]/g, char => LOOK_ALIKE[char] ?? char)
        .replace(/\s+/g, ' ')
        .trim();
}

/** The roll with the label attached ("1d20+5 # Perception"), or bare if the label would break it. */
export function withLabel(roll: string, label: string | undefined): string {
    const clean = cleanLabel(label);
    if (!clean) return roll;
    const labelled = `${roll} # ${clean}`;
    return notation.isValid(labelled) ? labelled : roll;
}
