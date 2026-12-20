// What a click on a Roll Chip does with modifier keys held: Shift adds the
// chip's roll to the last roll in the controls, Ctrl (Cmd on a Mac) adds it
// as another roll, Alt leaves the click to the plugin whose dice it is (Atlas
// VTT, Dice Roller), and a plain click rolls. Shift wins over Ctrl. Read by
// readingView, livePreview and statBlocks. CONTEXT.md: Roll Chip.
import { Platform } from 'obsidian';

export type ChipClickMode = 'plain' | 'add' | 'roll' | 'page';

/** The mode for a mouse or key event */
export function chipClickMode(event: MouseEvent | KeyboardEvent): ChipClickMode {
    if (event.altKey) return 'page';
    if (event.shiftKey) return 'add';
    if (Platform.isMacOS ? event.metaKey : event.ctrlKey) return 'roll';
    return 'plain';
}

/** The "another roll" key's name, for help text */
export const MULTI_KEY = Platform.isMacOS ? '⌘' : 'Ctrl';
/** The "leave it to the page" key's name, for help text */
export const PAGE_KEY = Platform.isMacOS ? '⌥' : 'Alt';
