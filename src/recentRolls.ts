// The side panel's recent rolls, kept by the Obsidian Plugin itself rather
// than read from the tray's history (which stops at 20): every finished roll
// the player sees, newest first, up to RECENT_MAX, saved in the plugin's
// folder so it survives a restart. How many the panel shows is a setting. It is
// separate from the Dice Bag's roll history: clearing one leaves the other. The
// first time, it starts from the tray's history. main.ts owns it and saves it;
// panelView.ts shows it. CONTEXT.md: Obsidian Plugin.
import type { DiceRollResult, HistoryEntry } from '@dice-plus/sdk';

/** Most rolls kept, and the highest the setting goes */
export const RECENT_MAX = 100;
export const DEFAULT_RECENT = 10;

/** A finished roll as a recent roll. */
export function entryOf(result: DiceRollResult): HistoryEntry {
    return {
        id: result.rollId,
        playerId: result.playerId,
        playerName: result.playerName,
        ...(result.rollAs ? { rollAs: result.rollAs } : {}),
        rollTarget: result.rollTarget,
        timestamp: result.timestamp,
        result: result.result,
    };
}

/** Which roll an entry is: the roll's own id, which the tray's history and results share */
const rollKey = (entry: HistoryEntry) => entry.result.rollId ?? entry.id;

/** The list with this roll in front, once, cut to RECENT_MAX. */
export function addRecent(list: HistoryEntry[], entry: HistoryEntry): HistoryEntry[] {
    const key = rollKey(entry);
    return [entry, ...list.filter(item => rollKey(item) !== key)].slice(0, RECENT_MAX);
}

/** The tray's history merged into the list, newest first, each roll once. */
export function seedRecent(list: HistoryEntry[], history: HistoryEntry[]): HistoryEntry[] {
    const known = new Set(list.map(rollKey));
    const merged = [...list, ...history.filter(item => !known.has(rollKey(item)))];
    return merged.sort((a, b) => b.timestamp - a.timestamp).slice(0, RECENT_MAX);
}

const isEntry = (value: unknown): value is HistoryEntry => {
    const entry = value as Partial<HistoryEntry> | null;
    return !!entry && typeof entry.id === 'string' && typeof entry.playerId === 'string' && typeof entry.playerName === 'string'
        && typeof entry.timestamp === 'number' && !!entry.result && typeof entry.result.diceNotation === 'string';
};

/** The saved list, repaired: anything that isn't a roll is dropped. Null when nothing was saved yet. */
export function parseRecent(stored: unknown): HistoryEntry[] | null {
    if (!Array.isArray(stored)) return null;
    return stored.filter(isEntry).slice(0, RECENT_MAX);
}

/** The list and who is listening, saved through `save` on every change. */
export class RecentRolls {
    private list: HistoryEntry[];
    private readonly listeners = new Set<(list: HistoryEntry[]) => void>();
    /** Whether the tray's history was taken in, or never needed */
    private seeded: boolean;

    /** `saved` null: never saved, so the tray's history seeds it */
    constructor(saved: HistoryEntry[] | null, private readonly save: (list: HistoryEntry[]) => void) {
        this.list = saved ?? [];
        this.seeded = saved !== null;
    }

    all(): HistoryEntry[] {
        return this.list;
    }

    add(result: DiceRollResult): void {
        this.set(addRecent(this.list, entryOf(result)));
    }

    /** The tray's history, once, the first time the plugin runs with this list */
    seed(history: HistoryEntry[]): void {
        if (this.seeded) return;
        // An empty history may only mean the tray hasn't answered yet
        if (history.length === 0) return;
        this.seeded = true;
        this.set(seedRecent(this.list, history));
    }

    clear(): void {
        this.seeded = true;
        this.set([]);
    }

    /** Tell listeners again, after how many to show changed */
    refresh(): void {
        [...this.listeners].forEach(listener => listener(this.list));
    }

    onChange(listener: (list: HistoryEntry[]) => void): () => void {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    }

    private set(list: HistoryEntry[]): void {
        this.list = list;
        this.save(list);
        this.refresh();
    }
}
