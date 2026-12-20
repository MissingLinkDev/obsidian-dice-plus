// The controls' notation field as the die buttons see it: how many of each
// die it rolls, which die has advantage, and the modifier, and the edits the
// buttons make to the text. Pure; the field is the truth, so a player can type
// anything and the buttons still add to it. Terms the buttons don't know
// (`4d6!`, `(1d8+2)*2`, a label after `#`) stay exactly as written.
// Called by controls.ts. CONTEXT.md: Notation.

/** The die buttons, in the order they show: the Dice+ grid's */
export const GRID_DICE = ['d30', 'd24', 'd20', 'd16', 'd14', 'd12', 'd10', 'd100', 'd8', 'd7', 'd6', 'd5', 'd4', 'd3', 'd2'] as const;
export type GridDie = typeof GRID_DICE[number];

interface DieTerm {
    sign: 1 | -1;
    kind: 'die';
    count: number;
    sides: string;
    /** kh/kl and how many it keeps */
    keep: { high: boolean; count: number } | null;
}

interface NumberTerm {
    sign: 1 | -1;
    kind: 'number';
    value: number;
}

interface OtherTerm {
    sign: 1 | -1;
    kind: 'other';
    text: string;
}

type Term = DieTerm | NumberTerm | OtherTerm;

const DIE_TERM = /^(\d*)[dD](\d+)(?:[kK]([hHlL])(\d*))?$/;

/** A leading repeat count ("3#" in "3#1d20+9"), which the buttons leave as it is */
const REPEAT = /^\s*\d+\s*[#xX]\s*(?=\S)/;

/** The repeat count, the roll and its trailing label ("# Fire"), apart. */
function splitLabel(text: string): { repeat: string; roll: string; label: string } {
    const repeat = REPEAT.exec(text)?.[0] ?? '';
    const rest = text.slice(repeat.length);
    const at = rest.search(/#(?!\s*\d)/);
    if (at < 0) return { repeat: repeat.replace(/\s+/g, ''), roll: rest, label: '' };
    return { repeat: repeat.replace(/\s+/g, ''), roll: rest.slice(0, at), label: rest.slice(at) };
}

/** Top-level terms: split on + and - outside brackets and braces. */
function readTerms(roll: string): Term[] {
    const terms: Term[] = [];
    let depth = 0;
    let sign: 1 | -1 = 1;
    let current = '';
    const push = () => {
        const text = current.trim();
        current = '';
        if (!text) return;
        const die = DIE_TERM.exec(text);
        if (die) {
            const keep = die[3] ? { high: die[3].toLowerCase() === 'h', count: Number(die[4] || 1) } : null;
            terms.push({ sign, kind: 'die', count: Number(die[1] || 1), sides: die[2], keep });
        } else if (/^\d+$/.test(text)) {
            terms.push({ sign, kind: 'number', value: Number(text) });
        } else {
            terms.push({ sign, kind: 'other', text });
        }
    };
    for (const char of roll) {
        if (char === '(' || char === '{' || char === '[') depth++;
        if (char === ')' || char === '}' || char === ']') depth = Math.max(0, depth - 1);
        // A sign right after another sign or at the start belongs to the next term
        if ((char === '+' || char === '-') && depth === 0 && current.trim() !== '') {
            push();
            sign = char === '+' ? 1 : -1;
            continue;
        }
        if ((char === '+' || char === '-') && depth === 0 && current.trim() === '') {
            sign = char === '-' ? (sign === 1 ? -1 : 1) : sign;
            continue;
        }
        current += char;
    }
    push();
    return terms;
}

function writeTerm(term: Term): string {
    if (term.kind === 'number') return String(term.value);
    if (term.kind === 'other') return term.text;
    const keep = term.keep ? `k${term.keep.high ? 'h' : 'l'}${term.keep.count}` : '';
    return `${term.count}d${term.sides}${keep}`;
}

function writeTerms(terms: Term[], label: string, repeat = ''): string {
    const roll = terms.map((term, index) => {
        const text = writeTerm(term);
        if (index === 0) return term.sign === -1 ? `-${text}` : text;
        return `${term.sign === -1 ? ' - ' : ' + '}${text}`;
    }).join('');
    const written = label ? `${roll} ${label.trim()}` : roll;
    return repeat && roll ? `${repeat}${written}` : written;
}

const sidesOf = (die: GridDie) => die.slice(1);

/** The last plain term of this die (no keep, or one that keeps exactly one) */
function lastOf(terms: Term[], die: GridDie): DieTerm | null {
    for (let i = terms.length - 1; i >= 0; i--) {
        const term = terms[i];
        if (term.kind === 'die' && term.sign === 1 && term.sides === sidesOf(die) && (!term.keep || term.keep.count === 1)) return term;
    }
    return null;
}

/** Where a new die term goes: before a trailing modifier, so "1d20 + 5" grows to "1d20 + 1d4 + 5". */
function insertAt(terms: Term[]): number {
    let at = terms.length;
    while (at > 0 && terms[at - 1].kind === 'number') at--;
    return at;
}

export interface GridReading {
    /** Dice of each type the text rolls, minus any it subtracts */
    counts: Partial<Record<GridDie, number>>;
    /** Advantage (+n), disadvantage (−n) or none on a die type's last term */
    advantage: Partial<Record<GridDie, number>>;
    /** The plain numbers added up */
    modifier: number;
    /** Whether anything in it rolls dice */
    hasDice: boolean;
}

/** What the buttons show for the text in the field. */
export function readGrid(text: string): GridReading {
    const terms = readTerms(splitLabel(text).roll);
    const reading: GridReading = { counts: {}, advantage: {}, modifier: 0, hasDice: false };
    for (const term of terms) {
        if (term.kind === 'number') reading.modifier += term.sign * term.value;
        if (term.kind === 'other' && /\d*[dD](\d|F)/.test(term.text)) reading.hasDice = true;
        if (term.kind !== 'die') continue;
        reading.hasDice = true;
        const die = `d${term.sides}` as GridDie;
        if (!GRID_DICE.includes(die)) continue;
        reading.counts[die] = (reading.counts[die] ?? 0) + term.sign * term.count;
        if (term.keep?.count === 1 && term.count > 1) reading.advantage[die] = (term.keep.high ? 1 : -1) * (term.count - 1);
        else delete reading.advantage[die];
    }
    return reading;
}

/**
 * The die the Adv/Dis strip shows for notation put in the field whole (a Roll
 * Chip's right-click): the first die with advantage or disadvantage, else the
 * first die the buttons know that the text adds. Null when it adds none.
 */
export function focusDie(text: string): GridDie | null {
    const reading = readGrid(text);
    const added = readTerms(splitLabel(text).roll)
        .filter((term): term is DieTerm => term.kind === 'die' && term.sign === 1)
        .map(term => `d${term.sides}` as GridDie)
        .filter(die => GRID_DICE.includes(die) && (reading.counts[die] ?? 0) > 0);
    return added.find(die => (reading.advantage[die] ?? 0) !== 0) ?? added[0] ?? null;
}

/**
 * One more (`delta` 1) or one fewer (−1) of a die: changes the count of the
 * die's last term, or adds a term before the modifier. A term that drops to
 * one die loses its advantage; one that drops to none goes.
 */
export function bumpDie(text: string, die: GridDie, delta: 1 | -1): string {
    const { repeat, roll, label } = splitLabel(text);
    const terms = readTerms(roll);
    const term = lastOf(terms, die);
    if (!term) {
        if (delta === -1) return text;
        terms.splice(insertAt(terms), 0, { sign: 1, kind: 'die', count: 1, sides: sidesOf(die), keep: null });
        return writeTerms(terms, label, repeat);
    }
    term.count += delta;
    if (term.count <= 0) terms.splice(terms.indexOf(term), 1);
    else if (term.keep && term.count < 2) term.keep = null;
    return writeTerms(terms, label, repeat);
}

/**
 * Advantage (`direction` 1) or disadvantage (−1) on a die's last term: one
 * more die, keeping the highest (or lowest). The other way takes one away
 * first; at one die the keep goes. No such die adds one.
 */
export function shiftAdvantage(text: string, die: GridDie, direction: 1 | -1): string {
    const { repeat, roll, label } = splitLabel(text);
    const terms = readTerms(roll);
    let term = lastOf(terms, die);
    if (!term) {
        term = { sign: 1, kind: 'die', count: 1, sides: sidesOf(die), keep: null };
        terms.splice(insertAt(terms), 0, term);
    }
    const high = direction === 1;
    if (!term.keep) {
        term.count += 1;
        term.keep = { high, count: 1 };
    } else if (term.keep.high === high) {
        term.count += 1;
    } else {
        term.count -= 1;
        if (term.count < 2) term.keep = null;
    }
    return writeTerms(terms, label, repeat);
}

/** The plain numbers replaced by one modifier at the end; 0 leaves none. */
export function setModifier(text: string, value: number): string {
    const { repeat, roll, label } = splitLabel(text);
    const terms: Term[] = readTerms(roll).filter(term => term.kind !== 'number');
    if (value !== 0) terms.push({ sign: value > 0 ? 1 : -1, kind: 'number', value: Math.abs(value) });
    return writeTerms(terms, label, repeat);
}
