// Roll Chips in a note's text for the Obsidian Plugin (findRollChips): which
// spans of one stretch of plain text become chips, and what each rolls.
// Which text gets scanned at all (not code, links, frontmatter) is the
// renderer's job and is checked by hand in Obsidian.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findRollChips, readInlineCode } from '../src/rollChips.ts';

test('finds notation and a bare bonus in one line, in reading order, labelled by the words around them', () => {
    assert.deepEqual(findRollChips('Longsword 1d8+3 slashing, Stealth +5', '1d20'), [
        { start: 10, end: 15, notation: '1d8+3', label: 'Slashing', labelIsType: true },
        { start: 34, end: 36, notation: '1d20+5', label: 'Stealth' },
    ]);
});

test('with the Base Roll off, bare bonuses stay text', () => {
    assert.deepEqual(findRollChips('Longsword 1d8+3 slashing, Stealth +5', 'off'), [
        { start: 10, end: 15, notation: '1d8+3', label: 'Slashing', labelIsType: true },
    ]);
});

test('a bonus that is part of notation stays in it, not a chip of its own', () => {
    assert.deepEqual(findRollChips('Fire 2d6! +3', '1d20'), [
        { start: 5, end: 12, notation: '2d6! +3' },
    ]);
});

test('`dice:` inline code is a Roll Chip for the notation after it', () => {
    assert.deepEqual(readInlineCode('dice: 2d20kh1+5'), { kind: 'roll', notation: '2d20kh1+5' });
});

test('`dice-mod:` inline code is a chip that writes its result into the note', () => {
    assert.deepEqual(readInlineCode('dice-mod: 4d6kh3'), { kind: 'mod', notation: '4d6kh3' });
});

test('a rolled `dice-mod:` keeps its roll beside the total, for reroll and reset', () => {
    assert.deepEqual(readInlineCode('dice-mod: 4d6kh3 = 14'), { kind: 'rolled', notation: '4d6kh3', total: '14' });
    assert.deepEqual(readInlineCode('dice-mod: 1d4-3 = -1'), { kind: 'rolled', notation: '1d4-3', total: '-1' });
    assert.deepEqual(readInlineCode('dice-mod: 6d6>=5 = 3'), { kind: 'rolled', notation: '6d6>=5', total: '3' });
});

test('notation with its own = is not mistaken for a rolled chip', () => {
    assert.deepEqual(readInlineCode('dice-mod: 6d6>=5'), { kind: 'mod', notation: '6d6>=5' });
});

test("other code, the old `dp:`, and `dice:` that isn't a roll, stay code", () => {
    assert.equal(readInlineCode('dp: 1d20'), null);
    assert.equal(readInlineCode('const x = 1'), null);
    assert.equal(readInlineCode('dice: hello world'), null);
    assert.equal(readInlineCode('dice-mod: 4d6kh3 = '), null);
});

test('a chip is better than a miss: bonuses whatever follows them, and a bare die', () => {
    const notations = text => findRollChips(text, '1d20').map(chip => chip.notation);
    assert.deepEqual(notations('A +2 longsword'), ['1d20+2']);
    assert.deepEqual(notations('AC +1 from the shield'), ['1d20+1']);
    assert.deepEqual(notations('roll a d20'), ['d20']);
    assert.deepEqual(notations('Speed +10 ft.'), ['1d20+10']);
});

test('signs inside numbers and words stay text', () => {
    const notations = text => findRollChips(text, '1d20').map(chip => chip.notation);
    assert.deepEqual(notations('Version 2.0+1'), []);
    assert.deepEqual(notations('Call +1 (555) 010-2000'), []);
    assert.deepEqual(notations('It\'s 75% likely.'), []);
    assert.deepEqual(notations('B-12 and v2+1'), []);
});

test('a chip can say its own text in brackets; the notation is still what rolls', () => {
    assert.deepEqual(readInlineCode('dice: [Attack] 1d20+8'), { kind: 'roll', notation: '1d20+8', text: 'Attack' });
    assert.deepEqual(readInlineCode('dice:[Longsword hit]2d6+3'), { kind: 'roll', notation: '2d6+3', text: 'Longsword hit' });
    assert.deepEqual(readInlineCode('dice-mod: [Stats] 4d6kh3'), { kind: 'mod', notation: '4d6kh3', text: 'Stats' });
    assert.deepEqual(readInlineCode('dice-mod: [Stats] 4d6kh3 = 14'), { kind: 'rolled', notation: '4d6kh3', total: '14', text: 'Stats' });
});

test('empty brackets mean no text of its own; brackets with no roll stay code', () => {
    assert.deepEqual(readInlineCode('dice: [] 1d6'), { kind: 'roll', notation: '1d6' });
    assert.equal(readInlineCode('dice: [Attack]'), null);
    assert.equal(readInlineCode('dice: [Attack] hello'), null);
});

test('the text is only the button\'s: a label in the notation stays the roll\'s own', () => {
    assert.deepEqual(readInlineCode('dice: [Hit] 1d20+8 # Longsword'), { kind: 'roll', notation: '1d20+8 # Longsword', text: 'Hit' });
});

test('the Times stepper writes a repeat on every roll in the field', async () => {
    const { timesOf, withTimes } = await import('../src/notation.ts');
    assert.equal(withTimes('1d20+9', 1), '1d20+9');
    assert.equal(withTimes('1d20+9', 3), '3#1d20+9');
    assert.equal(withTimes('3#1d20+9', 1), '1d20+9');
    assert.equal(withTimes('1d20+9, 2d8+5 #Slashing', 2), '2#1d20+9, 2#2d8+5 #Slashing');
    assert.equal(withTimes('3#1d20, (1d6, 1d6)kh1', 2), '2#1d20, 2#(1d6, 1d6)kh1');
    assert.equal(withTimes('1d20', 25), '20#1d20');
    assert.equal(timesOf('4#1d20+9, 2d8'), 4);
    assert.equal(timesOf('1d20+9'), 1);
});
