// The Roll Log's pure half (rollLog.ts): whose rolls go in, which note a roll
// lands in, which notes are logs, and what each roll's line says.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanLogPath, DEFAULT_LOG_PATH, isLogNote, logLine, logPath, shouldLog } from '../src/rollLog.ts';

const die = (value, extra = {}) => ({ diceId: 'd', rollId: 'r', diceType: 'd20', value, isAdvantage: false, isDisadvantage: false, kept: true, ...extra });
const roll = (notation, groups, total, extra = {}) => ({
    playerId: 'p', playerName: 'Alice', rollTarget: 'everyone', timestamp: 0,
    result: { rollId: 'r', diceNotation: notation, totalValue: total, rollSummary: '', groups },
    ...extra,
});

test('Off logs nothing, Mine only your own, Everyone every roll', () => {
    assert.deepEqual([shouldLog('off', true), shouldLog('mine', true), shouldLog('mine', false), shouldLog('everyone', false)], [false, true, false, true]);
});

test('a typed path becomes a vault path ending in .md', () => {
    assert.equal(cleanLogPath(' /Dice+//Rolls '), 'Dice+/Rolls.md');
    assert.equal(cleanLogPath('Log.md'), 'Log.md');
    assert.equal(cleanLogPath('  '), '');
});

test('date tokens are filled for the roll, plain {{date}} as YYYY-MM-DD', () => {
    const seen = [];
    const format = pattern => { seen.push(pattern); return pattern === 'YYYY-MM-DD' ? '2026-12-08' : '2026-12'; };
    assert.equal(logPath(DEFAULT_LOG_PATH, format), 'Dice+/Roll log 2026-12-08.md');
    assert.equal(logPath('Logs/{{date:YYYY-MM}}/{{date}}', format), 'Logs/2026-12/2026-12-08.md');
    assert.deepEqual(seen, ['YYYY-MM-DD', 'YYYY-MM', 'YYYY-MM-DD']);
});

test('any date\'s note from the template is a log note; other notes are not', () => {
    assert.equal(isLogNote(DEFAULT_LOG_PATH, 'Dice+/Roll log 2026-12-08.md'), true);
    assert.equal(isLogNote(DEFAULT_LOG_PATH, 'Dice+/Roll log 1999-01-01.md'), true);
    assert.equal(isLogNote(DEFAULT_LOG_PATH, 'Dice+/Session notes.md'), false);
    assert.equal(isLogNote('Rolls', 'Rolls.md'), true);
    assert.equal(isLogNote('Rolls (GM)', 'Rolls (GM).md'), true);
});

test('a line says when, who, the label, the notation as code, the dice and the total in bold', () => {
    const line = logLine(roll('1d20+8 # Attack', [{ diceType: 'd20', dice: [die(11)], total: 11 }, { diceType: 'constant', dice: [], total: 8 }], 19), '21:14');
    assert.equal(line, '- 21:14 · Alice · Attack · `1d20+8` · 11 + 8 = **19**');
});

test('a Roll As name comes first, and Markdown in names and dice is escaped', () => {
    const line = logLine(roll('2d20kh1', [{ diceType: 'd20', dice: [die(4, { kept: false }), die(17)], total: 17 }], 17, { rollAs: 'Assassin', playerName: 'Bob_*' }), '21:15');
    assert.equal(line, '- 21:15 · Assassin (Bob\\_\\*) · `2d20kh1` · \\[4, 17\\] 17 = **17**');
});

test('a single die shows only its total', () => {
    assert.equal(logLine(roll('1d20', [{ diceType: 'd20', dice: [die(20)], total: 20 }], 20), '9:00'), '- 9:00 · Alice · `1d20` · **20**');
});
