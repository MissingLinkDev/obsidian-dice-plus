// What a rolled `dice-mod:` chip offers when clicked: roll it again, reset it
// to the chip it was before rolling, or keep the total as plain text. Both
// renderers (readingView, livePreview) show it; each says how to write.
// CONTEXT.md: Roll Chip.
import { Menu } from 'obsidian';
import { unrolledCode } from '../diceMod';

export interface ModMenuChoices {
    /** Roll the notation again and put the new total in the code */
    reroll(): void;
    /** Replace the chip's code in the note with this text */
    write(replacement: string): void;
}

/** The menu under the pointer, for a chip holding `notation` rolled to `total`; Reset keeps the chip's own text. */
export function showModMenu(event: MouseEvent, notation: string, total: string, choices: ModMenuChoices, text?: string): void {
    const menu = new Menu();
    menu.addItem(item => item.setTitle(`Reroll ${notation}`).setIcon('rotate-ccw').onClick(() => choices.reroll()));
    menu.addItem(item => item.setTitle('Reset').setIcon('undo-2').onClick(() => choices.write(unrolledCode(notation, text))));
    menu.addItem(item => item.setTitle(`Keep ${total} as text`).setIcon('type').onClick(() => choices.write(total)));
    menu.showAtMouseEvent(event);
}
