// Stat block names for the Obsidian Plugin (statBlockNames): whom a stat block
// note's rolls are made as, and names read off a stat block. Which chips are
// in a block, and Atlas's and Fantasy Statblocks' markup, are checked by hand
// in Obsidian (probe vault A, Assassin.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanName, modifierRoll, noteRollAs } from '../src/statBlockNames.ts';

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

test('a stat block\'s bare modifier rolls on the Base Roll, or a d20 with it off', () => {
    assert.equal(modifierRoll('+4', '1d20'), '1d20+4');
    assert.equal(modifierRoll('-1', '2d12'), '2d12-1');
    assert.equal(modifierRoll('−2', '1d20'), '1d20-2');
    assert.equal(modifierRoll('+0', '1d20'), '1d20');
    assert.equal(modifierRoll(' +10 ', 'off'), '1d20+10');
    for (const other of ['1d6+4', '+4 fire', '4', '', '+1234']) assert.equal(modifierRoll(other, '1d20'), null, other);
});

test('a stat block roll keeps one short label', async () => {
    const { chipLabel } = await import('../src/statBlockNames.ts');
    // Damage dice: the type, not the ability
    assert.equal(chipLabel('Venomfang Bite', 'Piercing', true), 'Piercing');
    // An attack bonus: the ability, not "Melee Attack Roll"
    assert.equal(chipLabel('Venomfang Bite', 'Melee Attack Roll'), 'Venomfang Bite');
    // A list row: the bonus's own name
    assert.equal(chipLabel('Skills', 'Stealth'), 'Stealth');
    assert.equal(chipLabel('Saving Throws', 'Dex Save'), 'Dex Save');
    // Outside a stat block, or nothing scanned
    assert.equal(chipLabel(undefined, 'Slashing', true), 'Slashing');
    assert.equal(chipLabel('Multiattack', undefined), 'Multiattack');
});
