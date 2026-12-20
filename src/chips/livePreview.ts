// Roll Chips in Live Preview: a CodeMirror view plugin over the visible part
// of the note. Notation in plain text gets a chip mark (still text: edit it by
// clicking beside it or with the arrow keys), unless the note escapes it
// (chipEscapes.ts: `dice-plus: false`, a roll log, `%% dice-plus: off %%`
// lines, a backslash before it). Our `dice:` / `dice-mod:` inline
// code becomes a chip button, saying its own text if it has some, unless the cursor is in it. A plain click rolls,
// right-click opens the controls; a rolled `dice-mod:` shows its total and a
// click offers Reroll, Reset and Keep as text. Code, links, frontmatter and math are skipped.
// With Atlas VTT on, our clicks run before Atlas's, and a Ctrl/Cmd-click on a
// mark only Atlas made rolls on Dice+ too.
// Registered by main.ts. CONTEXT.md: Roll Chip.
import { Keymap, editorInfoField, editorLivePreviewField } from 'obsidian';
import { syntaxTree } from '@codemirror/language';
import { Prec, RangeSetBuilder, StateEffect, type Text } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { findRollChips, readInlineCode, type InlineRoll } from '../rollChips';
import { wholeNotation } from '../notation';
import { lineIsOff, offRanges, type LineRange } from '../chipEscapes';
import { chipButton, rolledChipButton } from './readingView';
import type { ChipActions } from './chipActions';
import type { ChipOrigin } from './statBlocks';
import { chipClickMode } from './clickMode';

/** Syntax nodes whose text is never scanned */
const SKIP_NODE = /codeblock|frontmatter|link|url|math|comment|html|hashtag|footref|formatting|hmd-internal|tag/;
const INLINE_CODE = /inline-code/;

/** Sent to every editor when a setting changes what becomes a chip (scanning, the Base Roll) */
export const refreshChipsEffect = StateEffect.define<null>();

class ChipWidget extends WidgetType {
    constructor(
        private readonly roll: InlineRoll,
        private readonly onRoll: () => void,
        private readonly actions: ChipActions,
        private readonly write: (replacement: string) => void,
        private readonly sourcePath?: string,
    ) {
        super();
    }

    eq(other: ChipWidget) {
        const total = (roll: InlineRoll) => roll.kind === 'rolled' ? roll.total : '';
        return other.roll.kind === this.roll.kind && other.roll.notation === this.roll.notation
            && other.roll.text === this.roll.text && total(other.roll) === total(this.roll);
    }

    toDOM() {
        const button = this.roll.kind === 'rolled'
            ? rolledChipButton(this.roll.notation, this.roll.total, { reroll: this.onRoll, write: this.write }, this.roll.text)
            : chipButton(this.roll.notation, this.actions, this.roll.text ?? this.roll.notation, this.onRoll, this.sourcePath);
        // Keep the editor from moving the cursor into the chip, which would show its source instead
        button.addEventListener('mousedown', event => event.preventDefault());
        return button;
    }

    /** The button handles its own clicks */
    ignoreEvent() {
        return true;
    }
}

interface Found {
    from: number;
    to: number;
    decoration: Decoration;
}

/** Each version of a note's text and its `%% dice-plus: off %%` ranges */
const offRangesByDoc = new WeakMap<Text, LineRange[]>();

function offRangesOf(doc: Text): LineRange[] {
    let ranges = offRangesByDoc.get(doc);
    if (!ranges) {
        ranges = offRanges(doc.toString());
        offRangesByDoc.set(doc, ranges);
    }
    return ranges;
}

function build(view: EditorView, actions: ChipActions): DecorationSet {
    const builder = new RangeSetBuilder<Decoration>();
    const { state } = view;
    if (!state.field(editorLivePreviewField, false)) return builder.finish();
    const selection = state.selection.main;
    const sourcePath = state.field(editorInfoField, false)?.file?.path;
    const scanText = actions.scanText() && !actions.autoChipsOff(sourcePath);
    const off = scanText ? offRangesOf(state.doc) : [];
    const found: Found[] = [];

    for (const { from, to } of view.visibleRanges) {
        const skips: Array<{ from: number; to: number }> = [];
        syntaxTree(state).iterate({
            from,
            to,
            enter(node) {
                const name = node.name;
                if (INLINE_CODE.test(name) && !/formatting/.test(name)) {
                    skips.push({ from: node.from, to: node.to });
                    const content = state.sliceDoc(node.from, node.to);
                    const roll = readInlineCode(content);
                    // With its backticks, unless the cursor is in it (then the source shows, as Obsidian does)
                    const start = node.from - 1;
                    const end = node.to + 1;
                    if (!roll || state.sliceDoc(start, node.from) !== '`' || state.sliceDoc(node.to, end) !== '`') return false;
                    if (selection.from <= end && selection.to >= start) return false;
                    const original = state.sliceDoc(start, end);
                    // This editor may be a table cell's, so the chip is swapped in place rather than found by line
                    const place = (marker: string) => {
                        if (view.state.sliceDoc(start, end) !== original) return false;
                        view.dispatch({ changes: { from: start, to: end, insert: marker } });
                        return true;
                    };
                    const onRoll = roll.kind === 'roll'
                        ? () => actions.roll(roll.notation, { el: null, sourcePath })
                        : () => actions.rollIntoEditor(roll.notation, original, place, sourcePath, roll.text);
                    const write = (replacement: string) => { place(replacement); };
                    found.push({ from: start, to: end, decoration: Decoration.replace({ widget: new ChipWidget(roll, onRoll, actions, write, sourcePath) }) });
                    return false;
                }
                if (SKIP_NODE.test(name)) {
                    skips.push({ from: node.from, to: node.to });
                    return false;
                }
                return undefined;
            },
        });
        if (!scanText) continue;
        // Plain text: every line in view, between the skipped spans
        skips.sort((a, b) => a.from - b.from);
        for (let pos = from; pos <= to;) {
            const line = state.doc.lineAt(pos);
            if (lineIsOff(off, line.number - 1)) {
                pos = line.to + 1;
                continue;
            }
            let segmentStart = line.from;
            const lineSkips = skips.filter(skip => skip.to > line.from && skip.from < line.to);
            for (const edge of [...lineSkips, { from: line.to, to: line.to }]) {
                const segmentEnd = Math.max(segmentStart, Math.min(edge.from, line.to));
                if (segmentEnd > segmentStart) {
                    const text = state.sliceDoc(segmentStart, segmentEnd);
                    for (const chip of findRollChips(text, actions.baseRoll())) {
                        // Written after a backslash (`\+5`): the backslash may be a syntax node of its own, so look in the note
                        if (state.sliceDoc(segmentStart + chip.start - 1, segmentStart + chip.start) === '\\') continue;
                        found.push({
                            from: segmentStart + chip.start,
                            to: segmentStart + chip.end,
                            decoration: Decoration.mark({
                                class: 'dice-plus-chip dice-plus-chip-text',
                                attributes: {
                                    'data-notation': chip.notation,
                                    ...(chip.label ? { 'data-label': chip.label } : {}),
                                    ...(chip.labelIsType ? { 'data-label-type': '' } : {}),
                                },
                            }),
                        });
                    }
                }
                segmentStart = Math.max(segmentStart, edge.to);
            }
            pos = line.to + 1;
        }
    }

    found.sort((a, b) => a.from - b.from || a.to - b.to);
    let last = -1;
    for (const item of found) {
        if (item.from < last) continue;
        builder.add(item.from, item.to, item.decoration);
        last = item.to;
    }
    return builder.finish();
}

/**
 * The notation a click in the editor should roll, and the label the words
 * around it give it: our chip's, or, on the Ctrl/Cmd-click Atlas VTT rolls
 * with, the formula of an Atlas mark we didn't chip when it is whole Dice+
 * notation (which, like any Ctrl/Cmd+click, builds a roll in the controls). A
 * plain click on Atlas's mark still edits.
 */
function clickedNotation(event: MouseEvent, actions: ChipActions): { notation: string; label?: string; labelIsType?: boolean } | null {
    // Duck-typed: a popout window's elements aren't this window's Element
    const el = event.target && 'closest' in event.target ? event.target as Element : null;
    const chip = el?.closest<HTMLElement>('.dice-plus-chip-text');
    if (chip) {
        return {
            notation: chip.dataset.notation ?? chip.textContent ?? '',
            ...(chip.dataset.label ? { label: chip.dataset.label } : {}),
            ...(chip.dataset.labelType !== undefined ? { labelIsType: true } : {}),
        };
    }
    if (event.type !== 'mousedown' || !Keymap.isModEvent(event) || !actions.scanText()) return null;
    const atlas = el?.closest<HTMLElement>('.atlas-editor-dice');
    const notation = atlas ? wholeNotation(atlas.dataset.formula ?? '') : null;
    return notation ? { notation } : null;
}

/** Where a click in the editor was: its element, the note (so a stat block note's chips roll in its name) and the chip's label. */
function clickOrigin(event: MouseEvent, view: EditorView, clicked?: { label?: string; labelIsType?: boolean }): ChipOrigin {
    const el = event.target && 'closest' in event.target ? event.target as Element : null;
    return {
        el,
        sourcePath: view.state.field(editorInfoField, false)?.file?.path,
        ...(clicked?.label ? { label: clicked.label, ...(clicked.labelIsType ? { labelIsType: true } : {}) } : {}),
    };
}

/**
 * The Live Preview extension, in two parts: the chips at lowest precedence, so
 * our mark wraps a mark Atlas VTT puts on the same notation instead of being
 * split by it, and the clicks at high precedence, so they run before Atlas's.
 */
export function livePreviewChips(actions: ChipActions) {
    const chips = ViewPlugin.fromClass(class {
        decorations: DecorationSet;

        constructor(view: EditorView) {
            this.decorations = build(view, actions);
        }

        update(update: ViewUpdate) {
            const refreshed = update.transactions.some(tr => tr.effects.some(effect => effect.is(refreshChipsEffect)));
            if (refreshed || update.docChanged || update.viewportChanged || update.selectionSet || update.focusChanged) {
                this.decorations = build(update.view, actions);
            }
        }
    }, { decorations: plugin => plugin.decorations });
    const clicks = EditorView.domEventHandlers({
        mousedown(event, view) {
            if (event.button !== 0) return false;
            const mode = chipClickMode(event);
            // Alt+click leaves the text to edit
            if (mode === 'page') return false;
            const clicked = clickedNotation(event, actions);
            if (!clicked) return false;
            event.preventDefault();
            const origin = clickOrigin(event, view, clicked);
            if (mode === 'add' || mode === 'roll') actions.build(clicked.notation, mode, origin);
            else actions.roll(clicked.notation, origin);
            return true;
        },
        contextmenu(event, view) {
            const clicked = clickedNotation(event, actions);
            if (!clicked) return false;
            event.preventDefault();
            actions.edit(clicked.notation, clickOrigin(event, view, clicked));
            return true;
        },
    });
    return [Prec.lowest(chips), Prec.high(clicks)];
}
