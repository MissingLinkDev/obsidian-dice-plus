// Result Detail: how much of a roll the result cards show, Full, Condensed or
// Totals, as Dice+ draws them. Full is the presentation as it is; Condensed
// collapses every dice term and labeled Run to one number; Totals keeps only
// the labeled subtotals and the total. Also the card's sizes at each level,
// the visual spec every Dice+ result card follows. Used by resultView.ts and
// the settings tab. CONTEXT.md: Result Detail.
import type { Critical, PresentedMember, PresentedNode, RollPresentation } from '@dice-plus/sdk';

export const RESULT_DETAILS = { full: 'Full', condensed: 'Condensed', totals: 'Totals' } as const;
export type ResultDetail = keyof typeof RESULT_DETAILS;

/** A result card's sizes at one level, in CSS pixels as drawn */
export interface ResultCardSize {
    paddingY: number;
    paddingX: number;
    gap: number;
    rollerSize: number;
    mathSize: number;
    notationSize: number;
    equalsSize: number;
    totalSize: number;
}

export const RESULT_CARD_SIZES: Readonly<Record<ResultDetail, ResultCardSize>> = {
    full: { paddingY: 16, paddingX: 14, gap: 13, rollerSize: 11, mathSize: 15, notationSize: 10, equalsSize: 14, totalSize: 32 },
    condensed: { paddingY: 14, paddingX: 14, gap: 12, rollerSize: 11, mathSize: 15, notationSize: 10, equalsSize: 14, totalSize: 32 },
    totals: { paddingY: 12, paddingX: 14, gap: 12, rollerSize: 11, mathSize: 14, notationSize: 10, equalsSize: 14, totalSize: 31 },
};

/** Room the Reroll and Replay row takes at the card's top right; the total keeps clear of it */
export const RESULT_ACTIONS_CLEARANCE = 32;

const NO_CRITICAL: Critical = { success: false, failure: false };

const anyCritical = (a: Critical, b: Critical): Critical => ({ success: a.success || b.success, failure: a.failure || b.failure });

/** Critical flags of everything that still counts under a node */
export function nodeCritical(node: PresentedNode): Critical {
    switch (node.kind) {
        case 'dice':
        case 'condensed':
            return node.critical;
        case 'math':
            return anyCritical(nodeCritical(node.left), nodeCritical(node.right));
        case 'group':
            return node.members.filter(member => member.kept).reduce((critical, member) => anyCritical(critical, nodeCritical(member.node)), NO_CRITICAL);
        default:
            return NO_CRITICAL;
    }
}

/** A node's total, worked out where the tree doesn't carry it */
function nodeTotal(node: PresentedNode): number {
    switch (node.kind) {
        case 'constant':
            return node.value;
        case 'missing':
            return 0;
        case 'math': {
            if (node.run) return node.run.total;
            const left = nodeTotal(node.left);
            const right = nodeTotal(node.right);
            if (node.operator === '-') return left - right;
            if (node.operator === '*') return left * right;
            if (node.operator === '/') return Math.floor(left / right);
            return left + right;
        }
        default:
            return node.total;
    }
}

/** A group member's own total: newer SDKs carry it, older ones are worked out here */
const memberTotal = (member: PresentedMember) => (member as PresentedMember & { total?: number }).total ?? nodeTotal(member.node);

/** One number standing in for a term: a dice node that shows only its total */
function valueNode(total: number, critical: Critical, description?: string, totalText?: string): PresentedNode {
    return {
        kind: 'dice',
        dice: [],
        showDice: false,
        total,
        ...(totalText !== undefined && { totalText }),
        critical,
        ...(description && { description }),
    };
}

/** Condensed: each dice term shows its total, each labeled Run its subtotal and label, group members their totals */
export function condenseNode(node: PresentedNode): PresentedNode {
    switch (node.kind) {
        case 'dice':
        case 'condensed':
            return valueNode(node.total, node.critical, node.description, node.totalText);
        case 'table':
            return valueNode(node.total, NO_CRITICAL);
        case 'math':
            if (node.run) return valueNode(node.run.total, nodeCritical(node), node.run.label);
            return { ...node, left: condenseNode(node.left), right: condenseNode(node.right) };
        case 'group':
            return {
                ...node,
                members: node.members.map(member => ({
                    ...member,
                    node: valueNode(memberTotal(member), member.kept ? nodeCritical(member.node) : NO_CRITICAL),
                })),
            };
        default:
            return node;
    }
}

/** A presentation at the given level; Totals draws its lines from `totalLines` */
export function presentationAtDetail(shown: RollPresentation, detail: ResultDetail): RollPresentation {
    if (detail === 'full') return shown;
    const { body } = shown;
    switch (body.kind) {
        case 'expression':
            return { ...shown, body: { kind: 'expression', node: condenseNode(body.node) } };
        case 'rows':
            return { ...shown, body: { kind: 'rows', rows: body.rows.map(row => ({ ...row, node: condenseNode(row.node) })) } };
        case 'fallback':
            return { ...shown, body: { ...body, parts: body.parts.map(part => ({ ...part, node: condenseNode(part.node) })) } };
    }
}

/** One labeled subtotal on a Totals card */
export interface TotalLine {
    label: string;
    total: number;
    totalText?: string;
    critical: Critical;
    /** A group member the group dropped */
    dropped: boolean;
}

/** Totals: every labeled part of a roll; unlabeled parts count only toward the total. Empty when nothing is labeled. */
export function totalLines(node: PresentedNode, lines: TotalLine[] = []): TotalLine[] {
    switch (node.kind) {
        case 'math':
            if (node.run) lines.push({ label: node.run.label, total: node.run.total, critical: nodeCritical(node), dropped: false });
            else {
                totalLines(node.left, lines);
                totalLines(node.right, lines);
            }
            break;
        case 'dice':
        case 'condensed':
            if (node.description) {
                lines.push({ label: node.description, total: node.total, ...(node.totalText !== undefined && { totalText: node.totalText }), critical: node.critical, dropped: false });
            }
            break;
        case 'group':
            node.members.forEach(member => {
                if (member.label) lines.push({ label: member.label, total: memberTotal(member), critical: member.kept ? nodeCritical(member.node) : NO_CRITICAL, dropped: !member.kept });
            });
            break;
        default:
            break;
    }
    return lines;
}
