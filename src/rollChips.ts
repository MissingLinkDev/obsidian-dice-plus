// Roll Chips in note text for the Obsidian Plugin: which spans of one stretch
// of plain text roll, and what. Pure, built on the notation and Base Roll
// finders (notation.ts), each labelled by the words around it (the SDK's
// notation.label: "(2d8 + 5) Slashing damage", "Intelligence +9"). The
// Reading view post-processor and the Live Preview view plugin call it on
// text they have already decided to scan. CONTEXT.md: Roll Chip, Base Roll.
import { notation as sdkNotation } from '@dice-plus/sdk';
import { BASE_ROLL_OFF, findBareBonuses, findNotations, wholeNotation } from './notation';

export interface RollChipSpan {
    /** Offsets into the text it was found in */
    start: number;
    end: number;
    notation: string;
    /** What the words around it say it is: a damage type, or a bonus's name */
    label?: string;
    /** That label is a type read after dice, not a name read before a bonus */
    labelIsType?: boolean;
}

/**
 * Every Roll Chip in the text, in reading order: dice notation first, then
 * bare bonuses rolled on the Base Roll, unless the Base Roll is off. Chips
 * never overlap.
 */
export function findRollChips(text: string, baseRoll: string): RollChipSpan[] {
    const chips: RollChipSpan[] = findNotations(text);
    if (baseRoll !== BASE_ROLL_OFF) {
        // A bonus inside notation ("2d6! +3") is part of that roll
        const inNotation = (bonus: RollChipSpan) => chips.some(chip => bonus.start < chip.end && chip.start < bonus.end);
        chips.push(...findBareBonuses(text, baseRoll).filter(bonus => !inNotation(bonus)));
    }
    return chips
        .sort((a, b) => a.start - b.start)
        .map(chip => {
            const label = sdkNotation.label(text, chip);
            if (!label) return chip;
            // Dice notation is written in the text; a bonus is only its sign and digits
            const isDice = /\d*[dD](?:\d|F)/.test(text.slice(chip.start, chip.end));
            return { ...chip, label, ...(isDice ? { labelIsType: true } : {}) };
        });
}

/**
 * What our inline code asks for: roll it (`dice:`), roll it and write the
 * result into the note (`dice-mod:`), or a `dice-mod:` already rolled, which
 * keeps its notation beside the total for reroll and reset. `text` is what the
 * chip says instead of its notation (`dice: [Attack] 1d20+8`): only the
 * button's, never the roll's label.
 */
export type InlineRoll =
    | { kind: 'roll' | 'mod'; notation: string; text?: string }
    | { kind: 'rolled'; notation: string; total: string; text?: string };

/**
 * Our inline code (`dice: 2d20kh1+5`, `dice: [Attack] 1d20+8`, `dice-mod:
 * 4d6kh3`, `dice-mod: 4d6kh3 = 14`) as a Roll Chip; null for any other code or
 * notation that doesn't parse. Empty brackets mean no text of its own.
 */
export function readInlineCode(code: string): InlineRoll | null {
    const match = /^dice(-mod)?:\s*(?:\[([^\]]*)\]\s*)?(.+)$/.exec(code.trim());
    if (!match) return null;
    const text = match[2]?.trim() ? { text: match[2].trim() } : {};
    // The last " = " starts the total; notation's own ">=" and "=" stay notation
    const rolled = match[1] ? /^(.+)\s=\s(\S.{0,40})$/.exec(match[3]) : null;
    const rolledNotation = rolled ? wholeNotation(rolled[1]) : null;
    if (rolled && rolledNotation) return { kind: 'rolled', notation: rolledNotation, total: rolled[2].trim(), ...text };
    const notation = wholeNotation(match[3]);
    return notation ? { kind: match[1] ? 'mod' : 'roll', notation, ...text } : null;
}
