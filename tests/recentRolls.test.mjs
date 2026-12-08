// The panel's recent rolls (recentRolls.ts): newest first, each roll once,
// capped, seeded once from the tray's history, and repaired when read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addRecent, parseRecent, RECENT_MAX, RecentRolls, seedRecent } from '../src/recentRolls.ts';

const entry = (id, timestamp) => ({ id, playerId: 'p', playerName: 'Alice', rollTarget: 'everyone', timestamp, result: { rollId: id, diceNotation: '1d20', totalValue: 1, rollSummary: '', groups: [] } });
const result = (id, timestamp) => ({ ...entry(id, timestamp), rollId: id, source: 'dice-plus', showResults: true });

test('a new roll goes in front, once, and the list stops at the most it keeps', () => {
    let list = [];
    for (let i = 0; i < RECENT_MAX + 5; i++) list = addRecent(list, entry(`r${i}`, i));
    assert.equal(list.length, RECENT_MAX);
    assert.equal(list[0].id, `r${RECENT_MAX + 4}`);
    assert.deepEqual(addRecent([entry('a', 1), entry('b', 0)], entry('b', 0)).map(item => item.id), ['b', 'a']);
});

test("the tray's history merges in newest first, without doubles", () => {
    assert.deepEqual(seedRecent([entry('c', 3)], [entry('c', 3), entry('a', 1), entry('b', 2)]).map(item => item.id), ['c', 'b', 'a']);
});

test('what was saved is read back, junk dropped; nothing saved reads as null', () => {
    assert.equal(parseRecent(undefined), null);
    assert.deepEqual(parseRecent([entry('a', 1), { id: 3 }, null]).map(item => item.id), ['a']);
});

test('the list seeds from the tray only when it was never saved, and saves every change', () => {
    const saves = [];
    const fresh = new RecentRolls(null, list => saves.push(list.length));
    fresh.seed([]);
    fresh.add(result('x', 5));
    fresh.seed([entry('a', 1)]);
    fresh.seed([entry('b', 2)]);
    assert.deepEqual(fresh.all().map(item => item.id), ['x', 'a']);
    assert.deepEqual(saves, [1, 2]);

    const saved = new RecentRolls([entry('z', 9)], () => {});
    saved.seed([entry('a', 1)]);
    assert.deepEqual(saved.all().map(item => item.id), ['z']);
});

test('clearing empties the list and tells the panel', () => {
    const rolls = new RecentRolls([entry('a', 1)], () => {});
    let shown = null;
    rolls.onChange(list => { shown = list.length; });
    rolls.clear();
    assert.equal(shown, 0);
    assert.deepEqual(rolls.all(), []);
});
