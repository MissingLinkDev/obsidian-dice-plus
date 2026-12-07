// The Obsidian Plugin's controls, laid out as the Dice+ grid: a die tile per
// die type the bag holds (click adds one, right-click takes one away), the
// Adv/Dis strip for the last die added (or, for notation a Roll Chip filled
// in, its advantage die or first die: focusDie), the Modifier stepper, the notation
// field (with an "As Assassin" pill while a stat block's roll is in it), and
// the Bag, Clear and Roll buttons, with the roll target while in a Room. No hotbar: Roll Chips in notes do that job. The field is the truth;
// the buttons edit it through gridNotation. Plain DOM in Obsidian's own
// styles. Mounted by panelView.ts. CONTEXT.md: Obsidian Plugin, Notation.
import { Notice, setIcon, setTooltip } from 'obsidian';
import { notation, type DiceAvailability, type RollTarget, type RoomState } from '@dice-plus/sdk';
import { GRID_DICE, bumpDie, focusDie, readGrid, setModifier, shiftAdvantage, type GridDie } from './gridNotation';
import { setDiceIcon } from './diceIcons';
import type { ObsidianTray } from './tray';

/** The standard set, shown until the tray says what the bag holds */
const STANDARD: readonly GridDie[] = ['d20', 'd12', 'd10', 'd100', 'd8', 'd6', 'd4'];

/** The furthest the stepper goes either way, as in the Dice+ grid */
const MODIFIER_LIMIT = 99;

const formatModifier = (value: number) => (value > 0 ? `+${value}` : String(value));

const TARGETS: ReadonlyArray<{ value: RollTarget; label: string }> = [
    { value: 'everyone', label: 'Everyone' },
    { value: 'self', label: 'Self' },
    { value: 'dm', label: 'GM & Self' },
    { value: 'gm_only', label: 'GM Only' },
];

export interface ControlsHost {
    tray: ObsidianTray;
    openBag(): void;
    /** The notation just sent to the tray and the name it was made in, for "Roll last notation again" */
    rolled(notation: string, rollAs?: string): void;
}

export interface Controls {
    /** Put notation in the field (a Roll Chip's right-click), rolled in `rollAs`'s name until cleared */
    setNotation(text: string, rollAs?: string): void;
    destroy(): void;
}

/** Which die buttons show: those the bag has active dice for; the d100 also with an active d10. The standard set before the tray says. */
function shownDice(availability: DiceAvailability | null): readonly GridDie[] {
    if (!availability) return STANDARD;
    const active = (die: keyof DiceAvailability) => (availability[die]?.active ?? 0) > 0;
    return GRID_DICE.filter(die => (die === 'd100' ? active('d10') || active('d100') : active(die)));
}

/** Builds the controls in `el` and keeps them in step with the tray. */
export function mountControls(el: HTMLElement, host: ControlsHost): Controls {
    const { tray } = host;
    const root = el.createDiv({ cls: 'dice-plus-controls' });
    let text = '';
    let focused: GridDie | null = null;
    // A stat block's creature the next roll is made as, until cleared or rolled
    let rollAs: string | undefined;
    let target: RollTarget = 'everyone';

    const tiles = root.createDiv({ cls: 'dice-plus-tiles' });
    const strip = root.createDiv({ cls: 'dice-plus-strip' });
    const stepper = root.createDiv({ cls: 'dice-plus-stepper' });
    stepper.createSpan({ cls: 'dice-plus-stepper-label', text: 'Modifier' });
    const minus = stepper.createEl('button', { cls: 'dice-plus-stepper-button', attr: { 'aria-label': 'Decrease modifier' } });
    setIcon(minus, 'minus');
    const modifierInput = stepper.createEl('input', { type: 'text', cls: 'dice-plus-stepper-value', attr: { 'aria-label': 'Modifier', inputmode: 'numeric' } });
    const plus = stepper.createEl('button', { cls: 'dice-plus-stepper-button', attr: { 'aria-label': 'Increase modifier' } });
    setIcon(plus, 'plus');
    // What is being typed in the modifier box, or null while it shows the modifier
    let draft: string | null = null;
    let cancelled = false;

    const asPill = root.createDiv({ cls: 'dice-plus-roll-as' });
    const asName = asPill.createSpan({ cls: 'dice-plus-roll-as-name' });
    const asClear = asPill.createEl('button', { cls: 'dice-plus-roll-as-clear clickable-icon', attr: { 'aria-label': 'Roll as yourself' } });
    setIcon(asClear, 'x');
    /** Show who the next roll is made as, or hide the pill */
    const setRollAs = (name: string | undefined) => {
        rollAs = name;
        asName.setText(name ? `As ${name}` : '');
        asPill.toggleClass('is-hidden', !name);
    };
    setRollAs(undefined);

    const field = root.createEl('input', { type: 'text', cls: 'dice-plus-field', attr: { placeholder: 'Dice notation, e.g. 2d20kh1+5', spellcheck: 'false' } });

    const actions = root.createDiv({ cls: 'dice-plus-actions' });
    const bag = actions.createEl('button', { cls: 'dice-plus-icon-button', attr: { 'aria-label': 'Dice Bag' } });
    setDiceIcon(bag, 'bag');
    const clear = actions.createEl('button', { cls: 'dice-plus-icon-button', attr: { 'aria-label': 'Clear' } });
    setIcon(clear, 'x');
    const targetSelect = actions.createEl('select', { cls: 'dropdown dice-plus-target', attr: { 'aria-label': 'Who sees the roll' } });
    for (const item of TARGETS) targetSelect.createEl('option', { value: item.value, text: item.label });
    const roll = actions.createEl('button', { cls: 'mod-cta dice-plus-roll', text: 'Roll' });

    /** Draw everything from the text: tile counts, advantage, modifier, Roll's state */
    const render = () => {
        const reading = readGrid(text);
        if (field.value !== text) field.value = text;

        tiles.empty();
        for (const die of shownDice(tray.availability())) {
            const count = reading.counts[die] ?? 0;
            const tile = tiles.createEl('button', { cls: 'dice-plus-tile', attr: { 'aria-label': `${die}${count ? `, ${count}` : ''}` } });
            if (count > 0) tile.addClass('is-selected');
            if (count < 0) tile.addClass('is-negative');
            if (focused === die && count !== 0) tile.addClass('is-focused');
            setDiceIcon(tile.createSpan({ cls: 'dice-plus-tile-icon' }), die);
            tile.createSpan({ cls: 'dice-plus-tile-label', text: die });
            if (count !== 0) tile.createSpan({ cls: 'dice-plus-tile-count', text: String(Math.abs(count)) });
            const advantage = reading.advantage[die] ?? 0;
            if (advantage !== 0) {
                const badge = `${advantage > 0 ? 'A' : 'D'}${Math.abs(advantage) > 1 ? Math.abs(advantage) : ''}`;
                tile.createSpan({ cls: `dice-plus-tile-adv ${advantage > 0 ? 'is-adv' : 'is-dis'}`, text: badge });
            }
            tile.addEventListener('click', () => { focused = die; edit(bumpDie(text, die, 1)); });
            tile.addEventListener('contextmenu', event => { event.preventDefault(); focused = die; edit(bumpDie(text, die, -1)); });
        }

        renderStrip(reading);
        if (draft === null) modifierInput.value = formatModifier(reading.modifier);
        const valid = reading.hasDice && notation.isValid(text);
        roll.disabled = !valid;
        field.toggleClass('is-invalid', text.trim() !== '' && !notation.isValid(text));
    };

    /** Adv/Dis for the last die added: a click adds one of that kind, a right-click on the active side steps it back */
    const renderStrip = (reading: ReturnType<typeof readGrid>) => {
        strip.empty();
        const die = focused && (reading.counts[focused] ?? 0) > 0 ? focused : null;
        strip.toggleClass('is-empty', !die);
        if (!die) {
            strip.setText('Add a die for adv/dis');
            return;
        }
        const advantage = reading.advantage[die] ?? 0;
        strip.createSpan({ cls: 'dice-plus-strip-name', text: `${reading.counts[die]}${die}` });
        for (const direction of [1, -1] as const) {
            const active = Math.sign(advantage) === direction;
            const name = direction === 1 ? 'Adv' : 'Dis';
            const button = strip.createEl('button', {
                cls: `dice-plus-strip-button${active ? (direction === 1 ? ' is-adv' : ' is-dis') : ''}`,
                text: active ? `${name} ${Math.abs(advantage)}` : name,
            });
            setTooltip(button, `Left: add ${direction === 1 ? 'an advantage' : 'a disadvantage'} die · Right: remove one`);
            button.addEventListener('click', () => edit(shiftAdvantage(text, die, direction)));
            button.addEventListener('contextmenu', event => {
                event.preventDefault();
                if (active) edit(shiftAdvantage(text, die, direction === 1 ? -1 : 1));
            });
        }
    };

    /** Set the modifier, held to ±99 */
    const setModifierTo = (value: number) => edit(setModifier(text, Math.max(-MODIFIER_LIMIT, Math.min(MODIFIER_LIMIT, value))));

    const edit = (next: string) => {
        text = next;
        render();
    };

    const send = () => {
        const sent = text.trim();
        if (!sent || roll.disabled) return;
        host.rolled(sent, rollAs);
        tray.roll(sent, { target: tray.room().solo ? undefined : target, rollAs }).catch(error => new Notice(error instanceof Error ? error.message : 'Could not roll.'));
        focused = null;
        setRollAs(undefined);
        edit('');
    };

    const showTarget = (room: RoomState) => targetSelect.toggleClass('is-hidden', room.solo);

    minus.addEventListener('click', () => setModifierTo(readGrid(text).modifier - 1));
    plus.addEventListener('click', () => setModifierTo(readGrid(text).modifier + 1));
    // Typed modifiers apply on Enter or leaving the box; Escape leaves it unchanged
    modifierInput.addEventListener('focus', () => {
        draft = modifierInput.value;
        modifierInput.select();
    });
    modifierInput.addEventListener('input', () => { draft = modifierInput.value; });
    modifierInput.addEventListener('keydown', event => {
        if (event.key === 'Enter') modifierInput.blur();
        if (event.key === 'Escape') {
            cancelled = true;
            modifierInput.blur();
        }
    });
    modifierInput.addEventListener('blur', () => {
        const typed = draft;
        draft = null;
        const current = readGrid(text).modifier;
        if (cancelled || typed === null) {
            cancelled = false;
            modifierInput.value = formatModifier(current);
            return;
        }
        const value = parseInt(typed.replace('+', ''), 10);
        if (!Number.isNaN(value) && value !== current) setModifierTo(value);
        else if (typed.trim() === '') setModifierTo(0);
        else modifierInput.value = formatModifier(current);
    });
    field.addEventListener('input', () => edit(field.value));
    field.addEventListener('keydown', event => {
        if (event.key === 'Enter') {
            event.preventDefault();
            send();
        }
    });
    bag.addEventListener('click', () => host.openBag());
    clear.addEventListener('click', () => { focused = null; setRollAs(undefined); edit(''); });
    asClear.addEventListener('click', () => setRollAs(undefined));
    targetSelect.addEventListener('change', () => { target = targetSelect.value as RollTarget; });
    roll.addEventListener('click', send);
    setTooltip(clear, 'Clear');
    setTooltip(bag, 'Dice Bag');

    const stops = [tray.onAvailabilityChange(() => render()), tray.onRoomChange(showTarget)];
    showTarget(tray.room());
    render();

    return {
        setNotation(next, name) {
            focused = focusDie(next);
            setRollAs(name);
            edit(next);
            field.focus();
        },
        destroy() {
            stops.forEach(stop => stop());
            root.remove();
        },
    };
}
