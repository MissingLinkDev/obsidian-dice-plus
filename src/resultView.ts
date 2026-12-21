// How the Obsidian Plugin draws a finished roll, laid out as the Dice+
// results panel does: the full card at the player's Result Detail ("NAME:
// TARGET", the dice line with kept dice in the accent and criticals marked,
// the notation, "=" and the total, Reroll and Replay side by side at the top
// right; every line one line, scrolling while hovered when cut) and the
// compact card older rolls show as (when, the
// notation, the total; a click opens the full card), and the compact popup
// card (who rolled, the notation, the total). The tree comes from the
// SDK's presentation, so a card reads the same here as in Dice+. Plain DOM
// in Obsidian's own styles. Called by the popup (resultCard.ts) and the
// panel's recent rolls (panelView.ts). CONTEXT.md: Roll Presentation, Result Detail.
import { setIcon, setTooltip } from 'obsidian';
import { rollTotal, totalText } from './resultText';
import { presentationAtDetail, totalLines, RESULT_ACTIONS_CLEARANCE, RESULT_CARD_SIZES, type ResultDetail } from './resultDetail';
import { presentation, type Critical, type HistoryEntry, type PresentedNode, type RollPresentation, type RollTarget } from '@dice-plus/sdk';

/** A roll as both the result event and the history list carry it */
export type ShownRoll = Pick<HistoryEntry, 'playerId' | 'playerName' | 'rollAs' | 'rollTarget' | 'timestamp' | 'result'>;

/** Who rolled: the player, or a Roll As name with the player after it, dimmer ("Assassin · Theo"). */
function rollerName(el: HTMLElement, roll: ShownRoll): void {
    if (!roll.rollAs) {
        el.appendText(roll.playerName);
        return;
    }
    el.appendText(roll.rollAs);
    el.createSpan({ cls: 'dice-plus-result-player', text: ` · ${roll.playerName}` });
}

export interface ResultActions {
    /** The roller's color, if the Room knows it */
    colorOf(playerId: string): string | undefined;
    /** Whether others could see rolls: a card then says who it was rolled to */
    inRoom(): boolean;
    /** Whether this player rolled it, so it can be rolled again */
    isOwn(playerId: string): boolean;
    /** Roll the same notation again, to the same players */
    reroll(roll: ShownRoll): void;
    /** Throw this roll's dice again on this screen, if it can be */
    replay?(roll: ShownRoll): void;
    /** How much of each roll the full card shows */
    detail(): ResultDetail;
}

const TARGET_NAMES: Record<RollTarget, string> = { everyone: 'Everyone', self: 'Self', dm: 'GM & Self', gm_only: 'GM Only' };

/** Longest Text Face shown whole in the dice line; longer ones are cut, with the full text on hover */
const MAX_DIE_TEXT = 10;

/** The roller's color as the card's edge */
function edge(el: HTMLElement, roll: ShownRoll, actions: ResultActions): void {
    const color = actions.colorOf(roll.playerId);
    if (color) el.setCssProps({ '--dice-plus-roller': color });
}

/** A number, highlighted green or red when it is critical, as Dice+'s CriticalValue does */
function critical(parent: HTMLElement, text: string | number, flags: Critical): void {
    if (!flags.success && !flags.failure) {
        parent.appendText(String(text));
        return;
    }
    const title = flags.success && flags.failure ? 'Critical success and failure' : flags.success ? 'Critical success' : 'Critical failure';
    const span = parent.createSpan({ cls: 'dice-plus-crit', text: String(text), attr: { 'aria-label': `${text}, ${title}` } });
    span.addClass(flags.success && flags.failure ? 'is-both' : flags.success ? 'is-success' : 'is-failure');
    setTooltip(span, title);
}

/** One node of the presentation tree, as the results panel's dice line writes it. */
function renderNode(parent: HTMLElement, node: PresentedNode): void {
    switch (node.kind) {
        case 'constant':
            parent.appendText(String(node.value));
            return;
        case 'missing':
            parent.appendText('0');
            return;
        case 'table':
            parent.appendText(node.partValues.length ? node.partValues.join(', ') : String(node.total));
            return;
        case 'condensed':
            parent.appendText(`${node.count}${node.diceType}: `);
            if (node.totalText !== undefined) parent.appendText(node.totalText);
            else critical(parent, node.total, node.critical);
            if (node.description) parent.appendText(` ${node.description}`);
            parent.createSpan({ cls: 'dice-plus-faint', text: ' (condensed)' });
            return;
        case 'dice': {
            const total = () => {
                if (node.totalText !== undefined) parent.appendText(node.totalText);
                else critical(parent, node.total, node.critical);
            };
            if (!node.showDice) {
                total();
            } else {
                parent.appendText('[');
                node.dice.forEach((die, index) => {
                    if (index > 0) parent.appendText(', ');
                    const long = die.text.length > MAX_DIE_TEXT;
                    const span = parent.createSpan({ cls: die.highlighted ? 'dice-plus-kept' : undefined });
                    critical(span, long ? `${die.text.slice(0, MAX_DIE_TEXT - 1)}…` : die.text, die.critical);
                    const hover = die.detail ?? (long ? die.text : undefined);
                    if (hover) setTooltip(span, hover);
                });
                parent.appendText(']');
                if (node.totalText === undefined) {
                    parent.appendText(' ');
                    total();
                }
            }
            if (node.description) parent.appendText(` ${node.description}`);
            return;
        }
        case 'math':
            if (node.parentheses) parent.appendText('(');
            renderNode(parent, node.left);
            parent.appendText(` ${node.operator} `);
            renderNode(parent, node.right);
            if (node.parentheses) parent.appendText(')');
            // A Run Label ("2d8+5 #Slashing") reads like a labelled die: its parts, subtotal, label
            if (node.run) parent.appendText(` ${node.run.total} ${node.run.label}`);
            return;
        case 'group':
            parent.appendText('(');
            node.members.forEach((member, index) => {
                if (index > 0) parent.appendText(', ');
                const span = parent.createSpan({ cls: member.kept ? undefined : 'dice-plus-dropped' });
                if (member.label) span.createSpan({ cls: 'dice-plus-strong', text: `${member.label}: ` });
                renderNode(span, member.node);
            });
            parent.appendText(`)${node.operator} = ${node.total}`);
            return;
    }
}

/** The roll's math line: the expression, or the parts joined by their signs */
function renderBody(parent: HTMLElement, shown: RollPresentation): void {
    const { body } = shown;
    if (body.kind === 'expression') return renderNode(parent, body.node);
    if (body.kind === 'fallback') {
        body.parts.forEach((part, index) => {
            if (index > 0) parent.appendText(part.negative ? ' - ' : ' + ');
            else if (part.negative) parent.appendText('-');
            renderNode(parent, part.node);
        });
    }
}

/** "Skull ×2 · Boon": the count only when a face came up more than once */
function renderTally(parent: HTMLElement, tally: Record<string, number>): void {
    Object.entries(tally).forEach(([label, count], index) => {
        if (index > 0) parent.createSpan({ cls: 'dice-plus-faint', text: ' · ' });
        parent.appendText(label);
        if (count > 1) parent.createSpan({ cls: 'dice-plus-tally-count', text: ` ×${count}` });
    });
}

/** Scroll speed of a cut line while hovered, in pixels per second */
const SCROLL_SPEED = 60;

/**
 * One line that never wraps: cut with an ellipsis, scrolled end to end and
 * back while hovered when it is cut, still under Reduce Motion. Returns the
 * span to fill.
 */
function oneLine(parent: HTMLElement, cls: string): HTMLElement {
    const line = parent.createDiv({ cls: `dice-plus-line ${cls}` });
    const inner = line.createSpan();
    let animation: Animation | null = null;
    line.addEventListener('mouseenter', () => {
        if (animation || line.scrollWidth - line.clientWidth <= 1) return;
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        inner.addClass('is-scrolling');
        const distance = inner.offsetWidth - line.clientWidth + 8;
        animation = inner.animate(
            [{ transform: 'translateX(0)' }, { transform: `translateX(${-distance}px)` }],
            { duration: Math.max(1200, (distance / SCROLL_SPEED) * 1000), delay: 300, endDelay: 600, iterations: Infinity, direction: 'alternate', easing: 'linear' },
        );
    });
    line.addEventListener('mouseleave', () => {
        animation?.cancel();
        animation = null;
        inner.removeClass('is-scrolling');
    });
    return inner;
}

/** "Label 1d20+5": the label bold, the notation fainter */
function renderNotation(parent: HTMLElement, label: string | undefined, notation: string, cls = ''): void {
    const line = oneLine(parent, `dice-plus-result-notation ${cls}`);
    if (label) line.createSpan({ cls: 'dice-plus-result-label', text: label });
    if (notation) line.createSpan({ cls: 'dice-plus-result-notation-text', text: notation });
    setTooltip(line.parentElement!, label ? `${label} — ${notation}` : notation);
}

/** Totals: the labeled subtotals as a small two-column list */
function renderTotalLines(parent: HTMLElement, node: PresentedNode): void {
    const lines = totalLines(node);
    if (lines.length === 0) return;
    const list = parent.createEl('dl', { cls: 'dice-plus-result-lines' });
    for (const line of lines) {
        const cls = line.dropped ? 'dice-plus-dropped' : undefined;
        list.createEl('dt', { cls, text: line.label });
        const value = list.createEl('dd', { cls });
        if (line.totalText !== undefined) value.setText(line.totalText);
        else critical(value, line.total, line.critical);
    }
}

/** The "|=|" between the dice and the total */
function renderEquals(parent: HTMLElement, compact = false): void {
    const divider = parent.createDiv({ cls: compact ? 'dice-plus-result-equals is-row' : 'dice-plus-result-equals' });
    divider.createDiv({ cls: 'dice-plus-result-bar' });
    divider.createDiv({ cls: 'dice-plus-result-equals-sign', text: '=' });
    divider.createDiv({ cls: 'dice-plus-result-bar' });
}

/** An icon button in the card's top-right row */
function action(parent: HTMLElement, icon: string, label: string, run: () => void): void {
    const button = parent.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': label } });
    setIcon(button, icon);
    setTooltip(button, label, { placement: 'top' });
    button.addEventListener('click', event => {
        event.stopPropagation();
        run();
    });
}

/** The full card, as the Dice+ results panel lays it out, at the player's Result Detail. */
export function renderResultCard(parent: HTMLElement, roll: ShownRoll, actions: ResultActions): HTMLElement {
    const detail = actions.detail();
    const full = presentation.present(roll.result);
    const shown = presentationAtDetail(full, detail);
    const size = RESULT_CARD_SIZES[detail];
    const card = parent.createDiv({ cls: 'dice-plus-result' });
    card.setCssProps({
        '--dice-plus-pad-y': `${size.paddingY}px`,
        '--dice-plus-pad-x': `${size.paddingX}px`,
        '--dice-plus-gap': `${size.gap}px`,
        '--dice-plus-roller-size': `${size.rollerSize}px`,
        '--dice-plus-math-size': `${size.mathSize}px`,
        '--dice-plus-notation-size': `${size.notationSize}px`,
        '--dice-plus-equals-size': `${size.equalsSize}px`,
        '--dice-plus-total-size': `${size.totalSize}px`,
        '--dice-plus-total-clearance': `${Math.max(0, RESULT_ACTIONS_CLEARANCE - size.paddingY)}px`,
    });
    edge(card, roll, actions);
    const own = actions.isOwn(roll.playerId);
    const canReplay = !!roll.result.replay && !!actions.replay;
    const time = new Date(roll.timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    // "{Name}: {Target}", or the name alone when nobody else sees rolls
    const head = (el: HTMLElement, spansCard: boolean) => {
        const row = el.createDiv({ cls: 'dice-plus-result-head' });
        if (spansCard && (own || canReplay)) row.addClass('is-spanning');
        const title = oneLine(row, 'dice-plus-result-heading');
        rollerName(title.createSpan({ cls: 'dice-plus-result-name' }), roll);
        if (actions.inRoom()) title.createSpan({ cls: 'dice-plus-result-target', text: `: ${TARGET_NAMES[roll.rollTarget] ?? 'Everyone'}` });
        row.createSpan({ cls: 'dice-plus-result-time', text: time });
    };

    if (shown.body.kind === 'rows') {
        const rows = card.createDiv({ cls: 'dice-plus-result-rows' });
        head(rows, true);
        shown.body.rows.forEach((row, index) => {
            if (index > 0) rows.createDiv({ cls: 'dice-plus-result-row-divider' });
            if (detail === 'totals') {
                // A row's name (its label, or its notation when it has neither label nor labeled parts), its labeled parts, its total
                const content = rows.createDiv({ cls: 'dice-plus-result-content' });
                const left = content.createDiv({ cls: 'dice-plus-result-left' });
                if (row.label || totalLines(row.node).length === 0) renderNotation(left, row.label, row.label ? '' : row.notation, 'is-row-name');
                renderTotalLines(left, row.node);
                const value = content.createDiv({ cls: 'dice-plus-result-row-value' });
                if (row.numberless && row.tally) renderTally(value, row.tally);
                else critical(value, row.total, row.critical);
                return;
            }
            const content = rows.createDiv({ cls: 'dice-plus-result-content' });
            const left = content.createDiv({ cls: 'dice-plus-result-left' });
            renderNode(oneLine(left, 'dice-plus-result-dice is-row'), row.node);
            renderNotation(left, row.label, row.notation);
            if (row.numberless && row.tally) {
                renderTally(content.createDiv({ cls: 'dice-plus-result-row-tally' }), row.tally);
            } else {
                renderEquals(content, true);
                const total = content.createDiv({ cls: 'dice-plus-result-total is-row' });
                critical(total, row.total, row.critical);
                if (row.tally) renderTally(total.createDiv({ cls: 'dice-plus-result-total-tally', text: '+ ' }), row.tally);
                setTooltip(total, totalText(row));
            }
        });
        if (detail === 'totals') renderNotation(rows, shown.label, shown.notation);
    } else {
        const textOnly = shown.numberless && !!shown.tally;
        const content = card.createDiv({ cls: 'dice-plus-result-content' });
        const left = content.createDiv({ cls: 'dice-plus-result-left' });
        // Without a total column the roller line runs under the actions, so it stops short of them
        head(left, textOnly);
        if (textOnly && shown.tally) renderTally(left.createDiv({ cls: 'dice-plus-result-tally-headline' }), shown.tally);
        if (detail === 'totals') {
            if (full.body.kind === 'expression') renderTotalLines(left, full.body.node);
        } else {
            const dice = oneLine(left, textOnly ? 'dice-plus-result-dice is-text-only' : 'dice-plus-result-dice');
            renderBody(dice, shown);
        }
        renderNotation(left, shown.label, shown.notation);
        if (!textOnly) {
            renderEquals(content);
            const total = content.createDiv({ cls: 'dice-plus-result-total' });
            critical(total, shown.total, shown.critical);
            if (shown.tally) renderTally(total.createDiv({ cls: 'dice-plus-result-total-tally', text: '+ ' }), shown.tally);
            setTooltip(total, totalText(shown));
        }
    }

    // Reroll (the roller's) and Replay (everyone's), side by side above the total
    if (own || canReplay) {
        const row = card.createDiv({ cls: 'dice-plus-result-actions' });
        if (own) action(row, 'rotate-ccw', 'Reroll', () => actions.reroll(roll));
        if (canReplay) action(row, 'refresh-cw', 'Replay', () => actions.replay?.(roll));
    }
    return card;
}

/** The compact card a new roll pops up as, as Dice+'s result popover shows it: who rolled, the notation, the total, Reroll. */
export function renderResultToast(parent: HTMLElement, roll: ShownRoll, actions: ResultActions): HTMLElement {
    const shown = presentation.present(roll.result);
    const toast = parent.createDiv({ cls: 'dice-plus-result-toast' });
    edge(toast, roll, actions);
    const left = toast.createDiv({ cls: 'dice-plus-result-toast-left' });
    rollerName(left.createDiv({ cls: 'dice-plus-result-toast-name' }), roll);
    left.createDiv({ cls: 'dice-plus-result-toast-notation', text: roll.result.diceNotation });
    const right = toast.createDiv({ cls: 'dice-plus-result-toast-right' });
    const total = right.createDiv({ cls: 'dice-plus-result-toast-total' });
    const text = rollTotal(shown);
    if (shown.body.kind === 'rows') total.setText(text);
    else critical(total, text, shown.critical);
    setTooltip(total, text);
    if (actions.isOwn(roll.playerId)) action(right, 'rotate-ccw', 'Reroll', () => actions.reroll(roll));
    return toast;
}

/** "Just now", "5m ago", "2h ago", then the date, as Dice+'s roll history says it */
function since(timestamp: number): string {
    const diff = Date.now() - timestamp;
    if (diff < 60_000) return 'Just now';
    if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
    if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
    return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** The compact card an older roll shows as: when, the notation, the total, Reroll, and the chevron that opens it. */
export function renderResultRow(parent: HTMLElement, roll: ShownRoll, actions: ResultActions): HTMLElement {
    const shown = presentation.present(roll.result);
    const row = parent.createDiv({ cls: 'dice-plus-result-row' });
    edge(row, roll, actions);
    const left = row.createDiv({ cls: 'dice-plus-result-row-left' });
    left.createDiv({ cls: 'dice-plus-result-row-time', text: since(roll.timestamp) });
    const notation = left.createDiv({ cls: 'dice-plus-result-row-notation', text: roll.result.diceNotation });
    setTooltip(notation, roll.result.diceNotation);
    const right = row.createDiv({ cls: 'dice-plus-result-row-right' });
    const total = right.createDiv({ cls: 'dice-plus-result-row-total' });
    const text = rollTotal(shown);
    if (shown.body.kind === 'rows') total.setText(text);
    else critical(total, text, shown.critical);
    setTooltip(total, text);
    if (actions.isOwn(roll.playerId)) action(right, 'rotate-ccw', 'Reroll', () => actions.reroll(roll));
    setIcon(right.createSpan({ cls: 'dice-plus-result-row-chevron' }), 'chevron-down');
    return row;
}
