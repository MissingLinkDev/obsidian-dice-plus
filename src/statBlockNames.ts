// Stat block names for the Obsidian Plugin: whom a stat block note's rolls
// are made as (Roll As), and any name read off a stat block, cleaned as Dice+
// keeps it. Pure; statBlocks.ts reads the notes and blocks, and the tests
// share it. CONTEXT.md: Roll As.

/** Every minus a plugin may write: hyphen, its look-alikes, the minus sign */
const MODIFIER = /^([+\-‐‑‒–−])\s*(\d{1,3})$/;

/**
 * A stat block's bare modifier ("+4", Atlas's ability, save, skill and
 * initiative links) as the roll it stands for: the Base Roll plus it, or a
 * d20 with the Base Roll off, since the block marked it a d20 roll. Null for
 * anything that isn't one modifier.
 */
export function modifierRoll(formula: string, baseRoll: string): string | null {
    const match = MODIFIER.exec(formula.trim());
    if (!match) return null;
    const base = baseRoll === 'off' ? '1d20' : baseRoll;
    const amount = Number(match[2]);
    if (amount === 0) return base;
    return `${base}${match[1] === '+' ? '+' : '-'}${amount}`;
}

/** The longest name a roll may be made in, as Dice+ keeps it */
const NAME_MAX = 40;

/** Text as a name: single spaces, trimmed, no trailing colon or period, capped. Empty when nothing is left. */
export function cleanName(text: string | null | undefined): string {
    return (text ?? '').replace(/\s+/g, ' ').trim().replace(/[:.]$/, '').trim().slice(0, NAME_MAX).trim();
}

/**
 * Whom a note's own chips roll as: a note marked `statblock: true` rolls in
 * its frontmatter `name`, else its file name. Undefined for any other note.
 */
export function noteRollAs(frontmatter: Record<string, unknown> | undefined, basename: string): string | undefined {
    if (frontmatter?.statblock !== true && frontmatter?.statblock !== 'true') return undefined;
    const name = typeof frontmatter.name === 'string' ? cleanName(frontmatter.name) : '';
    return name || cleanName(basename) || undefined;
}
