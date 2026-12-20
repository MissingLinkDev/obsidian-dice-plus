// Dice notation in note text, and the Base Roll that bare bonuses ("Stealth
// +5") roll on. Pure: rollChips.ts and the settings tab call it, and the tests
// share it. Finding rolls is the SDK's (notation.find, findBonuses, whole), the
// same Roll Chip rules as the Dice+ Roller Link; they err toward a chip.
// CONTEXT.md: Roll Chip, Base Roll.
import { notation, type FoundRoll } from '@dice-plus/sdk';

export type { FoundRoll as FoundNotation, FoundRoll as FoundBonus } from '@dice-plus/sdk';

/** Where text holds dice notation, by the SDK's Roll Chip rules: a bare die ("a d20") counts. */
export function findNotations(text: string): FoundRoll[] {
    return notation.find(text);
}

/**
 * Text that is a roll and nothing else: inline code (`1d20r1,2`). Notation
 * found in running text stops at commas and colons; here the author marked
 * where it ends, so all of it counts.
 */
export function wholeNotation(text: string): string | null {
    return notation.whole(text);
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

/** Every bare bonus in the text, as the Base Roll plus it, by the SDK's Roll Chip rules: whatever follows it ("+2 AC"). */
export function findBareBonuses(text: string, baseRoll: string): FoundRoll[] {
    return notation.findBonuses(text, baseRoll);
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

/** The most times one roll repeats */
export const MAX_TIMES = 20;

/** Top-level comma sections of a notation, brackets respected */
function rollsIn(text: string): string[] {
    const parts: string[] = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < text.length; i++) {
        const char = text[i];
        if (char === '(' || char === '{' || char === '[') depth++;
        else if ((char === ')' || char === '}' || char === ']') && depth > 0) depth--;
        else if (char === ',' && depth === 0) {
            parts.push(text.slice(start, i));
            start = i + 1;
        }
    }
    parts.push(text.slice(start));
    return parts.map(part => part.trim()).filter(Boolean);
}

const REPEAT = /^(\d+)\s*[#xX]\s*(?=\S)/;

/** How many times the field's rolls go, as the ×N stepper shows it: the first roll's repeat, else 1. */
export function timesOf(text: string): number {
    const first = rollsIn(text)[0];
    const repeat = first ? REPEAT.exec(first) : null;
    return repeat ? Number(repeat[1]) : 1;
}

/**
 * The field's notation with every comma-separated roll repeated `times` times,
 * written in the text as the ×N stepper does it ("1d20+9, 2d8+5" ×2 →
 * "2#1d20+9, 2#2d8+5"); 1 takes the repeats away. Held to 1–MAX_TIMES.
 * Wrapping a list in one repeat ("2#(…)") would add its rolls into one total
 * instead.
 */
export function withTimes(text: string, times: number): string {
    const count = Math.max(1, Math.min(MAX_TIMES, Math.round(times)));
    return rollsIn(text).map(roll => {
        const repeat = REPEAT.exec(roll);
        const body = repeat ? roll.slice(repeat[0].length) : roll;
        return count === 1 ? body : `${count}#${body}`;
    }).join(', ');
}
