// The Obsidian Plugin's tray (ADR 0018): the SDK's Tray Embed over the main
// window's workspace, transparent and click-through, and what the rest of the
// plugin hears from it: the Room, results, history and which dice the bag
// holds. main.ts gives it the host: inside .app-container, since Obsidian
// makes every body child after it a no-drag region. When the tray
// reloads to change Room, the SDK keeps its events, so nothing re-wires.
// Called by main.ts. CONTEXT.md: Tray Embed, Room, Obsidian Plugin.
import { Notice } from 'obsidian';
import {
    DicePlusTray,
    type DiceAvailability, type EmbedTheme, type HistoryEntry, type RollResultEvent, type RollTarget, type RoomState, type TrayIdentity, type TraySettings,
} from '@dice-plus/sdk';
import { OBSIDIAN_ACCESS_KEY, EMBED_BASE_URL } from './accessKey';

const SOLO: RoomState = { solo: true, status: 'closed', isHost: false, members: [], linkCandidates: [], asNewPlayer: false, linkAsks: [] };

export interface ObsidianTray {
    readonly tray: DicePlusTray;
    /** This player's id in the tray, once it started; their rolls carry it */
    playerId(): string | null;
    room(): RoomState;
    onRoomChange(listener: (room: RoomState) => void): () => void;
    /** Every roll result in the Room this player may see */
    onResult(listener: (event: RollResultEvent) => void): () => void;
    /** Recent rolls, newest first, other players' in the Room included */
    history(): HistoryEntry[];
    onHistoryChange(listener: (history: HistoryEntry[]) => void): () => void;
    /** Which dice the bag holds active; null until the tray says */
    availability(): DiceAvailability | null;
    onAvailabilityChange(listener: (availability: DiceAvailability) => void): () => void;
    /** Roll notation as this player; resolves with the rollId once the tray took it */
    /** `rollAs`: the name the roll is made in (a stat block's creature) */
    roll(notation: string, options?: { target?: RollTarget; source?: string; rollAs?: string }): Promise<string>;
    setSettings(settings: TraySettings): void;
    setTheme(theme: EmbedTheme): void;
    destroy(): void;
}

/** Puts the tray over the workspace. */
export function startObsidianTray(options: { host: HTMLElement; settings: TraySettings; identity: TrayIdentity; theme: EmbedTheme }): ObsidianTray {
    // The wrapper is ours and fixed by styles.css; the SDK gets the frame inside it,
    // which fills the wrapper whether or not the SDK pinned it relative
    const wrapper = options.host.createDiv({ cls: 'dice-plus-tray' });
    const container = wrapper.createDiv({ cls: 'dice-plus-embed' });

    const tray = new DicePlusTray({
        apiKey: OBSIDIAN_ACCESS_KEY,
        container,
        baseUrl: EMBED_BASE_URL,
        settings: options.settings,
        identity: options.identity,
        theme: options.theme,
    });

    // The tray sends history when it changes; on each start (a Room change reloads it) the list is asked for
    let history: HistoryEntry[] = [];
    const historyListeners = new Set<(history: HistoryEntry[]) => void>();
    const setHistory = (next: HistoryEntry[]) => {
        history = next;
        [...historyListeners].forEach(listener => listener(next));
    };
    tray.on('history-changed', setHistory);
    let playerId: string | null = null;
    tray.on('ready', ready => {
        playerId = ready.playerId;
        void tray.getHistory().then(setHistory, () => {});
    });

    tray.on('unauthorized', ({ message }) => new Notice(`Dice+: ${message}`));
    tray.on('notice', ({ message }) => new Notice(message));
    tray.on('roll-error', error => {
        if (error.warning) console.warn('[Dice+] Roll warning:', error.error);
        else new Notice(`Dice+: ${error.error}`);
    });

    return {
        tray,
        playerId: () => playerId,
        room: () => tray.latest('room-state') ?? SOLO,
        onRoomChange: listener => tray.on('room-state', listener),
        onResult: listener => tray.on('roll-result', listener),
        history: () => history,
        onHistoryChange(listener) {
            historyListeners.add(listener);
            return () => { historyListeners.delete(listener); };
        },
        availability: () => tray.latest('dice-availability') ?? null,
        onAvailabilityChange: listener => tray.on('dice-availability', listener),
        async roll(notation, { target, source, rollAs } = {}) {
            const { rollId } = await tray.roll({ diceNotation: notation, ...(target ? { rollTarget: target } : {}), ...(rollAs ? { rollAs } : {}), source: source ?? 'dice-plus' });
            return rollId;
        },
        setSettings(settings) {
            void tray.setSettings(settings).catch(() => {});
        },
        setTheme(theme) {
            void tray.setTheme(theme).catch(() => {});
        },
        destroy() {
            tray.destroy();
            wrapper.remove();
        },
    };
}
