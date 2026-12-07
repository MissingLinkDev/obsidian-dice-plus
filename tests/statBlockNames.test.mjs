// Stat block names for the Obsidian Plugin (statBlockNames): whom a stat block
// note's rolls are made as, and names read off a stat block. Which chips are
// in a block, and Atlas's and Fantasy Statblocks' markup, are checked by hand
// in Obsidian (probe vault A, Assassin.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanName, noteRollAs } from '../src/statBlockNames.ts';

test('a stat block note rolls in its name, else its file name', () => {
    assert.equal(noteRollAs({ statblock: true, name: 'Assassin' }, 'Assassin'), 'Assassin');
    assert.equal(noteRollAs({ statblock: true, name: '  Young   Red Dragon ' }, 'dragon'), 'Young Red Dragon');
    assert.equal(noteRollAs({ statblock: 'true' }, 'Goblin Boss'), 'Goblin Boss');
    assert.equal(noteRollAs({ statblock: true, name: '' }, 'Goblin'), 'Goblin');
    assert.equal(noteRollAs({ statblock: true, name: 42 }, 'Goblin'), 'Goblin');
});

test('any other note is the player\'s', () => {
    assert.equal(noteRollAs(undefined, 'Session 3'), undefined);
    assert.equal(noteRollAs({ name: 'Assassin' }, 'Assassin'), undefined);
    assert.equal(noteRollAs({ statblock: false, name: 'Assassin' }, 'Assassin'), undefined);
});

test('a name read off a block loses its trailing colon or period and is capped', () => {
    assert.equal(cleanName(' Shortsword. '), 'Shortsword');
    assert.equal(cleanName('Multiattack:'), 'Multiattack');
    assert.equal(cleanName('x'.repeat(80)).length, 40);
    assert.equal(cleanName(null), '');
});
