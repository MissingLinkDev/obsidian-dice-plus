// dice-mod write-back (replaceModChip): a `dice-mod:` chip replaces exactly its
// own span in the note (with its rolled code, its reset or its plain total),
// and writes nothing when it can't be sure which span is its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { replaceModChip, rolledCode, unrolledCode } from '../src/diceMod.ts';

const STATS = 'Str `dice-mod: 4d6kh3`\nDex `dice-mod: 4d6kh3`\n';

test('replaces only the rolled chip when the same dice-mod appears twice', () => {
    assert.equal(
        replaceModChip(STATS, { code: 'dice-mod: 4d6kh3', line: 1, nth: 0 }, '15'),
        'Str `dice-mod: 4d6kh3`\nDex 15\n',
    );
});

test('finds the chip again when the note moved under it and it is the only one', () => {
    assert.equal(
        replaceModChip('Added above\nStr 12\nDex `dice-mod: 4d6kh3`\n', { code: 'dice-mod: 4d6kh3', line: 1, nth: 0 }, '15'),
        'Added above\nStr 12\nDex 15\n',
    );
});

test("writes nothing when it can't tell which span is its own, or the span is gone", () => {
    const target = { code: 'dice-mod: 4d6kh3', line: 0, nth: 0 };
    assert.equal(replaceModChip('Added above\n' + STATS, target, '15'), null);
    assert.equal(replaceModChip('Str 12\nDex 9\n', target, '15'), null);
});

test('with no line from the renderer, the only matching span is used', () => {
    assert.equal(
        replaceModChip('Hp `dice-mod: 3d8+6`\n', { code: 'dice-mod: 3d8+6', line: null, nth: 0 }, '19'),
        'Hp 19\n',
    );
});

test('a roll is written as the code with its total, so it can be rolled again', () => {
    assert.equal(rolledCode('4d6kh3', 14), '`dice-mod: 4d6kh3 = 14`');
    assert.equal(
        replaceModChip('Str `dice-mod: 4d6kh3 = 9`\n', { code: 'dice-mod: 4d6kh3 = 9', line: 0, nth: 0 }, rolledCode('4d6kh3', 15)),
        'Str `dice-mod: 4d6kh3 = 15`\n',
    );
});

test("a chip's own text stays through rolling and reset", () => {
    assert.equal(rolledCode('4d6kh3', 14, 'Stats'), '`dice-mod: [Stats] 4d6kh3 = 14`');
    assert.equal(unrolledCode('4d6kh3', 'Stats'), '`dice-mod: [Stats] 4d6kh3`');
    assert.equal(rolledCode('4d6kh3', 14), '`dice-mod: 4d6kh3 = 14`');
});
