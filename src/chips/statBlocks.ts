// Stat blocks for the Obsidian Plugin: rolls from a creature's stat block are
// made in its name (Roll As) and labelled with the ability they belong to.
// Where a chip sits says whose it is, read when it is clicked: inside an Atlas
// VTT or Fantasy Statblocks block, that block's name; elsewhere in a note
// marked `statblock: true`, the note's `name`, or its file name. Also takes
// over the dice those plugins draw inside their blocks (Atlas's links, Dice
// Roller's chips; Atlas's taken links wear our chip's look) and chips the
// text Atlas leaves plain. Wired up by main.ts;
// readingView and livePreview pass each chip's origin.
// CONTEXT.md: Roll Chip, Roll As.
import type { App } from 'obsidian';
import { notation as sdkNotation } from '@dice-plus/sdk';
import { wholeNotation } from '../notation';
import { cleanName, modifierRoll, noteRollAs } from '../statBlockNames';
import type { ChipActions } from './chipActions';
import { chipText, textNodes } from './readingView';
import { chipClickMode } from './clickMode';

/** Where a chip was clicked: its element (null for a Live Preview widget's code), its note, and the label the words around it give it. */
export interface ChipOrigin {
    el: Element | null;
    sourcePath?: string;
    /** From the text around the chip ("(2d8 + 5) Slashing damage", "Stealth +6") */
    label?: string;
    /** That label is a type read after dice (Piercing, Healing), not a name read before a bonus */
    labelIsType?: boolean;
}

/** Who a roll is made as and what it is, when a stat block says */
export interface StatBlockRoll {
    rollAs?: string;
    label?: string;
}

const ATLAS_BLOCK = '.atlas-statblock';
const FS_BLOCK = '.obsidian-statblock-plugin';
/** Atlas's stat block popups (a token's, a link's), which stay open only while Ctrl/Cmd is held */
const ATLAS_POPUP = '.atlas-statblock-preview-window, .statblock-hover-preview';
/** Any drawn stat block */
export const STAT_BLOCK = `${ATLAS_BLOCK}, ${FS_BLOCK}`;

// Where an ability's name sits: Atlas's own rules for its links, then Fantasy Statblocks' traits
const ABILITY_HOLDER = '.atlas-sb-trait, .atlas-sb-property, .atlas-sb-labelled, .trait, .property, li, p, tr';
const ABILITY_NAME = '.atlas-sb-trait-name, .atlas-sb-property-name, .atlas-sb-label, .trait-name, .property-name, strong, em, b, i';

/** A drawn stat block's creature: Atlas's heading, or Fantasy Statblocks' first heading. */
function blockName(block: Element): string {
    if (block.matches(ATLAS_BLOCK)) {
        return cleanName(block.querySelector('.atlas-sb-header__heading')?.firstElementChild?.textContent);
    }
    return cleanName(block.querySelector('.statblock-heading')?.textContent);
}

/** The ability a roll in a stat block belongs to, the way Atlas names its own links: its roll name, else its trait or property. */
function abilityName(el: Element): string {
    const named = el.closest<HTMLElement>('[data-roll-name]')?.dataset.rollName;
    if (named) return cleanName(named);
    return cleanName(el.closest(ABILITY_HOLDER)?.querySelector(ABILITY_NAME)?.textContent);
}

/**
 * Who a chip's roll is made as, and its label: a stat block's creature and
 * ability, or a stat block note's name with no label. Empty for a chip that
 * is the player's own.
 */
export function statBlockRoll(app: App, origin: ChipOrigin | undefined): StatBlockRoll {
    const block = origin?.el?.closest(STAT_BLOCK);
    const fromNote = () => {
        const file = origin?.sourcePath ? app.vault.getFileByPath(origin.sourcePath) : null;
        return file ? noteRollAs(app.metadataCache.getFileCache(file)?.frontmatter, file.basename) : undefined;
    };
    if (!block || !origin?.el) return { rollAs: fromNote() };
    const label = abilityName(origin.el);
    return { rollAs: blockName(block) || fromNote(), ...(label ? { label } : {}) };
}

/**
 * The notation another plugin's dice in a stat block roll, when Dice+ can roll
 * it: Atlas's links (not hit points, which Atlas writes to its token) and Dice
 * Roller's chips. Atlas's ability, save, skill and initiative links hold only
 * the modifier ("+4"), rolled on the Base Roll. Null for anything else, which
 * stays that plugin's.
 */
export function takenDice(el: Element, baseRoll: string): { die: HTMLElement; notation: string; label?: string; labelIsType?: boolean } | null {
    const die = el.closest<HTMLElement>('.atlas-dice-link, .dice-roller[data-dice]');
    if (!die?.closest(STAT_BLOCK) || die.closest('[data-hit-points]')) return null;
    const formula = die.dataset.formula ?? die.dataset.dice ?? '';
    const dice = wholeNotation(formula);
    const notation = dice ?? modifierRoll(formula, baseRoll);
    if (!notation) return null;
    const label = labelAround(die, dice ?? formula.trim());
    return { die, notation, ...(label ? { label, labelIsType: !!dice } : {}) };
}

/**
 * The label the words around another plugin's dice give them, read from the
 * text of the trait or line they sit in, with the dice written as `rolled`
 * (the link may show only an average).
 */
function labelAround(die: HTMLElement, rolled: string): string | undefined {
    const holder = die.parentElement?.closest(ABILITY_HOLDER) ?? die.parentElement;
    if (!holder) return undefined;
    const range = die.doc.createRange();
    range.setStart(holder, 0);
    range.setEndBefore(die);
    const before = range.toString();
    const after = (holder.textContent ?? '').slice(before.length + (die.textContent ?? '').length);
    return sdkNotation.label(before + rolled + after, { start: before.length, end: before.length + rolled.length, notation: rolled });
}

/** How long Atlas's block must sit still before its text is chipped: React and Atlas's own link pass finish first */
const SETTLE_MS = 150;

/**
 * In one window: rolls another plugin's dice inside stat blocks on Dice+ (a
 * click rolls, a right-click opens the controls, Shift or Ctrl/Cmd+click
 * builds a roll in the controls, Alt+click leaves it to that plugin; in
 * Atlas's popups Ctrl/Cmd only holds them open, so it rolls as a plain click),
 * and chips the text of Atlas's blocks once Atlas has drawn them.
 * Atlas draws its blocks after Obsidian's post-processors run, so they are
 * watched for instead. Returns what stops it.
 */
export function watchStatBlocks(doc: Document, actions: ChipActions, sourcePathOf: (el: Element) => string | undefined): () => void {
    const win = doc.defaultView;
    if (!win) return () => {};

    const take = (event: MouseEvent | KeyboardEvent) => {
        if (event instanceof win.KeyboardEvent && event.key !== 'Enter' && event.key !== ' ') return;
        const el = event.target && 'closest' in event.target ? event.target as Element : null;
        const taken = el ? takenDice(el, actions.baseRoll()) : null;
        if (!taken) return;
        const inPopup = !!taken.die.closest(ATLAS_POPUP);
        let mode = chipClickMode(event);
        if (mode === 'page') return;
        // In Atlas's popups Ctrl/Cmd only holds them open
        if (mode === 'roll' && inPopup) mode = 'plain';
        event.preventDefault();
        event.stopImmediatePropagation();
        const origin = {
            el: taken.die,
            sourcePath: sourcePathOf(taken.die),
            ...(taken.label ? { label: taken.label, labelIsType: taken.labelIsType } : {}),
        };
        if (event.type === 'contextmenu') actions.edit(taken.notation, origin);
        else if (mode === 'add' || mode === 'roll') actions.build(taken.notation, mode, origin);
        else actions.roll(taken.notation, origin);
    };

    const pending = new Set<Element>();
    let timer = 0;
    const chipBlocks = () => {
        timer = 0;
        const blocks = [...pending];
        pending.clear();
        const baseRoll = actions.baseRoll();
        // Atlas's links Dice+ rolls look like our chips; the ones it leaves (hit points) keep Atlas's look
        for (const block of blocks) {
            block.querySelectorAll<HTMLElement>('.atlas-dice-link').forEach(link => {
                link.toggleClass('dice-plus-chip', takenDice(link, baseRoll) !== null);
            });
        }
        if (!actions.scanText()) return;
        for (const block of blocks) {
            if (!block.isConnected) continue;
            const sourcePath = sourcePathOf(block);
            for (const node of textNodes(block as HTMLElement)) {
                if (!node.parentElement?.closest('input, textarea, [contenteditable="true"]')) chipText(node, actions, sourcePath);
            }
        }
    };
    const observer = new win.MutationObserver(records => {
        for (const record of records) {
            const target = record.target as Element;
            const inside = target.closest?.(ATLAS_BLOCK);
            if (inside) pending.add(inside);
            for (const added of Array.from(record.addedNodes)) {
                // nodeType, not instanceof or instanceOf(): safe in every window on every Obsidian since minAppVersion
                if (added.nodeType !== Node.ELEMENT_NODE) continue;
                const node = added as Element;
                if (node.matches(ATLAS_BLOCK)) pending.add(node);
                node.querySelectorAll(ATLAS_BLOCK).forEach(block => pending.add(block));
            }
        }
        if (pending.size > 0) {
            win.clearTimeout(timer);
            timer = win.setTimeout(chipBlocks, SETTLE_MS);
        }
    });
    observer.observe(doc.body, { childList: true, subtree: true });
    doc.querySelectorAll(ATLAS_BLOCK).forEach(block => pending.add(block));
    if (pending.size > 0) timer = win.setTimeout(chipBlocks, SETTLE_MS);

    // Before the page's own handlers: capture on the window runs first
    const types = ['click', 'contextmenu', 'keydown'] as const;
    for (const type of types) win.addEventListener(type, take, true);
    return () => {
        observer.disconnect();
        win.clearTimeout(timer);
        for (const type of types) win.removeEventListener(type, take, true);
    };
}
