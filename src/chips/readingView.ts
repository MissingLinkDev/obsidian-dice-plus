// Roll Chips in Reading view: a Markdown post-processor turning notation in a
// note's plain text, and our `dice:` / `dice-mod:` inline code, into buttons, and
// the `dice-plus` fence into a list of them. It skips code, links and
// frontmatter. Alone it runs after other plugins (sortOrder), leaving what Dice
// Roller already made a chip; with Atlas VTT on it runs before Atlas instead,
// and afterwards takes over the dice links Atlas still made in the note, so
// notes roll on Dice+ while Atlas's statblocks keep their own. Registered by
// main.ts; what a chip does is ChipActions'. CONTEXT.md: Roll Chip.
import type { MarkdownPostProcessorContext } from 'obsidian';
import { findRollChips, readInlineCode } from '../rollChips';
import { wholeNotation, withLabel } from '../notation';
import type { ModChipTarget } from '../diceMod';
import type { ChipActions } from './chipActions';
import { showModMenu, type ModMenuChoices } from './modMenu';

/** After Atlas VTT and Dice Roller (both run at 0), so their chips are already in the DOM */
export const READING_SORT_ORDER = 100;

/** Before Atlas VTT (0): our chips are buttons, which Atlas leaves alone */
export const BEFORE_ATLAS_SORT_ORDER = -100;

/** Atlas VTT's statblocks: their dice links carry the creature's ability and stay Atlas's */
const ATLAS_STATBLOCK = '.atlas-statblock, .atlas-statblock-fence, .atlas-sb-markdown';

/** Never scanned: code, links, frontmatter and properties, math, other plugins' chips, our own */
const SKIP = [
    'code', 'pre', 'a', 'button', 'script', 'style', 'svg', 'mjx-container', '.math',
    '.frontmatter', '.metadata-container', '.internal-embed',
    '.atlas-dice-link', '.atlas-editor-dice', '.dice-roller', '.dice-plus-chip',
].join(',');

/**
 * A chip button: click rolls (or, for a `dice-mod:` chip, `onRoll` rolls it into
 * the note), right-click opens the grid with its notation.
 */
export function chipButton(notation: string, actions: ChipActions, text = notation, onRoll?: () => void): HTMLButtonElement {
    const button = createEl('button', { cls: 'dice-plus-chip', text, attr: { 'data-notation': notation, 'aria-label': `Roll ${notation}` } });
    if (onRoll) button.addClass('is-mod');
    button.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        if (onRoll) onRoll();
        else actions.roll(notation);
    });
    button.addEventListener('contextmenu', event => {
        event.preventDefault();
        event.stopPropagation();
        actions.edit(notation);
    });
    return button;
}

/** A rolled `dice-mod:` chip: shows the total; a click (or right-click) offers Reroll, Reset and Keep as text. */
export function rolledChipButton(notation: string, total: string, choices: ModMenuChoices): HTMLButtonElement {
    const button = createEl('button', { cls: 'dice-plus-chip is-mod is-rolled', text: total, attr: { 'data-notation': notation, 'aria-label': `${notation} rolled ${total}` } });
    const open = (event: MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
        showModMenu(event, notation, total, choices);
    };
    button.addEventListener('click', open);
    button.addEventListener('contextmenu', open);
    return button;
}

/** Plain text under `el` worth scanning, with what we must skip already left out. */
function textNodes(el: HTMLElement): Text[] {
    const nodes: Text[] = [];
    const walker = el.doc.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
        acceptNode(node) {
            if (node.nodeType === Node.ELEMENT_NODE) return (node as Element).matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
            return node.nodeValue && /\d/.test(node.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
        },
    });
    for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
    return nodes;
}

/** Replace the chips' spans in one text node with buttons. */
function chipText(node: Text, actions: ChipActions): void {
    const text = node.nodeValue ?? '';
    const chips = findRollChips(text, actions.baseRoll());
    if (chips.length === 0) return;
    const parts = createFragment();
    let at = 0;
    for (const chip of chips) {
        if (chip.start > at) parts.append(text.slice(at, chip.start));
        parts.append(chipButton(chip.notation, actions, text.slice(chip.start, chip.end)));
        at = chip.end;
    }
    if (at < text.length) parts.append(text.slice(at));
    node.replaceWith(parts);
}

/**
 * Where a `dice-mod:` chip sits in the note: the line and which of its kind on
 * that line, from the section Obsidian rendered (its k-th of this code). Null
 * line when Obsidian can't say; replaceModChip then wants it to be the only one.
 */
function modTarget(code: string, k: number, el: HTMLElement, ctx: MarkdownPostProcessorContext): ModChipTarget {
    const section = ctx.getSectionInfo(el);
    if (!section) return { code, line: null, nth: 0 };
    const span = `\`${code}\``;
    const lines = section.text.split('\n');
    let seen = 0;
    for (let line = section.lineStart; line <= section.lineEnd && line < lines.length; line++) {
        let at = lines[line].indexOf(span);
        let nth = 0;
        while (at >= 0) {
            if (seen === k) return { code, line, nth };
            seen++;
            nth++;
            at = lines[line].indexOf(span, at + 1);
        }
    }
    return { code, line: null, nth: 0 };
}

/** The post-processor: our inline code first, then plain text. */
export function processReadingView(el: HTMLElement, ctx: MarkdownPostProcessorContext, actions: ChipActions): void {
    const modCounts = new Map<string, number>();
    for (const code of Array.from(el.querySelectorAll('code'))) {
        if (code.closest('pre')) continue;
        const content = code.textContent ?? '';
        const roll = readInlineCode(content);
        if (!roll) continue;
        if (roll.kind === 'mod' || roll.kind === 'rolled') {
            const k = modCounts.get(content) ?? 0;
            modCounts.set(content, k + 1);
            const target = modTarget(content.trim(), k, el, ctx);
            const reroll = () => actions.rollIntoNote(roll.notation, target, ctx.sourcePath);
            code.replaceWith(roll.kind === 'rolled'
                ? rolledChipButton(roll.notation, roll.total, { reroll, write: text => actions.replaceInNote(target, text, ctx.sourcePath) })
                : chipButton(roll.notation, actions, roll.notation, reroll));
        } else {
            code.replaceWith(chipButton(roll.notation, actions));
        }
    }
    if (!actions.scanText()) return;
    for (const node of textNodes(el)) chipText(node, actions);
}

/**
 * Atlas VTT's dice links left in a note after our pass (notation we don't find,
 * like a bare "d20") become our chips, so every roll in a note is a Dice+ roll.
 * A link whose formula isn't whole Dice+ notation stays Atlas's.
 */
export function takeOverAtlasLinks(el: HTMLElement, actions: ChipActions): void {
    for (const link of Array.from(el.querySelectorAll<HTMLElement>('.atlas-dice-link'))) {
        if (link.closest(ATLAS_STATBLOCK)) continue;
        const notation = wholeNotation(link.dataset.formula ?? link.textContent ?? '');
        if (notation) link.replaceWith(chipButton(notation, actions, link.textContent ?? notation));
    }
}

/** The `dice-plus` fence: one chip per line ("Label: notation" or just notation); the label goes with the roll, into results and history. */
export function processFence(source: string, el: HTMLElement, actions: ChipActions): void {
    const list = el.createDiv({ cls: 'dice-plus-fence' });
    for (const raw of source.split('\n')) {
        const line = raw.trim();
        if (!line) continue;
        const labelled = /^(.+?):\s*(.+)$/.exec(line);
        const notation = labelled ? labelled[2] : line;
        const found = findRollChips(notation, 'off');
        const row = list.createDiv({ cls: 'dice-plus-fence-row' });
        if (labelled) row.createSpan({ cls: 'dice-plus-fence-label', text: labelled[1] });
        if (found.length === 1 && found[0].start === 0 && found[0].end === notation.length) {
            row.append(chipButton(withLabel(found[0].notation, labelled?.[1]), actions, found[0].notation));
        } else {
            row.createSpan({ cls: 'dice-plus-fence-error', text: `Not a roll: ${notation}` });
        }
    }
}
