// A finished roll as plain text, laid out as the result card's lines: the
// dice line ("[11] + 8"), the total with its Text Faces, and one total per row
// of a multi-roll. Pure, from the SDK's presentation; the result cards
// (resultView.ts) use its totals and the roll log (rollLog.ts) all of it.
// CONTEXT.md: Roll Presentation.
import type { PresentedNode, RollPresentation } from '@dice-plus/sdk';

/** One node of the presentation tree as the card's dice line writes it, without the styling. */
export function nodeText(node: PresentedNode): string {
    switch (node.kind) {
        case 'constant':
            return String(node.value);
        case 'missing':
            return '0';
        case 'table':
            return node.partValues.length ? node.partValues.join(', ') : String(node.total);
        case 'condensed': {
            const total = node.totalText ?? String(node.total);
            return `${node.count}${node.diceType}: ${total}${node.description ? ` ${node.description}` : ''} (condensed)`;
        }
        case 'dice': {
            const total = node.totalText ?? String(node.total);
            let text = total;
            if (node.showDice) {
                const dice = `[${node.dice.map(die => die.text).join(', ')}]`;
                text = node.totalText === undefined ? `${dice} ${total}` : dice;
            }
            return node.description ? `${text} ${node.description}` : text;
        }
        case 'math': {
            const text = `${nodeText(node.left)} ${node.operator} ${nodeText(node.right)}`;
            // A Run Label ("2d8+5 #Slashing") reads like a labelled die: its parts, subtotal, label
            if (node.run) return `(${text}) ${node.run.total} ${node.run.label}`;
            return node.parentheses ? `(${text})` : text;
        }
        case 'group': {
            const members = node.members.map(member => `${member.label ? `${member.label}: ` : ''}${nodeText(member.node)}`);
            return `(${members.join(', ')})${node.operator} = ${node.total}`;
        }
    }
}

/** The roll's dice line: the expression, or the parts joined by their signs. Empty for a multi-roll, whose rows have their own. */
export function bodyText(shown: RollPresentation): string {
    const { body } = shown;
    if (body.kind === 'expression') return nodeText(body.node);
    if (body.kind === 'fallback') {
        return body.parts.map((part, index) => {
            const text = nodeText(part.node);
            if (index === 0) return part.negative ? `-${text}` : text;
            return `${part.negative ? '-' : '+'} ${text}`;
        }).join(' ');
    }
    return '';
}

/** The total as one line of text: Text Faces only, the number and its Tally, or the number */
export function totalText(result: { total: number; tally?: Record<string, number>; numberless: boolean }): string {
    const tally = result.tally ? Object.entries(result.tally).map(([label, count]) => (count > 1 ? `${count}× ${label}` : label)).join(', ') : '';
    if (result.numberless && tally) return tally;
    return tally ? `${result.total} + ${tally}` : String(result.total);
}

/** A roll's total for a compact line: each row's for a multi-roll, which would misread as one sum */
export function rollTotal(shown: RollPresentation): string {
    return shown.body.kind === 'rows' ? shown.body.rows.map(totalText).join(' | ') : totalText(shown);
}
