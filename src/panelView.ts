// The Obsidian Plugin's control panel: a right-sidebar view holding the
// controls (controls.ts), a line saying which Room the player is in, and the
// recent rolls under them (as many as the setting says, from the plugin's own
// list, recentRolls.ts): the newest as the full card, older ones as compact
// cards that open into it, as Dice+'s roll history does. The full history and
// stats stay in the Dice Bag. A Roll Chip's right-click puts its notation in
// the controls (setNotation); a Shift or Ctrl/Cmd+click adds to what is there
// (addNotation).
// Registered by main.ts. CONTEXT.md: Obsidian Plugin, Roll Presentation.
import { ItemView, type WorkspaceLeaf } from 'obsidian';
import { notation as sdkNotation, type CombineMode, type HistoryEntry, type RoomState } from '@dice-plus/sdk';
import type { ObsidianTray } from './tray';
import { mountControls, type Controls } from './controls';
import { APP_ICON } from './diceIcons';
import { renderResultCard, renderResultRow, type ResultActions } from './resultView';
import type { RecentRolls } from './recentRolls';

export const PANEL_VIEW = 'dice-plus-panel';

/** What the panel needs from the plugin. */
export interface PanelHost {
    tray(): ObsidianTray | null;
    openBag(): void;
    rolled(notation: string, rollAs?: string): void;
    resultActions(): ResultActions;
    /** The plugin's recent rolls */
    recent(): RecentRolls;
    /** How many of them to show; 0 hides the list */
    recentLimit(): number;
    /** Whether the controls' help has opened by itself already, and marking that it has */
    helpSeen(): boolean;
    markHelpSeen(): void;
}

function roomLine(room: RoomState): string {
    if (room.solo) return 'Rolling on your own';
    const code = room.roomCode ? ` ${room.roomCode}` : '';
    const role = room.isHost ? ' (Host)' : '';
    if (room.status !== 'connected') return `Room${code}: ${room.status}`;
    return `Room${code}${role} · ${room.members.length} here`;
}

export class DicePlusPanelView extends ItemView {
    private controls: Controls | null = null;
    private stops: Array<() => void> = [];
    /** Notation asked for before the controls were there */
    private pending: { notation: string; rollAs?: string } | null = null;
    /** The older roll opened into its full card */
    private opened: string | null = null;

    constructor(leaf: WorkspaceLeaf, private readonly host: PanelHost) {
        super(leaf);
    }

    getViewType() { return PANEL_VIEW; }
    getDisplayText() { return 'Dice+'; }
    getIcon() { return APP_ICON; }

    async onOpen() {
        this.contentEl.addClass('dice-plus-panel');
        this.render();
    }

    async onClose() {
        this.teardown();
    }

    /** Put notation in the controls' field, rolled in a stat block creature's name when given. */
    setNotation(notation: string, rollAs?: string) {
        if (this.controls) this.controls.setNotation(notation, rollAs);
        else this.pending = { notation, rollAs };
    }

    /** Add a chip's roll to the controls' field: onto the last roll (`add`) or as another (`roll`); the first name given stays. */
    addNotation(notation: string, mode: CombineMode, rollAs?: string) {
        if (this.controls) this.controls.addNotation(notation, mode, rollAs);
        else this.pending = { notation: sdkNotation.combine(this.pending?.notation ?? '', notation, mode), rollAs: this.pending?.rollAs ?? rollAs };
    }

    private teardown() {
        this.stops.forEach(stop => stop());
        this.stops = [];
        this.controls?.destroy();
        this.controls = null;
    }

    /** Build the panel against the tray, or say it is still starting. */
    render() {
        this.teardown();
        this.contentEl.empty();
        const tray = this.host.tray();
        if (!tray) {
            this.contentEl.createEl('p', { text: 'Dice+ is starting…', cls: 'dice-plus-muted' });
            return;
        }
        this.controls = mountControls(this.contentEl, {
            tray,
            openBag: () => this.host.openBag(),
            rolled: (notation, rollAs) => this.host.rolled(notation, rollAs),
            helpSeen: () => this.host.helpSeen(),
            markHelpSeen: () => this.host.markHelpSeen(),
        });
        if (this.pending) {
            this.controls.setNotation(this.pending.notation, this.pending.rollAs);
            this.pending = null;
        }
        const room = this.contentEl.createDiv({ cls: 'dice-plus-room-line dice-plus-muted' });
        const showRoom = (state: RoomState) => room.setText(roomLine(state));
        const recent = this.contentEl.createDiv({ cls: 'dice-plus-recent' });
        const showRecent = (history: HistoryEntry[]) => this.renderRecent(recent, history);
        const rolls = this.host.recent();
        this.stops.push(tray.onRoomChange(showRoom), rolls.onChange(showRecent));
        showRoom(tray.room());
        showRecent(rolls.all());
    }

    private renderRecent(el: HTMLElement, history: HistoryEntry[]) {
        el.empty();
        const limit = this.host.recentLimit();
        el.toggle(limit > 0);
        if (limit === 0) return;
        if (history.length === 0) {
            el.createSpan({ cls: 'dice-plus-muted', text: 'Your rolls show here.' });
            return;
        }
        el.createDiv({ cls: 'dice-plus-heading', text: 'Recent rolls' });
        const actions = this.host.resultActions();
        const [latest, ...older] = history.slice(0, limit);
        renderResultCard(el, latest, actions);
        for (const roll of older) {
            if (this.opened === roll.id) {
                const card = renderResultCard(el, roll, actions);
                card.addClass('is-opened');
                card.addEventListener('click', () => { this.opened = null; this.renderRecent(el, history); });
            } else {
                renderResultRow(el, roll, actions).addEventListener('click', () => { this.opened = roll.id; this.renderRecent(el, history); });
            }
        }
    }
}
