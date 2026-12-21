// Result Detail (resultDetail.ts): what Condensed and Totals keep of a roll,
// the same cases Dice+ holds its own cards to.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { presentation } from '@dice-plus/sdk';
import { presentationAtDetail, totalLines, RESULT_CARD_SIZES, RESULT_DETAILS } from '../src/resultDetail.ts';

const die = (diceType, value, extra = {}) => ({ diceType, value, kept: true, ...extra });
const group = (diceType, dice, total = dice.filter(d => d.kept).reduce((sum, d) => sum + d.value, 0), extra = {}) => ({ diceType, dice, total, ...extra });
const present = (diceNotation, groups, totalValue) => presentation.present({ diceNotation, groups, totalValue, rollSummary: '' });

/** A node as plain text, the way the card's dice line reads */
function text(node) {
    switch (node.kind) {
        case 'constant': return String(node.value);
        case 'dice': return `${node.showDice ? `[${node.dice.map(d => d.text).join(', ')}] ` : ''}${node.totalText ?? node.total}${node.description ? ` ${node.description}` : ''}`;
        case 'math': {
            const inner = `${text(node.left)} ${node.operator} ${text(node.right)}`;
            if (node.run) return `(${inner}) ${node.run.total} ${node.run.label}`;
            return node.parentheses ? `(${inner})` : inner;
        }
        case 'group': return `(${node.members.map(m => text(m.node)).join(', ')})${node.operator} = ${node.total}`;
        default: return String(node.total ?? '');
    }
}
const condensed = shown => text(presentationAtDetail(shown, 'condensed').body.node);
const lines = shown => totalLines(shown.body.node).map(line => `${line.dropped ? '~' : ''}${line.label} ${line.totalText ?? line.total}`);

test('Full is the presentation unchanged', () => {
    const shown = present('3d6+5', [group('d6', [die('d6', 1), die('d6', 2), die('d6', 3)])], 11);
    assert.equal(presentationAtDetail(shown, 'full'), shown);
});

test('Condensed shows one total per dice term, keeping constants and operators', () => {
    const shown = present('3d6+1d4+5', [group('d6', [die('d6', 3), die('d6', 4), die('d6', 4)]), group('d4', [die('d4', 2)])], 18);
    assert.equal(condensed(shown), '11 + 2 + 5');
});

test('Condensed keeps unlabeled parentheses and shows only the kept total', () => {
    assert.equal(condensed(present('(2d6+3)*2', [group('d6', [die('d6', 1), die('d6', 2)])], 12)), '(3 + 3) * 2');
    assert.equal(condensed(present('2d20kh1+7', [group('d20', [die('d20', 16), die('d20', 4, { kept: false })])], 23)), '16 + 7');
});

test('Condensed collapses a labeled Run to its subtotal and label; Totals lists the labeled parts', () => {
    const shown = present('2d8+5 #Slashing + 1d6 #Fire', [group('d8', [die('d8', 6), die('d8', 3)]), group('d6', [die('d6', 4)], 4, { description: 'Fire' })], 18);
    assert.equal(condensed(shown), '14 Slashing + 4 Fire');
    assert.deepEqual(lines(shown), ['Slashing 14', 'Fire 4']);
});

test('Condensed group members show their totals', () => {
    const shown = present('(3d6, 3d6)kh1', [
        group('d6', [die('d6', 1), die('d6', 4), die('d6', 6)]),
        group('d6', [die('d6', 2), die('d6', 3), die('d6', 4)].map(d => ({ ...d, kept: false, groupDropped: true })), 9),
    ], 11);
    assert.equal(condensed(shown), '(11, 9)kh1 = 11');
    assert.deepEqual(presentationAtDetail(shown, 'condensed').body.node.members.map(member => member.kept), [true, false]);
    assert.deepEqual(lines(shown), []);
});

test('Totals lists labeled parts only; unlabeled ones count only toward the total', () => {
    assert.deepEqual(lines(present('1d20+5 #Hit + 2', [group('d20', [die('d20', 8)])], 15)), ['Hit 13']);
});

test('a multi-roll row lists its labeled parts in Totals', () => {
    const shown = present('1d20+7 # Venomfang Bite, (2d10 + 4) # Piercing + (2d6) # Poison', [
        group('d20', [die('d20', 4)]), group('d10', [die('d10', 5), die('d10', 6)]), group('d6', [die('d6', 3), die('d6', 1)]),
    ], 30);
    const [bite, damage] = presentationAtDetail(shown, 'totals').body.rows;
    assert.equal(bite.label, 'Venomfang Bite');
    assert.deepEqual(totalLines(bite.node), []);
    assert.deepEqual(totalLines(damage.node).map(line => `${line.label} ${line.total}`), ['Piercing 15', 'Poison 4']);
});

test('a crit colors the number that still holds the die', () => {
    const shown = present('1d20+5 #Hit + 1d6', [group('d20', [die('d20', 20, { criticalSuccess: true })]), group('d6', [die('d6', 3)])], 28);
    assert.equal(totalLines(shown.body.node)[0].critical.success, true);
    const node = presentationAtDetail(shown, 'condensed').body.node;
    assert.equal(node.left.critical.success, true);
    assert.equal(node.right.critical.success, false);
});

test('every level has a card size', () => {
    for (const detail of Object.keys(RESULT_DETAILS)) assert.ok(RESULT_CARD_SIZES[detail].totalSize > 0, detail);
});
