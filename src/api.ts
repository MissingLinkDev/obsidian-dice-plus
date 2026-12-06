// The Obsidian Plugin's public API, for other plugins and for players'
// Templater, QuickAdd or Dataview scripts: app.plugins.plugins['dice-plus'].api
// roll(notation) resolves with the finished result.
// Workspace events: 'dice-plus:api-ready' (with the api) once it can roll,
// 'dice-plus:result' for every finished roll this player sees, and
// 'dice-plus:api-unload'. Built by main.ts. CONTEXT.md: Obsidian Plugin.
import type { DiceRollResult, RollTarget } from '@dice-plus/sdk';

export const API_VERSION = '1.0.0';

export interface DicePlusApi {
    readonly version: string;
    /** Roll on this player's tray; resolves with the result once the dice settle */
    roll(notation: string, options?: { target?: RollTarget; source?: string }): Promise<DiceRollResult>;
    /** The total of the roll, for scripts that want only a number */
    rollTotal(notation: string): Promise<number>;
    /** Open the controls with this notation in the field */
    openControls(notation?: string): void;
    openBag(): void;
}

/** A frozen api object around the plugin's own roll and UI calls. */
export function createApi(calls: {
    roll(notation: string, options?: { target?: RollTarget; source?: string }): Promise<DiceRollResult>;
    openControls(notation?: string): void;
    openBag(): void;
}): DicePlusApi {
    return Object.freeze({
        version: API_VERSION,
        roll: (notation: string, options?: { target?: RollTarget; source?: string }) => calls.roll(notation, options),
        rollTotal: async (notation: string) => (await calls.roll(notation)).result.totalValue,
        openControls: (notation?: string) => calls.openControls(notation),
        openBag: () => calls.openBag(),
    });
}
