// Where a note turns automatic Roll Chips off (chipEscapes.ts): its
// `dice-plus` property, `%% dice-plus: off %%` … `on` lines, and rolls written
// after a backslash. That the renderers honor them is checked by hand in Obsidian.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escapedTexts, lineIsOff, noteIsOff, offRanges, withoutEscaped } from '../src/chipEscapes.ts';
import { findRollChips } from '../src/rollChips.ts';

test('a note is off with dice-plus: false (or "off"), and only then', () => {
    assert.equal(noteIsOff({ 'dice-plus': false }), true);
    assert.equal(noteIsOff({ 'dice-plus': 'off' }), true);
    assert.equal(noteIsOff({ 'dice-plus': 'False' }), true);
    assert.equal(noteIsOff({ 'dice-plus': true }), false);
    assert.equal(noteIsOff({}), false);
    assert.equal(noteIsOff(undefined), false);
});

test('lines between off and on markers are off, markers included', () => {
    const note = ['Stealth +5', '%% dice-plus: off %%', 'Phone 555 +1', '%% dice-plus: on %%', 'Hit 1d8+3'].join('\n');
    const ranges = offRanges(note);
    assert.deepEqual(ranges, [{ from: 1, to: 3 }]);
    assert.deepEqual([0, 1, 2, 3, 4].map(line => lineIsOff(ranges, line)), [false, true, true, true, false]);
});

test('an off with no on runs to the end; markers tolerate spacing and case', () => {
    assert.deepEqual(offRanges('a\n  %%Dice-Plus:OFF%%  \nb\nc'), [{ from: 1, to: 3 }]);
});

test('markers inside a code block are only text', () => {
    const note = ['```', '%% dice-plus: off %%', '```', 'Stealth +5'].join('\n');
    assert.deepEqual(offRanges(note), []);
});

test('a marker sharing its line with other text is not a marker', () => {
    assert.deepEqual(offRanges('Note %% dice-plus: off %% here\nStealth +5'), []);
});

test('a roll right after a backslash is not a chip; others on the line still are', () => {
    const text = 'Stealth \\+5, hit \\2d6 or 1d8+3';
    assert.deepEqual(withoutEscaped(text, findRollChips(text, '1d20')).map(chip => chip.notation), ['1d8+3']);
});

test('escaped rolls are found in the source for Reading view, unless also written plain', () => {
    assert.deepEqual([...escapedTexts('Stealth \\+5\nAthletics +3', '1d20')], ['+5']);
    assert.deepEqual([...escapedTexts('Stealth \\+5\nPerception +5', '1d20')], []);
    assert.deepEqual([...escapedTexts('No escapes +5', '1d20')], []);
});
