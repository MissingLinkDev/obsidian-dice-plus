// The Dice+ Obsidian Plugin (issue #7, ADR 0018): rolls on its own Tray
// Embed drawn over the workspace, with the dice grid in a right-sidebar view,
// the Bag Embed in a modal, Roll Chips in notes (Reading view and Live
// Preview), `dice-mod:` write-back, Rooms from the settings tab, commands and a
// public API. It keeps the panel's recent rolls (recentRolls.ts) and writes the
// Roll Log (rollLog.ts). Rolls from a stat block are made in its creature's name
// (statBlocks.ts) while Roll As is on in settings. Dice+ itself (the Tray, the Bag, the dice) comes through
// the SDK's embeds; everything here is Obsidian's side. Obsidian loads it.
// CONTEXT.md: Obsidian Plugin, Roll Chip, Roll As, Tray Embed, Bag Embed.
import { MarkdownView, Notice, Plugin, TFile, addIcon, type Editor } from 'obsidian';
import type { CombineMode, DiceRollResult, RollTarget } from '@dice-plus/sdk';
import type { EditorView } from '@codemirror/view';
import { startObsidianTray, type ObsidianTray } from './tray';
import { startObsidianBag, type ObsidianBag } from './bag';
import { startResultPopup, type ResultPopup } from './resultCard';
import { DicePlusPanelView, PANEL_VIEW } from './panelView';
import type { ResultActions } from './resultView';
import type { ResultDetail } from './resultDetail';
import { DEFAULT_PROFILE, DicePlusSettingTab, parseData, traySettings, type DiceSettings, type PluginData, type SettingsHost, type StarterSet } from './settings';
import { BEFORE_ATLAS_SORT_ORDER, processFence, processReadingView, READING_SORT_ORDER, takeOverAtlasLinks } from './chips/readingView';
import { livePreviewChips, refreshChipsEffect } from './chips/livePreview';
import { applyAccentVariables, clearAccentVariables, obsidianEmbedTheme } from './obsidianTheme';
import type { ChipActions } from './chips/chipActions';
import { statBlockRoll, watchStatBlocks, type ChipOrigin } from './chips/statBlocks';
import { chipLabel } from './statBlockNames';
import { withLabel } from './notation';
import { replaceModChip, rolledCode, type ModChipTarget } from './diceMod';
import { createApi, type DicePlusApi } from './api';
import { noteIsOff } from './chipEscapes';
import { parseRecent, RecentRolls } from './recentRolls';
import { isLogNote, shouldLog } from './rollLog';
import { startRollLog } from './rollLogNote';
import { APP_ICON, APP_ICON_SVG } from './diceIcons';
import { readSecretWebhook, startDiscordPosting } from './discord';

/** How long roll() waits for a result before giving up */
const RESULT_WAIT_MS = 60_000;

/** The panel's recent rolls, in the plugin's folder beside data.json */
const RECENT_FILE = 'recent-rolls.json';

export default class DicePlusPlugin extends Plugin implements SettingsHost {
    data!: PluginData;
    tray: ObsidianTray | null = null;
    bag: ObsidianBag | null = null;
    api!: DicePlusApi;
    private popup: ResultPopup | null = null;
    private lastNotation: string | null = null;
    /** The name the last roll was made in, for "Roll last notation again" */
    private lastRollAs: string | undefined;
    private readonly watchedDocs = new Set<Document>();
    private lastResult: DiceRollResult | null = null;
    recent!: RecentRolls;
    private readonly rollLog = startRollLog(this.app);
    private discord: { announce(): void; stop(): void } | null = null;
    /** Chips from an earlier instance were on screen at load, to redraw once the tray is up */
    private staleChips = false;
    /** Each note's last known `dice-plus: false`, to redraw its chips when that flips */
    private readonly notesOff = new Map<string, boolean>();

    async onload() {
        // Chips on screen before this instance drew any are the last instance's (the plugin was turned off and on)
        this.staleChips = this.windowDocuments().some(doc => doc.querySelector('.dice-plus-chip:not(.dice-plus-chip-text)'));
        const stored: unknown = await this.loadData();
        this.data = parseData(stored);
        // 1.2.4 kept the webhook in an Obsidian secret: move it into data.json once
        const secret = stored && typeof stored === 'object' ? (stored as { discordSecret?: unknown }).discordSecret : undefined;
        if (secret !== undefined) {
            if (!this.data.discordWebhook) this.data.discordWebhook = readSecretWebhook(this.app, secret);
            await this.saveSettings();
        }
        this.recent = new RecentRolls(parseRecent(await this.readRecent()), list => void this.writeRecent(list));

        this.registerView(PANEL_VIEW, leaf => new DicePlusPanelView(leaf, {
            tray: () => this.tray,
            openBag: () => this.bag?.open(),
            rolled: (notation, rollAs) => { this.lastNotation = notation; this.lastRollAs = rollAs; },
            resultActions: () => this.resultActions(),
            recent: () => this.recent,
            recentLimit: () => this.data.recentRolls,
            helpSeen: () => this.data.clickHelpSeen,
            markHelpSeen: () => {
                this.data.clickHelpSeen = true;
                void this.saveSettings();
            },
        }));
        addIcon(APP_ICON, APP_ICON_SVG);
        this.addRibbonIcon(APP_ICON, 'Dice+', () => void this.openPanel());
        this.addSettingTab(new DicePlusSettingTab(this.app, this));
        this.registerCommands();

        const actions = this.chipActions();
        // With Atlas VTT on, our chips go in before Atlas's pass and its leftover links come after
        this.registerMarkdownPostProcessor((el, ctx) => {
            if (this.atlasEnabled()) processReadingView(el, ctx, actions);
        }, BEFORE_ATLAS_SORT_ORDER);
        this.registerMarkdownPostProcessor((el, ctx) => {
            if (!this.atlasEnabled()) processReadingView(el, ctx, actions);
            else if (actions.scanText() && !actions.autoChipsOff(ctx.sourcePath)) takeOverAtlasLinks(el, actions);
        }, READING_SORT_ORDER);
        try {
            this.registerMarkdownCodeBlockProcessor('dice-plus', (source, el) => processFence(source, el, actions));
        } catch (error) {
            console.warn('[Dice+] The dice-plus code block is taken by another plugin:', error);
        }
        this.registerEditorExtension(livePreviewChips(actions));

        this.registerEvent(this.app.workspace.on('css-change', () => this.applyTheme()));
        // A note's chips follow its `dice-plus` property as soon as Obsidian reads it
        this.registerEvent(this.app.metadataCache.on('changed', (file, _data, cache) => {
            const off = noteIsOff(cache.frontmatter);
            const was = this.notesOff.get(file.path) ?? false;
            if (off) this.notesOff.set(file.path, true);
            else this.notesOff.delete(file.path);
            if (off !== was) this.refreshChips();
        }));
        // A popout window gets the accent too, for the chips in its notes, and its stat blocks roll on Dice+
        this.registerEvent(this.app.workspace.on('window-open', win => {
            applyAccentVariables(win.doc, this.data.accent);
            this.watchStatBlocks(win.doc);
        }));

        this.api = createApi({
            roll: (notation, options) => this.rollAndWait(notation, options),
            openControls: notation => void this.openPanel(notation),
            openBag: () => this.bag?.open(),
        });

        this.app.workspace.onLayoutReady(() => this.start());
    }

    onunload() {
        this.popup?.destroy();
        this.bag?.destroy();
        this.tray?.destroy();
        // Chips still on screen hold this instance: they must find no tray, not a destroyed one
        this.popup = null;
        this.bag = null;
        this.tray = null;
        for (const doc of this.windowDocuments()) clearAccentVariables(doc);
        this.app.workspace.trigger('dice-plus:api-unload');
    }

    /** The tray, Bag and result popup, once the workspace is up. */
    private start() {
        // The tray, Bag and popup live in the main window: pop-out windows roll on it
        const main = this.app.workspace.containerEl.doc;
        // Inside .app-container: Obsidian makes every body child after it a no-drag region, which stopped the window dragging
        const host = main.body.querySelector<HTMLElement>('.app-container') ?? main.body;
        const theme = obsidianEmbedTheme(main, this.data.accent);
        for (const doc of this.windowDocuments()) {
            applyAccentVariables(doc, this.data.accent);
            this.watchStatBlocks(doc);
        }
        this.tray = startObsidianTray({ host, settings: traySettings(this.data.dice), identity: this.data.profile ?? DEFAULT_PROFILE, theme });
        this.bag = startObsidianBag(main.body, theme, this.data.starterSet);
        this.popup = startResultPopup(host, () => void this.openPanel(), () => this.resultActions());

        this.register(this.tray.onResult(event => {
            if (event.isOwn) this.lastResult = event.result;
            this.recent.add(event.result);
            if (shouldLog(this.data.logRolls, event.isOwn)) this.rollLog.append(this.data.logPath, event.result);
            this.popup?.show(event);
            this.app.workspace.trigger('dice-plus:result', event.result, event.isOwn);
        }));
        // Posts to Discord what this player is the Room's poster for
        this.discord = startDiscordPosting(this.tray, () => this.discordWebhook());
        this.register(() => this.discord?.stop());
        // The first run takes the tray's history in, once
        const stopSeeding = this.tray.onHistoryChange(history => this.recent.seed(history));
        this.register(stopSeeding);
        void this.tray.tray.ready.then(() => {
            this.app.workspace.trigger('dice-plus:api-ready', this.api);
        }, () => {});

        // Views opened before the tray existed render against it now
        for (const leaf of this.app.workspace.getLeavesOfType(PANEL_VIEW)) {
            if (leaf.view instanceof DicePlusPanelView) leaf.view.render();
        }
        // Turned off and on again: notes already drawn keep the last instance's chips, which roll on
        // its destroyed tray. Obsidian doesn't redraw them, so we do
        if (this.staleChips) this.refreshChips();
        // The panel opens once on a fresh install; after that Obsidian remembers where it is
        if (!this.data.panelOpened) {
            this.data.panelOpened = true;
            void this.saveSettings();
            void this.openPanel();
        }
    }

    private registerCommands() {
        this.addCommand({ id: 'open-panel', name: 'Open controls', callback: () => void this.openPanel() });
        this.addCommand({ id: 'open-bag', name: 'Open Dice Bag', callback: () => this.bag?.open() });
        this.addCommand({
            id: 'roll-last',
            name: 'Roll last notation again',
            checkCallback: checking => {
                if (!this.lastNotation) return false;
                if (!checking) this.rollChip(this.lastNotation, this.lastRollAs);
                return true;
            },
        });
        this.addCommand({
            id: 'host-room',
            name: 'Host a Room',
            checkCallback: checking => {
                if (!this.tray?.room().solo) return false;
                if (!checking) void this.tray.tray.createRoom().catch(error => new Notice(String(error)));
                return true;
            },
        });
        this.addCommand({ id: 'join-room', name: 'Join a Room', callback: () => this.openSettings() });
        this.addCommand({
            id: 'leave-room',
            name: 'Leave the Room',
            checkCallback: checking => {
                if (!this.tray || this.tray.room().solo) return false;
                if (!checking) void this.tray.tray.leaveRoom().catch(error => new Notice(String(error)));
                return true;
            },
        });
        this.addCommand({
            id: 'insert-last-result',
            name: 'Insert last result at cursor',
            editorCheckCallback: (checking, editor: Editor) => {
                if (!this.lastResult) return false;
                if (!checking) editor.replaceSelection(String(this.lastResult.result.totalValue));
                return true;
            },
        });
    }

    private chipActions(): ChipActions {
        return {
            roll: (notation, origin) => {
                const chip = this.chipRoll(notation, origin);
                this.rollChip(chip.notation, chip.rollAs);
            },
            edit: (notation, origin) => {
                const chip = this.chipRoll(notation, origin);
                void this.openPanel(chip.notation, chip.rollAs);
            },
            build: (notation, mode, origin) => {
                const chip = this.chipRoll(notation, origin);
                void this.openPanel(chip.notation, chip.rollAs, mode);
            },
            rollIntoNote: (notation, target, sourcePath, text) => void this.rollIntoNote(notation, target, sourcePath, text),
            replaceInNote: (target, replacement, sourcePath) => void this.writeModChip(target, replacement, sourcePath).then(written => {
                if (!written) new Notice('The chip moved, so nothing was written.');
            }),
            rollIntoEditor: (notation, original, place, sourcePath, text) => void this.rollIntoEditor(notation, original, place, sourcePath, text),
            baseRoll: () => this.data.baseRoll,
            scanText: () => this.data.scanText,
            autoChipsOff: sourcePath => this.autoChipsOff(sourcePath),
        };
    }

    /** Whether a note wants no chips found in its text: marked `dice-plus: false`, or a Roll Log note. */
    private autoChipsOff(sourcePath?: string): boolean {
        if (!sourcePath) return false;
        if (isLogNote(this.data.logPath, sourcePath)) return true;
        const file = this.app.vault.getFileByPath(sourcePath);
        const off = !!file && noteIsOff(this.app.metadataCache.getFileCache(file)?.frontmatter);
        if (off) this.notesOff.set(sourcePath, true);
        return off;
    }

    /** A name to roll in, while the player has Roll As on; off, every roll (rerolls and repeats of older ones too) is theirs. */
    private rollAsOn(rollAs: string | undefined): string | undefined {
        return this.data.rollAsNames ? rollAs : undefined;
    }

    /**
     * A chip's roll as its origin makes it: in a stat block's name (Roll As
     * on), with one short label (chipLabel: a damage type, a skill, or the
     * ability), unless it has a label of its own.
     */
    private chipRoll(notation: string, origin?: ChipOrigin): { notation: string; rollAs?: string } {
        const { rollAs: name, label } = statBlockRoll(this.app, origin);
        const rollAs = this.rollAsOn(name);
        const chosen = chipLabel(label, origin?.label, origin?.labelIsType);
        const labelled = chosen && !/#\s*\D/.test(notation) ? withLabel(notation, chosen) : notation;
        return { notation: labelled, ...(rollAs ? { rollAs } : {}) };
    }

    private rollChip(notation: string, name?: string) {
        if (!this.tray) return void new Notice('Dice+ is still starting.');
        const rollAs = this.rollAsOn(name);
        this.lastNotation = notation;
        this.lastRollAs = rollAs;
        this.tray.roll(notation, { rollAs }).catch(error => new Notice(error instanceof Error ? error.message : 'Could not roll.'));
    }

    /** Stat blocks in one window roll on Dice+, once per window, stopped when the plugin unloads. */
    private watchStatBlocks(doc: Document) {
        if (this.watchedDocs.has(doc)) return;
        this.watchedDocs.add(doc);
        const stop = watchStatBlocks(doc, this.chipActions(), el => this.sourcePathOf(el));
        this.register(() => { stop(); this.watchedDocs.delete(doc); });
    }

    /** The note an element is drawn from: an embedded note's own, else the open note's. */
    private sourcePathOf(el: Element): string | undefined {
        let host: string | undefined;
        this.app.workspace.iterateAllLeaves(leaf => {
            if (!host && leaf.view instanceof MarkdownView && leaf.view.containerEl.contains(el)) host = leaf.view.file?.path;
        });
        const embed = el.closest('.internal-embed[src]')?.getAttribute('src');
        if (embed) return this.app.metadataCache.getFirstLinkpathDest(embed.split('#')[0], host ?? '')?.path ?? host;
        return host;
    }

    /** Roll and resolve with this roll's result once its dice settle. */
    private async rollAndWait(notation: string, options?: { target?: RollTarget; source?: string }): Promise<DiceRollResult> {
        const tray = this.tray;
        if (!tray) throw new Error('Dice+ is still starting.');
        this.lastNotation = notation;
        let stop = () => {};
        const settled = new Promise<DiceRollResult>((resolve, reject) => {
            const timer = window.setTimeout(() => { stop(); reject(new Error('The roll did not finish.')); }, RESULT_WAIT_MS);
            let rollId: string | null = null;
            const early: DiceRollResult[] = [];
            stop = tray.onResult(({ result }) => {
                if (rollId === null) early.push(result);
                else if (result.rollId === rollId) { window.clearTimeout(timer); stop(); resolve(result); }
            });
            tray.roll(notation, options).then(id => {
                rollId = id;
                const done = early.find(result => result.rollId === id);
                if (done) { window.clearTimeout(timer); stop(); resolve(done); }
            }, (error: unknown) => {
                window.clearTimeout(timer);
                stop();
                reject(error instanceof Error ? error : new Error(String(error)));
            });
        });
        return settled;
    }

    /** A `dice-mod:` chip in Reading view: roll, then leave the rolled code (with the chip's own text) where the chip was. */
    private async rollIntoNote(notation: string, target: ModChipTarget | null, sourcePath?: string, text?: string) {
        try {
            const total = (await this.rollAndWait(notation)).result.totalValue;
            const written = target ? await this.writeModChip(target, rolledCode(notation, total, text), sourcePath) : false;
            if (!written) new Notice(`Rolled ${total}; the chip moved, so nothing was written.`);
        } catch (error) {
            new Notice(error instanceof Error ? error.message : 'Could not roll.');
        }
    }

    /** Replace a Reading view `dice-mod:` chip's span in its note file; false when it could not be found. */
    private async writeModChip(target: ModChipTarget, replacement: string, sourcePath?: string): Promise<boolean> {
        const path = sourcePath ?? this.app.workspace.getActiveViewOfType(MarkdownView)?.file?.path;
        const file = path ? this.app.vault.getAbstractFileByPath(path) : null;
        if (!(file instanceof TFile)) return false;
        let written = false;
        await this.app.vault.process(file, text => {
            const next = replaceModChip(text, target, replacement);
            written = next !== null;
            return next ?? text;
        });
        return written;
    }

    /**
     * A `dice-mod:` chip in Live Preview: swap it for a marker no other chip
     * has, roll, then put the rolled code where the marker is. The marker is found
     * by text, so edits elsewhere meanwhile, duplicate chips and table cells
     * don't matter; a failed roll puts the chip back. The chip's own text stays.
     */
    private async rollIntoEditor(notation: string, original: string, place: (marker: string) => boolean, sourcePath?: string, text?: string) {
        const marker = `\`dice-rolling ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}\``;
        const path = sourcePath ?? this.app.workspace.getActiveViewOfType(MarkdownView)?.file?.path;
        if (!path || !place(marker)) return void new Notice('The chip changed before it could roll. Try again.');
        let replacement = original;
        try {
            replacement = rolledCode(notation, (await this.rollAndWait(notation)).result.totalValue, text);
        } catch (error) {
            new Notice(error instanceof Error ? error.message : 'Could not roll.');
        }
        if (!(await this.replaceInNote(path, marker, replacement))) {
            new Notice(`Rolled ${replacement}; the chip was gone, so nothing was written.`);
        }
    }

    /** Replace `find` (unique) in the note: through its open editor if there is one, else in the file. */
    private async replaceInNote(path: string, find: string, replacement: string): Promise<boolean> {
        for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
            const view = leaf.view;
            if (!(view instanceof MarkdownView) || view.file?.path !== path) continue;
            const text = view.editor.getValue();
            const at = text.indexOf(find);
            if (at < 0) continue;
            view.editor.replaceRange(replacement, view.editor.offsetToPos(at), view.editor.offsetToPos(at + find.length));
            return true;
        }
        const file = this.app.vault.getAbstractFileByPath(path);
        if (!(file instanceof TFile)) return false;
        let done = false;
        await this.app.vault.process(file, text => {
            const at = text.indexOf(find);
            if (at < 0) return text;
            done = true;
            return text.slice(0, at) + replacement + text.slice(at + find.length);
        });
        return done;
    }

    /** Show the controls, with notation put in their field, or added to it (`mode`, a Shift or Ctrl/Cmd+click) */
    async openPanel(notation?: string, rollAs?: string, mode?: CombineMode) {
        const existing = this.app.workspace.getLeavesOfType(PANEL_VIEW)[0];
        const leaf = existing ?? this.app.workspace.getRightLeaf(false);
        if (!leaf) return;
        if (!existing) await leaf.setViewState({ type: PANEL_VIEW, active: true });
        await this.app.workspace.revealLeaf(leaf);
        if (!notation || !(leaf.view instanceof DicePlusPanelView)) return;
        if (mode) leaf.view.addNotation(notation, mode, rollAs);
        else leaf.view.setNotation(notation, rollAs);
    }

    /** What result cards can do: the roller's color from the Room, Reroll for this player's rolls, and Replay. */
    private resultActions(): ResultActions {
        return {
            inRoom: () => !(this.tray?.room().solo ?? true),
            detail: () => this.data.resultDetail,
            isOwn: playerId => !!this.tray && playerId === this.tray.playerId(),
            reroll: roll => {
                const tray = this.tray;
                if (!tray) return;
                const rollAs = this.rollAsOn(roll.rollAs);
                this.lastNotation = roll.result.diceNotation;
                this.lastRollAs = rollAs;
                // A reroll is made in the same name, unless Roll As was turned off since
                tray.roll(roll.result.diceNotation, { target: tray.room().solo ? undefined : roll.rollTarget, rollAs })
                    .catch(error => new Notice(error instanceof Error ? error.message : 'Could not roll.'));
            },
            colorOf: playerId => {
                const room = this.tray?.room();
                const member = room?.members.find(item => item.id === playerId);
                if (member) return member.color;
                return room?.solo ? (this.data.profile ?? DEFAULT_PROFILE).color : undefined;
            },
            replay: roll => {
                void this.tray?.tray.replay({ result: roll.result }).catch(error => new Notice(error instanceof Error ? error.message : 'Could not replay.'));
            },
        };
    }

    private openSettings() {
        const setting = (this.app as unknown as { setting?: { open(): void; openTabById(id: string): void } }).setting;
        setting?.open();
        setting?.openTabById(this.manifest.id);
    }

    private atlasEnabled(): boolean {
        const plugins = (this.app as unknown as { plugins?: { enabledPlugins?: Set<string> } }).plugins;
        return plugins?.enabledPlugins?.has('atlas-vtt') ?? false;
    }

    /** Obsidian's colors with the player's accent, on everything Dice+ draws. */
    private applyTheme() {
        for (const doc of this.windowDocuments()) applyAccentVariables(doc, this.data.accent);
        const theme = obsidianEmbedTheme(this.app.workspace.containerEl.doc, this.data.accent);
        this.tray?.setTheme(theme);
        this.bag?.setTheme(theme);
    }

    /** The main window's document and every pop-out window's. */
    private windowDocuments(): Document[] {
        const docs = new Set<Document>([this.app.workspace.containerEl.doc]);
        this.app.workspace.iterateAllLeaves(leaf => { docs.add(leaf.view.containerEl.doc); });
        return [...docs];
    }

    /** Redraw chips in every open note, after a setting changed what becomes one. */
    refreshChips() {
        for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
            const view = leaf.view;
            if (!(view instanceof MarkdownView)) continue;
            view.previewMode.rerender(true);
            const editor = (view.editor as unknown as { cm?: EditorView }).cm;
            editor?.dispatch({ effects: refreshChipsEffect.of(null) });
        }
    }

    async saveSettings() {
        await this.saveData(this.data);
    }

    private recentPath(): string {
        return `${this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`}/${RECENT_FILE}`;
    }

    /** The saved recent rolls, or null if there are none yet (or they can't be read). */
    private async readRecent(): Promise<unknown> {
        try {
            const adapter = this.app.vault.adapter;
            const path = this.recentPath();
            return (await adapter.exists(path)) ? JSON.parse(await adapter.read(path)) as unknown : null;
        } catch (error) {
            console.warn('[Dice+] Could not read recent rolls:', error);
            return null;
        }
    }

    private async writeRecent(list: unknown[]) {
        try {
            await this.app.vault.adapter.write(this.recentPath(), JSON.stringify(list));
        } catch (error) {
            console.warn('[Dice+] Could not save recent rolls:', error);
        }
    }

    /** A new Result Detail redraws the panel's result cards */
    setResultDetail(detail: ResultDetail) {
        this.data.resultDetail = detail;
        void this.saveSettings();
        this.recent.refresh();
    }

    setRecentRolls(count: number) {
        this.data.recentRolls = count;
        void this.saveSettings();
        this.recent.refresh();
    }

    clearRecentRolls() {
        this.recent.clear();
    }

    isPremium() {
        return this.bag?.bag.premium()?.isPremium === true;
    }

    discordWebhook() {
        return this.data.discordWebhook;
    }

    setDiscordWebhook(webhook: string) {
        this.data.discordWebhook = webhook;
        void this.saveSettings();
        this.discord?.announce();
    }

    /** The bag reads its Starter Set as it loads, so it is started again with the new one. */
    setStarterSet(starterSet: StarterSet) {
        this.data.starterSet = starterSet;
        void this.saveSettings();
        if (!this.bag) return;
        const main = this.app.workspace.containerEl.doc;
        this.bag.destroy();
        this.bag = startObsidianBag(main.body, obsidianEmbedTheme(main, this.data.accent), starterSet);
    }

    updateDice(patch: Partial<DiceSettings>) {
        this.data.dice = { ...this.data.dice, ...patch };
        this.tray?.setSettings(traySettings(this.data.dice));
        void this.saveSettings();
    }

    setAccent(accent: string) {
        this.data.accent = accent;
        this.applyTheme();
        void this.saveSettings();
    }

    setProfile(profile: { name: string; color: string }) {
        this.data.profile = profile;
        void this.tray?.tray.setIdentity(profile).catch(() => {});
        void this.saveSettings();
    }
}
