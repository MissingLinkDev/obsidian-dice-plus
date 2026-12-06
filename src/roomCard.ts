// The Room card at the top of the Obsidian Plugin's settings tab: one card
// laid out as the web roller's Room dialog, built from Obsidian's own
// controls so it wears the player's theme. Solo, create a Room or join one by
// its Room Code and Passcode; in a Room, its status, the code and passcode to
// share (the Host makes a new code or edits the passcode), who is there with
// GM Tags and removal, and in an OBR room which of its players this vault
// rolls as (as the browser extension asks). No controller mode, and no page
// reload: the tray reloads into the new Room and re-wires its ports (tray.ts).
// Mounted by settings.ts. CONTEXT.md: Room, Room Code, Passcode, Linked Guest.
import { ButtonComponent, ExtraButtonComponent, Notice, TextComponent, ToggleComponent, setTooltip } from 'obsidian';
import { rooms, type RoomState } from '@dice-plus/sdk';
import type { ObsidianTray } from './tray';

/** Runs a tray call; a refusal shows as a notice rather than nowhere. */
function attempt(action: Promise<unknown>): void {
    action.catch(error => new Notice(error instanceof Error ? error.message : 'Could not change the Room.'));
}

/** Why the Relay turned this vault away for its Passcode, or null. */
function passcodeRefusal(room: RoomState): string | null {
    if (room.solo || room.status !== 'closed') return null;
    if (room.closeReason === 'tooManyAttempts') return 'Too many wrong passcodes. Try again in a few minutes.';
    if (room.closeReason !== 'wrongPasscode') return null;
    if (!room.passcode) return 'This Room needs a passcode.';
    return room.passcodeChanged ? 'The passcode changed. Ask the Host for the new one.' : 'Wrong passcode.';
}

const STATUS_TEXT: Record<RoomState['status'], string> = {
    connecting: 'Connecting…',
    connected: 'Connected',
    reconnecting: 'Reconnecting…',
    offline: 'Offline',
    closed: 'Disconnected',
};

const CLOSED_TEXT: Record<string, string> = {
    kicked: 'You were removed from this Room.',
    full: 'This Room is full.',
    outdated: 'Dice+ has updated. Leave and join again.',
    replaced: 'This Room is open in another window.',
};

const REFUSED_TEXT: Record<string, string> = {
    denied: 'said no.',
    timeout: 'didn\'t answer.',
    offline: 'isn\'t in the Room right now.',
    busy: 'Already waiting on an answer.',
    cooldown: 'Wait a few seconds before asking again.',
    blocked: 'said no too many times.',
    unavailable: 'This Room has no OBR players to roll as.',
};
const PLAYER_REFUSALS = new Set(['denied', 'timeout', 'offline', 'blocked']);

/** Players who said no to this vault; they stay grayed out until Obsidian restarts. */
const denials = new Map<string, number>();

type View = 'solo' | 'refused' | 'picker' | 'room';

/**
 * Draws the card in el and follows the Room; returns the stop. Redraws only
 * when what it shows changed, so a half-typed Room Code survives Room updates.
 */
export function mountRoomCard(el: HTMLElement, tray: ObsidianTray): () => void {
    const join = { code: '', passcode: '' };
    let picking = false;
    let waiting: { player: string; since: number } | null = null;
    let note: string | null = null;
    let drawn = '';
    let tick: number | null = null;

    const viewOf = (room: RoomState): View => {
        if (room.solo) return 'solo';
        if (passcodeRefusal(room)) return 'refused';
        // An OBR room asks which of its players this is, until answered
        const unanswered = room.kind === 'home' && room.status === 'connected'
            && !room.you?.linkedTo && !room.linkedAs && !room.asNewPlayer;
        return picking || unanswered ? 'picker' : 'room';
    };

    const draw = (force = false) => {
        const room = tray.room();
        const view = viewOf(room);
        const key = view === 'solo' ? 'solo' : JSON.stringify([view, room, picking, waiting, note]);
        if (!force && key === drawn) return;
        drawn = key;
        if (tick !== null) { window.clearInterval(tick); tick = null; }
        el.empty();
        if (view === 'solo') solo();
        else if (view === 'refused') refused(room, passcodeRefusal(room)!);
        else if (view === 'picker') picker(room);
        else inRoom(room);
    };

    const title = (parent: HTMLElement, text: string, desc?: string) => {
        const box = parent.createDiv();
        box.createDiv({ cls: 'setting-item-name', text });
        if (desc) box.createDiv({ cls: 'setting-item-description', text: desc });
    };

    const joinForm = (roomCode?: string, error?: string) => {
        const form = el.createEl('form', { cls: 'dice-plus-room-join' });
        const fields = form.createDiv({ cls: 'dice-plus-room-fields' });
        const code = new TextComponent(fields).setPlaceholder('Room Code (K7M2-QX9P)').setValue(roomCode ?? join.code);
        code.inputEl.addClass('dice-plus-room-code-input');
        code.inputEl.spellcheck = false;
        code.setDisabled(Boolean(roomCode));
        const passcode = new TextComponent(fields).setPlaceholder('Passcode').setValue(join.passcode);
        passcode.inputEl.addClass('dice-plus-room-passcode-input');
        passcode.inputEl.inputMode = 'numeric';
        passcode.inputEl.maxLength = 6;
        const hint = form.createDiv({ cls: 'setting-item-description' });
        const button = new ButtonComponent(form).setButtonText('Join');
        button.buttonEl.type = 'submit';
        button.buttonEl.addClass('dice-plus-room-wide');

        const check = () => {
            const id = rooms.normalizeRoomCode(roomCode ?? join.code);
            const passcodeOk = join.passcode === '' || rooms.isPasscode(join.passcode);
            const badCode = !roomCode && join.code.trim() !== '' && !id;
            hint.setText(error ?? (badCode ? 'That isn\'t a Dice+ Room Code' : 'Leave the passcode empty if the Room has none.'));
            hint.toggleClass('mod-warning', Boolean(error) || badCode);
            button.setDisabled(!id || !passcodeOk);
            return id && passcodeOk ? id : null;
        };
        code.onChange(value => { join.code = value; check(); });
        passcode.onChange(value => {
            const digits = value.replace(/\D/g, '').slice(0, 6);
            if (digits !== value) passcode.setValue(digits);
            join.passcode = digits;
            check();
        });
        form.addEventListener('submit', event => {
            event.preventDefault();
            const id = check();
            if (id) attempt(tray.tray.joinRoom(id, join.passcode || null));
        });
        check();
        if (roomCode) passcode.inputEl.focus();
    };

    function solo() {
        title(el, 'Roll with others', 'Start a Room and share its code and passcode. Everyone in it sees each other\'s dice roll.');
        new ButtonComponent(el).setButtonText('Create a Room').setCta()
            .onClick(() => attempt(tray.tray.createRoom()))
            .buttonEl.addClass('dice-plus-room-wide');
        el.createDiv({ cls: 'dice-plus-room-divider', text: 'or join one' });
        joinForm();
    }

    function refused(room: RoomState, error: string) {
        title(el, 'Join Room', `Room ${room.roomCode ?? ''}`);
        joinForm(room.roomCode, error);
        leaveButton();
    }

    function picker(room: RoomState) {
        title(el, 'Which player are you?', 'Pick yourself to roll as your OBR player from Obsidian. You\'ll allow it in OBR.');
        const nameOf = (id: string) => room.members.find(member => member.id === id)?.name ?? 'That player';
        if (waiting) {
            const asked = waiting;
            const row = el.createDiv({ cls: 'dice-plus-room-row' });
            const text = row.createSpan({ cls: 'dice-plus-room-grow' });
            const update = () => {
                const left = Math.max(0, Math.ceil((asked.since + rooms.linkAskMs - Date.now()) / 1000));
                text.setText(`Allow it in OBR: waiting for ${nameOf(asked.player)}… ${left}s`);
            };
            update();
            tick = window.setInterval(update, 1000);
            new ButtonComponent(row).setButtonText('Cancel').onClick(() => {
                tray.tray.cancelLinkRequest().catch(() => {});
                waiting = null;
                draw();
            });
        } else {
            const list = el.createDiv({ cls: 'dice-plus-room-members' });
            for (const player of room.linkCandidates) {
                const button = list.createEl('button', { cls: 'dice-plus-room-player' });
                button.createSpan({ cls: 'dice-plus-room-dot' }).style.backgroundColor = player.color;
                button.createSpan({ cls: 'dice-plus-room-grow', text: player.name });
                if (player.gm) button.createSpan({ cls: 'dice-plus-room-tag', text: 'GM' });
                button.disabled = (denials.get(player.id) ?? 0) >= rooms.linkDenials;
                button.addEventListener('click', () => {
                    note = null;
                    waiting = { player: player.id, since: Date.now() };
                    tray.tray.requestLink(player.id).catch(() => { waiting = null; draw(); });
                    draw();
                });
            }
            if (room.linkCandidates.length === 0) el.createDiv({ cls: 'setting-item-description', text: 'Nobody is in the OBR room with Dice+ open.' });
        }
        if (note) el.createDiv({ cls: 'setting-item-description mod-warning', text: note });
        const actions = el.createDiv({ cls: 'dice-plus-room-actions' });
        new ButtonComponent(actions).setButtonText('I\'m a new player').onClick(() => {
            if (waiting) tray.tray.cancelLinkRequest().catch(() => {});
            waiting = null;
            picking = false;
            tray.tray.chooseNewPlayer().catch(() => {});
            draw();
        });
    }

    function inRoom(room: RoomState) {
        const you = room.you;
        const canKick = Boolean(you?.host || you?.gm);

        const status = el.createDiv({ cls: 'dice-plus-room-row' });
        const tone = room.status === 'connected' ? 'is-connected' : room.status === 'closed' || room.status === 'offline' ? 'is-down' : 'is-waiting';
        status.createSpan({ cls: `dice-plus-room-status ${tone}` });
        status.createSpan({
            cls: 'dice-plus-room-grow',
            text: room.status === 'closed' && room.closeReason && CLOSED_TEXT[room.closeReason] ? CLOSED_TEXT[room.closeReason] : STATUS_TEXT[room.status],
        });
        if (room.status === 'offline') new ButtonComponent(status).setButtonText('Retry').onClick(() => attempt(tray.tray.reconnect()));

        const share = el.createDiv({ cls: 'dice-plus-room-share' });
        const value = (label: string, text: string, extra?: (row: HTMLElement) => void) => {
            const box = share.createDiv({ cls: 'dice-plus-room-value' });
            box.createDiv({ cls: 'setting-item-description', text: label });
            const row = box.createDiv({ cls: 'dice-plus-room-row' });
            row.createSpan({ cls: 'dice-plus-room-code', text: text || 'None' });
            if (text) {
                new ExtraButtonComponent(row).setIcon('copy').setTooltip(`Copy ${label.toLowerCase()}`).onClick(() => {
                    void navigator.clipboard.writeText(text).then(() => new Notice(`${label} copied`));
                });
            }
            extra?.(row);
            return row;
        };
        value('Room Code', room.roomCode ?? '', row => {
            if (room.isHost) new ExtraButtonComponent(row).setIcon('refresh-cw').setTooltip('New code (drops everyone)').onClick(() => attempt(tray.tray.createRoom()));
        });
        if (room.isHost) {
            const box = share.createDiv({ cls: 'dice-plus-room-value' });
            box.createDiv({ cls: 'setting-item-description', text: 'Passcode' });
            const row = box.createDiv({ cls: 'dice-plus-room-row' });
            const field = new TextComponent(row).setPlaceholder('None').setValue(room.passcode ?? '');
            field.inputEl.addClass('dice-plus-room-passcode-input');
            field.inputEl.inputMode = 'numeric';
            field.inputEl.maxLength = 6;
            setTooltip(field.inputEl, '6 digits. Blank = no passcode.');
            field.onChange(next => {
                const digits = next.replace(/\D/g, '').slice(0, 6);
                if (digits !== next) field.setValue(digits);
            });
            let committed = room.passcode ?? '';
            const commit = () => {
                const next = field.getValue();
                if (next === committed) return;
                // Enter then blur would send it twice
                if (next === '' || rooms.isPasscode(next)) {
                    committed = next;
                    attempt(tray.tray.setPasscode(next || null));
                } else {
                    field.setValue(committed);
                }
            };
            field.inputEl.addEventListener('blur', commit);
            field.inputEl.addEventListener('keydown', event => {
                if (event.key !== 'Enter') return;
                commit();
                field.inputEl.blur();
            });
            if (room.passcode) {
                new ExtraButtonComponent(row).setIcon('copy').setTooltip('Copy passcode').onClick(() => {
                    void navigator.clipboard.writeText(room.passcode ?? '').then(() => new Notice('Passcode copied'));
                });
            }
        } else {
            value('Passcode', room.passcode ?? '');
        }
        el.createDiv({ cls: 'setting-item-description', text: 'Others join at dice-plus.missinglinkdev.com/roll, or from Obsidian.' });

        if (room.kind === 'home') {
            const row = el.createDiv({ cls: 'dice-plus-room-row dice-plus-room-section' });
            const text = row.createSpan({ cls: 'dice-plus-room-grow' });
            if (you?.linkedTo) {
                text.append('Rolling as your OBR player, ', createEl('b', { text: you.name }));
                new ButtonComponent(row).setButtonText('Unlink').onClick(() => attempt(tray.tray.unlink(you.id)));
            } else {
                text.setText('Rolling as a new player');
                new ButtonComponent(row).setButtonText('Roll as…').onClick(() => { picking = true; draw(); });
            }
        }

        el.createDiv({ cls: 'setting-item-name dice-plus-room-section', text: 'In this Room' });
        const list = el.createDiv({ cls: 'dice-plus-room-members' });
        // A Linked Guest shows as the player it rolls as, while that player is here
        const shown = room.members.filter(member => !member.linkedTo || !room.members.some(other => other.id === member.linkedTo));
        for (const member of shown) {
            const screens = room.members.filter(other => other.linkedTo === member.id);
            const isYou = member.id === you?.id || screens.some(other => other.id === you?.id);
            const row = list.createDiv({ cls: 'dice-plus-room-row dice-plus-room-member' });
            row.createSpan({ cls: 'dice-plus-room-dot' }).style.backgroundColor = member.color;
            row.createSpan({
                cls: 'dice-plus-room-grow',
                text: `${member.name}${member.linkedTo || screens.length > 0 ? ' · linked' : ''}${isYou ? ' (you)' : ''}`,
            });
            if (member.host) row.createSpan({ cls: 'dice-plus-room-tag', text: 'Host' });
            if (you?.host) {
                row.createSpan({ cls: 'setting-item-description', text: 'GM' });
                new ToggleComponent(row).setValue(member.gm).setTooltip('GM: sees GM-only rolls')
                    .onChange(gm => attempt(tray.tray.setGm(member.id, gm)));
            } else if (member.gm) {
                row.createSpan({ cls: 'dice-plus-room-tag', text: 'GM' });
            }
            if (canKick && !isYou && !member.host) {
                new ExtraButtonComponent(row).setIcon('user-x').setTooltip('Remove from Room').onClick(() => attempt(tray.tray.kick(member.id)));
            }
        }
        if (shown.length === 0) list.createDiv({ cls: 'setting-item-description', text: 'Nobody yet' });
        leaveButton();
    }

    function leaveButton() {
        const actions = el.createDiv({ cls: 'dice-plus-room-actions' });
        new ButtonComponent(actions).setButtonText('Leave Room').setDestructive().onClick(() => attempt(tray.tray.leaveRoom()));
    }

    const stopRefused = tray.tray.on('link-refused', event => {
        waiting = null;
        if (event.reason === 'denied' || event.reason === 'timeout') denials.set(event.player, (denials.get(event.player) ?? 0) + 1);
        if (event.reason === 'blocked') denials.set(event.player, rooms.linkDenials);
        const text = REFUSED_TEXT[event.reason] ?? 'That didn\'t work.';
        const name = tray.room().members.find(member => member.id === event.player)?.name ?? 'That player';
        note = PLAYER_REFUSALS.has(event.reason) ? `${name} ${text}` : text;
        draw();
    });
    const stopRoom = tray.onRoomChange(room => {
        // Linked: the picker is done
        if (room.you?.linkedTo || room.linkedAs || room.solo) { picking = false; waiting = null; }
        draw();
    });
    draw(true);

    return () => {
        stopRoom();
        stopRefused();
        if (tick !== null) window.clearInterval(tick);
        el.empty();
    };
}
