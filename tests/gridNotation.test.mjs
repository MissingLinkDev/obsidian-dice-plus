// The Obsidian Plugin's controls (gridNotation): how the die buttons, the
// advantage buttons and the modifier read and edit the notation field. The
// field is the truth, so anything typed survives the buttons' edits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bumpDie, focusDie, readGrid, setModifier, shiftAdvantage } from '../src/gridNotation.ts';

test('die buttons build a roll, before the modifier', () => {
    let text = '';
    text = bumpDie(text, 'd20', 1);
    text = setModifier(text, 5);
    text = bumpDie(text, 'd4', 1);
    text = bumpDie(text, 'd20', 1);
    assert.equal(text, '2d20 + 1d4 + 5');
    assert.deepEqual(readGrid(text), { counts: { d20: 2, d4: 1 }, advantage: {}, modifier: 5, hasDice: true });
});

test('taking dice away lowers the count, then removes the term', () => {
    assert.equal(bumpDie('2d6 + 3', 'd6', -1), '1d6 + 3');
    assert.equal(bumpDie('1d6 + 3', 'd6', -1), '3');
    assert.equal(bumpDie('3', 'd8', -1), '3');
});

test('advantage adds a die kept high; disadvantage takes it back, then keeps low', () => {
    let text = shiftAdvantage('1d20 + 5', 'd20', 1);
    assert.equal(text, '2d20kh1 + 5');
    assert.deepEqual(readGrid(text).advantage, { d20: 1 });
    text = shiftAdvantage(text, 'd20', -1);
    assert.equal(text, '1d20 + 5');
    text = shiftAdvantage(text, 'd20', -1);
    assert.equal(text, '2d20kl1 + 5');
    assert.deepEqual(readGrid(text).advantage, { d20: -1 });
});

test('a die dropping to one loses its advantage', () => {
    assert.equal(bumpDie('2d20kh1', 'd20', -1), '1d20');
});

test('what the buttons do not know stays as typed, label included', () => {
    assert.equal(bumpDie('4d6! + (1d8+2)*2 # Fire', 'd6', 1), '4d6! + (1d8+2)*2 + 1d6 # Fire');
    assert.equal(setModifier('4d6kh3 + 2 - 1', 0), '4d6kh3');
    assert.equal(setModifier('1d20', -2), '1d20 - 2');
    assert.equal(readGrid('4d6!').hasDice, true);
    assert.equal(readGrid('5').hasDice, false);
});

test('a repeat count is not a label', () => {
    assert.equal(bumpDie('3#1d20', 'd4', 1), '3#1d20 + 1d4');
});

test('a filled-in roll focuses its advantage die, else its first die', () => {
    assert.equal(focusDie('2d20kh1+5'), 'd20');
    assert.equal(focusDie('1d8 + 2d20kl1 + 3'), 'd20');
    assert.equal(focusDie('1d8+1d6+2'), 'd8');
    assert.equal(focusDie('4d6! + 1d4 # Fire'), 'd4');
    assert.equal(focusDie('-1d4 + 1d6'), 'd6');
    assert.equal(focusDie('5'), null);
    assert.equal(focusDie(''), null);
});

test('the buttons keep a repeat the Times stepper wrote', () => {
    assert.equal(bumpDie('2#1d20 + 9', 'd20', 1), '2#2d20 + 9');
    assert.equal(bumpDie('2#1d20 + 9', 'd4', 1), '2#1d20 + 1d4 + 9');
    assert.equal(setModifier('3#1d20 + 9 # Hit', 5), '3#1d20 + 5 # Hit');
    assert.equal(shiftAdvantage('2#1d20 + 9', 'd20', 1), '2#2d20kh1 + 9');
    assert.equal(readGrid('2#1d20 + 9').counts.d20, 1);
    assert.equal(readGrid('2#1d20 + 9').modifier, 9);
});
