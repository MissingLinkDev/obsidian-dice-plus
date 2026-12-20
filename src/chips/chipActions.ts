// What a Roll Chip does, for both renderers (readingView, livePreview):
// roll its notation, open the controls with it (right-click), add it to the
// roll in the controls (Shift or Ctrl/Cmd+click, clickMode.ts), or roll a
// `dice-mod:` chip and write it into the note, rolled, reset or as plain
// text. A chip's origin says whether a stat block's creature rolls it
// (statBlocks.ts). Implemented in main.ts. CONTEXT.md: Roll Chip, Roll As.
import type { CombineMode } from '@dice-plus/sdk';
import type { ModChipTarget } from '../diceMod';
import type { ChipOrigin } from './statBlocks';

export interface ChipActions {
    /** Roll on this player's tray, in a stat block's name when the origin is in one */
    roll(notation: string, origin?: ChipOrigin): void;
    /** Show the controls with this notation in their field, and the stat block's name it rolls in */
    edit(notation: string, origin?: ChipOrigin): void;
    /** Show the controls and add this roll to their field: onto the last roll (`add`) or as another (`roll`) */
    build(notation: string, mode: CombineMode, origin?: ChipOrigin): void;
    /** Roll, then replace the `dice-mod:` span in the note with its rolled code, keeping the chip's own text (Reading view: found by replaceModChip) */
    rollIntoNote(notation: string, target: ModChipTarget | null, sourcePath?: string, text?: string): void;
    /** Replace the `dice-mod:` span in the note with this text (Reading view: Reset, Keep as text) */
    replaceInNote(target: ModChipTarget, replacement: string, sourcePath?: string): void;
    /**
     * Roll a `dice-mod:` chip the editor can still touch (Live Preview, table
     * cells included): `place` swaps the chip for the given marker right away
     * and says whether it could; the rolled code then replaces the marker, or
     * the chip comes back if the roll fails. The chip's own text stays in the rolled code
     */
    rollIntoEditor(notation: string, original: string, place: (marker: string) => boolean, sourcePath?: string, text?: string): void;
    /** The Base Roll for bare bonuses, or 'off' */
    baseRoll(): string;
    /** Whether plain text in notes is scanned for notation */
    scanText(): boolean;
    /** Whether this note wants no chips found in its text: marked `dice-plus: false`, or a roll log */
    autoChipsOff(sourcePath?: string): boolean;
}
