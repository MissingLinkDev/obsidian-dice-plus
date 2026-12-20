// The Obsidian Plugin's controls, laid out as the Dice+ grid: a die tile per
// die type the bag holds (click adds one, right-click takes one away), the
// Adv/Dis strip for the last die added (or, for notation a Roll Chip filled
// in, its advantage die or first die: focusDie), the Modifier stepper and the
// Times stepper beside it (each roll that many times, written in the field as
// a repeat: "2#1d20+9"), the
// notation field (with an "As Assassin" pill while a stat block's roll is in
// it), and the Bag, Clear, help and Roll buttons, with the roll target while
// in a Room. No hotbar: Roll Chips in notes do that job. The field is the
// truth; the buttons edit it through gridNotation, and Shift or Ctrl/Cmd+click
// on chips adds to it (addNotation). The help opens by itself once. Plain DOM
// in Obsidian's own styles. Mounted by panelView.ts. CONTEXT.md: Obsidian
// Plugin, Notation, Roll Chip.
import { Notice, setIcon, setTooltip } from 'obsidian';
import { notation, type CombineMode, type DiceAvailability, type RollTarget, type RoomState } from '@dice-plus/sdk';
import { GRID_DICE, bumpDie, focusDie, readGrid, setModifier, shiftAdvantage, type GridDie } from './gridNotation';
import { MAX_TIMES, timesOf, withTimes } from './notation';
import { MULTI_KEY, PAGE_KEY } from './chips/clickMode';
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
    /** Whether the help has opened by itself already, and marking that it has */
    helpSeen(): boolean;
    markHelpSeen(): void;
}

export interface Controls {
    /** Put notation in the field (a Roll Chip's right-click), rolled in `rollAs`'s name until cleared */
    setNotation(text: string, rollAs?: string): void;
    /** Add a chip's roll to the field (Shift or Ctrl/Cmd+click); the first name given stays */
    addNotation(text: string, mode: CombineMode, rollAs?: string): void;
    destroy(): void;
}

/** What the help says: the keys on a chip, then the controls' own */
const HELP_ROWS: ReadonlyArray<[string, string]> = [
    ['Click a chip', 'Roll'],
    ['Right-click', 'Put it here to change first'],
    ['Shift+click', 'Add to the last roll'],
    [`${MULTI_KEY}+click`, 'Add as another roll (again: ×2, ×3…)'],
    [`${PAGE_KEY}+click`, "Atlas or Dice Roller's own roll"],
    ['Die tile', 'Click adds one, right-click removes one'],
    ['Times', 'Roll each roll that many times (2#1d20+9)'],
];
const GUIDE_URL = 'https://github.com/MissingLinkDev/obsidian-dice-plus#clicking-chips';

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
    const modifierGroup = stepper.createDiv({ cls: 'dice-plus-stepper-group' });
    modifierGroup.createSpan({ cls: 'dice-plus-stepper-label', text: 'Mod' });
    const minus = modifierGroup.createEl('button', { cls: 'dice-plus-stepper-button', attr: { 'aria-label': 'Decrease modifier' } });
    setIcon(minus, 'minus');
    const modifierInput = modifierGroup.createEl('input', { type: 'text', cls: 'dice-plus-stepper-value', attr: { 'aria-label': 'Modifier', inputmode: 'numeric' } });
    const plus = modifierGroup.createEl('button', { cls: 'dice-plus-stepper-button', attr: { 'aria-label': 'Increase modifier' } });
    setIcon(plus, 'plus');
    // How many times each roll goes, written in the field as its repeat ("2#1d20+9")
    const timesGroup = stepper.createDiv({ cls: 'dice-plus-stepper-group' });
    timesGroup.createSpan({ cls: 'dice-plus-stepper-label', text: 'Times' });
    const fewer = timesGroup.createEl('button', { cls: 'dice-plus-stepper-button', attr: { 'aria-label': 'Roll fewer times' } });
    setIcon(fewer, 'minus');
    const timesValue = timesGroup.createSpan({ cls: 'dice-plus-times', attr: { 'aria-label': 'Times to roll' } });
    const more = timesGroup.createEl('button', { cls: 'dice-plus-stepper-button', attr: { 'aria-label': 'Roll more times' } });
    setIcon(more, 'plus');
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
    const helpButton = actions.createEl('button', { cls: 'dice-plus-icon-button', attr: { 'aria-label': 'How to click rolls', 'aria-expanded': 'false' } });
    setIcon(helpButton, 'info');
    setTooltip(helpButton, 'How to click rolls');
    const roll = actions.createEl('button', { cls: 'mod-cta dice-plus-roll', text: 'Roll' });

    const help = root.createDiv({ cls: 'dice-plus-help', attr: { role: 'dialog', 'aria-label': 'How to click rolls' } });
    help.createDiv({ cls: 'dice-plus-heading', text: 'Clicking rolls' });
    const helpList = help.createEl('dl');
    for (const [keys, what] of HELP_ROWS) {
        helpList.createEl('dt', { text: keys });
        helpList.createEl('dd', { text: what });
    }
    help.createEl('a', { text: 'More in the guide', href: GUIDE_URL });
    const setHelp = (open: boolean) => {
        help.toggleClass('is-hidden', !open);
        helpButton.setAttribute('aria-expanded', String(open));
    };
    setHelp(false);
    const onOutside = (event: MouseEvent) => {
        const target = event.target as Node | null;
        if (target && !help.contains(target) && !helpButton.contains(target)) setHelp(false);
    };
    const onEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setHelp(false); };
    root.doc.addEventListener('mousedown', onOutside, true);
    root.doc.addEventListener('keydown', onEscape);
    helpButton.addEventListener('click', () => setHelp(help.hasClass('is-hidden')));
    if (!host.helpSeen()) {
        setHelp(true);
        host.markHelpSeen();
    }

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
        const times = timesOf(text);
        timesValue.setText(`×${times}`);
        timesValue.toggleClass('is-active', times > 1);
        fewer.disabled = times <= 1;
        more.disabled = times >= MAX_TIMES || text.trim() === '';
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
        const written = text.trim();
        if (!written || roll.disabled) return;
        host.rolled(written, rollAs);
        tray.roll(written, { target: tray.room().solo ? undefined : target, rollAs }).catch(error => new Notice(error instanceof Error ? error.message : 'Could not roll.'));
        focused = null;
        setRollAs(undefined);
        edit('');
    };

    /** Each roll's repeat in the field, held to 1–MAX_TIMES by withTimes */
    const setTimes = (value: number) => {
        if (text.trim()) edit(withTimes(text, value));
    };

    const showTarget = (room: RoomState) => targetSelect.toggleClass('is-hidden', room.solo);

    fewer.addEventListener('click', () => setTimes(timesOf(text) - 1));
    more.addEventListener('click', () => setTimes(timesOf(text) + 1));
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
        addNotation(added, mode, name) {
            const next = notation.combine(text, added, mode);
            focused = focusDie(next);
            if (!rollAs && name) setRollAs(name);
            edit(next);
            field.focus();
            field.setSelectionRange(field.value.length, field.value.length);
        },
        destroy() {
            stops.forEach(stop => stop());
            root.doc.removeEventListener('mousedown', onOutside, true);
            root.doc.removeEventListener('keydown', onEscape);
            root.remove();
        },
    };
}
