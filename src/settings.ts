// The Obsidian Plugin's settings: what it keeps in the vault's data.json (how
// the dice roll and look, the accent, the player's name and color, Roll Chip
// scanning and the Base Roll), and the settings tab, the plugin's only
// settings UI (ADR 0018): Room, Player, Roll Chips, Dice and Appearance.
// Changes apply at once and the tab keeps its scroll; the Room card
// (roomCard.ts) follows the Room on its own. Called by main.ts.
// CONTEXT.md: Room, Base Roll, Obsidian Theme.
import { Notice, PluginSettingTab, Setting, type App, type Plugin } from 'obsidian';
import type { SettleTime, TraySettings } from '@dice-plus/sdk';
import { BASE_ROLL_PRESETS, DEFAULT_BASE_ROLL, cleanBaseRoll } from './notation';
import { DEFAULT_ACCENT, isHexColor } from './obsidianTheme';
import type { ObsidianTray } from './tray';
import { mountRoomCard } from './roomCard';

const SETTLE_TIMES: Record<SettleTime, string> = { 'very-fast': 'Very fast', fast: 'Fast', normal: 'Normal', slow: 'Slow', 'very-slow': 'Very slow' };
const QUALITIES = { auto: 'Auto', high: 'High', balanced: 'Balanced', low: 'Low' } as const;
type GraphicsQuality = keyof typeof QUALITIES;
/** The tray's critical effect styles */
const CRIT_STYLES = { classic: 'Classic', divine: 'Divine', arcane: 'Arcane', minimal: 'Minimal' } as const;
type CritStyle = keyof typeof CRIT_STYLES;

/** How the dice roll and look on this player's tray. */
export interface DiceSettings {
    settleTime: SettleTime;
    /** Seconds the dice stay after a roll, 1–10 */
    clearDelaySeconds: number;
    sound: boolean;
    graphicsQuality: GraphicsQuality;
    critHighlight: boolean;
    critEffects: boolean;
    critStyle: CritStyle;
}

export interface PluginData {
    dice: DiceSettings;
    /** Buttons, chips and highlights, `#rrggbb` */
    accent: string;
    profile: { name: string; color: string } | null;
    baseRoll: string;
    scanText: boolean;
    /** The panel has been opened once; after that Obsidian remembers its place */
    panelOpened: boolean;
}

export const DEFAULT_DICE: DiceSettings = {
    settleTime: 'normal',
    clearDelaySeconds: 3,
    sound: true,
    graphicsQuality: 'auto',
    critHighlight: true,
    critEffects: true,
    critStyle: 'classic',
};

export const DEFAULT_DATA: PluginData = {
    dice: DEFAULT_DICE,
    accent: DEFAULT_ACCENT,
    profile: null,
    baseRoll: DEFAULT_BASE_ROLL,
    scanText: true,
    panelOpened: false,
};

const oneOf = <T extends string>(choices: Record<T, string>, value: unknown, fallback: T): T => (
    typeof value === 'string' && value in choices ? value as T : fallback
);
const flag = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);

/**
 * The dice settings as stored, repaired. Before 1.0 they were Dice+'s own App
 * Settings (`appSettings`, with names like `rollSettleTime`); those still read.
 */
function parseDice(stored: Record<string, unknown> | undefined, old: Record<string, unknown> | undefined): DiceSettings {
    const from = stored ?? {};
    const was = old ?? {};
    const delay = Number(from.clearDelaySeconds ?? was.clearDelaySeconds);
    return {
        settleTime: oneOf(SETTLE_TIMES, from.settleTime ?? was.rollSettleTime, DEFAULT_DICE.settleTime),
        clearDelaySeconds: Number.isFinite(delay) ? Math.min(10, Math.max(1, Math.round(delay))) : DEFAULT_DICE.clearDelaySeconds,
        sound: flag(from.sound ?? was.soundEnabled, DEFAULT_DICE.sound),
        graphicsQuality: oneOf(QUALITIES, from.graphicsQuality ?? was.graphicsQuality, DEFAULT_DICE.graphicsQuality),
        critHighlight: flag(from.critHighlight ?? was.critHighlightEnabled, DEFAULT_DICE.critHighlight),
        critEffects: flag(from.critEffects ?? was.critEffectsEnabled, DEFAULT_DICE.critEffects),
        critStyle: oneOf(CRIT_STYLES, from.critStyle ?? was.critEffectsTheme, DEFAULT_DICE.critStyle),
    };
}

/** data.json as stored, repaired: every field checked, old shapes read. */
export function parseData(stored: unknown): PluginData {
    const raw = (stored && typeof stored === 'object' ? stored : {}) as Record<string, unknown>;
    const record = (value: unknown) => (value && typeof value === 'object' ? value as Record<string, unknown> : undefined);
    const old = record(raw.appSettings);
    const accent = raw.accent ?? old?.uiAccent;
    const profile = record(raw.profile);
    return {
        dice: parseDice(record(raw.dice), old),
        accent: isHexColor(accent) ? accent : DEFAULT_ACCENT,
        profile: profile && typeof profile.name === 'string' && isHexColor(profile.color)
            ? { name: profile.name, color: profile.color }
            : null,
        baseRoll: typeof raw.baseRoll === 'string' ? cleanBaseRoll(raw.baseRoll) ?? DEFAULT_BASE_ROLL : DEFAULT_BASE_ROLL,
        scanText: raw.scanText !== false,
        panelOpened: raw.panelOpened === true,
    };
}

/** What the dice settings ask of the tray. */
export function traySettings(dice: DiceSettings): TraySettings {
    return {
        settleTime: dice.settleTime,
        clearDelaySeconds: dice.clearDelaySeconds,
        sound: dice.sound,
        critHighlight: { enabled: dice.critHighlight },
        critEffects: { enabled: dice.critEffects, theme: dice.critStyle },
        graphicsQuality: dice.graphicsQuality,
    };
}

/** What the tab needs from the plugin. */
export interface SettingsHost extends Plugin {
    data: PluginData;
    tray: ObsidianTray | null;
    saveSettings(): Promise<void>;
    updateDice(patch: Partial<DiceSettings>): void;
    setAccent(accent: string): void;
    setProfile(profile: { name: string; color: string }): void;
    refreshChips(): void;
}

/** A player's name and color before they pick their own */
export const DEFAULT_PROFILE = { name: 'Player', color: DEFAULT_ACCENT };

export class DicePlusSettingTab extends PluginSettingTab {
    private unmountRoom: (() => void) | null = null;

    constructor(app: App, private readonly plugin: SettingsHost) {
        super(app, plugin);
    }

    hide() {
        this.unmountRoom?.();
        this.unmountRoom = null;
    }

    display() {
        const { containerEl } = this;
        // Redrawing must not throw the player back to the top
        const scroll = containerEl.scrollTop;
        this.hide();
        containerEl.empty();
        this.roomSection(containerEl, this.plugin.tray);
        this.playerSection(containerEl);
        this.chipSection(containerEl);
        this.diceSection(containerEl);
        this.appearanceSection(containerEl);
        containerEl.scrollTop = scroll;
    }

    /** The Room card (roomCard.ts), which follows the Room live on its own. */
    private roomSection(el: HTMLElement, tray: ObsidianTray | null) {
        new Setting(el).setName('Room').setHeading();
        if (!tray) {
            el.createEl('p', { text: 'Dice+ is still starting.', cls: 'setting-item-description' });
            return;
        }
        // Drawn with Obsidian's settings card variables (styles.css), so it sits among the theme's cards
        this.unmountRoom = mountRoomCard(el.createDiv({ cls: 'dice-plus-room-card' }), tray);
    }

    private playerSection(el: HTMLElement) {
        new Setting(el).setName('Player').setHeading();
        const profile = this.plugin.data.profile ?? DEFAULT_PROFILE;
        new Setting(el).setName('Name').setDesc('What others in a Room see.')
            .addText(text => text.setValue(profile.name).onChange(name => {
                if (name.trim()) this.plugin.setProfile({ ...profile, name: name.trim() });
            }));
        new Setting(el).setName('Color')
            .addColorPicker(picker => picker.setValue(profile.color).onChange(color => this.plugin.setProfile({ ...profile, color })));
    }

    private chipSection(el: HTMLElement) {
        new Setting(el).setName('Roll Chips').setHeading();
        new Setting(el).setName('Find notation in notes').setDesc('Turn 2d6+3 and bonuses like Stealth +5 in your notes into chips. `dice:` chips always work.')
            .addToggle(toggle => toggle.setValue(this.plugin.data.scanText).onChange(async value => {
                this.plugin.data.scanText = value;
                await this.plugin.saveSettings();
                this.plugin.refreshChips();
            }));
        const presets = BASE_ROLL_PRESETS.map(preset => preset.roll);
        const custom = !presets.includes(this.plugin.data.baseRoll);
        new Setting(el).setName('Base Roll').setDesc('What a bare bonus rolls: +5 rolls 1d20+5 with a d20.')
            .addDropdown(dropdown => {
                for (const preset of BASE_ROLL_PRESETS) dropdown.addOption(preset.roll, preset.label);
                dropdown.addOption('custom', 'Custom');
                dropdown.setValue(custom ? 'custom' : this.plugin.data.baseRoll).onChange(async value => {
                    if (value === 'custom') return this.display();
                    this.plugin.data.baseRoll = value;
                    await this.plugin.saveSettings();
                    this.plugin.refreshChips();
                    this.display();
                });
            })
            .addText(text => {
                text.setPlaceholder('2d10').setValue(custom ? this.plugin.data.baseRoll : '').setDisabled(!custom);
                text.inputEl.addEventListener('change', () => {
                    const roll = cleanBaseRoll(text.getValue());
                    if (!roll) return void new Notice('That is not a roll Dice+ can add a bonus to.');
                    this.plugin.data.baseRoll = roll;
                    void this.plugin.saveSettings().then(() => this.plugin.refreshChips());
                });
            });
    }

    private diceSection(el: HTMLElement) {
        const dice = this.plugin.data.dice;
        const update = (patch: Partial<DiceSettings>) => this.plugin.updateDice(patch);
        new Setting(el).setName('Dice').setHeading();
        new Setting(el).setName('Sound').addToggle(toggle => toggle.setValue(dice.sound).onChange(sound => update({ sound })));
        new Setting(el).setName('Settle time').setDesc('How long dice tumble before they settle.')
            .addDropdown(dropdown => {
                for (const [value, label] of Object.entries(SETTLE_TIMES)) dropdown.addOption(value, label);
                dropdown.setValue(dice.settleTime).onChange(value => update({ settleTime: value as SettleTime }));
            });
        new Setting(el).setName('Clear dice after').setDesc('Seconds the dice stay after a roll.')
            .addSlider(slider => slider.setLimits(1, 10, 1).setValue(dice.clearDelaySeconds).setDynamicTooltip()
                .onChange(clearDelaySeconds => update({ clearDelaySeconds })));
        new Setting(el).setName('Graphics quality')
            .addDropdown(dropdown => {
                for (const [value, label] of Object.entries(QUALITIES)) dropdown.addOption(value, label);
                dropdown.setValue(dice.graphicsQuality).onChange(value => update({ graphicsQuality: value as GraphicsQuality }));
            });
        new Setting(el).setName('Critical highlight').setDesc('Mark the highest and lowest results.')
            .addToggle(toggle => toggle.setValue(dice.critHighlight).onChange(critHighlight => update({ critHighlight })));
        new Setting(el).setName('Critical effects')
            .addDropdown(dropdown => {
                for (const [value, label] of Object.entries(CRIT_STYLES)) dropdown.addOption(value, label);
                dropdown.setValue(dice.critStyle).onChange(value => update({ critStyle: value as CritStyle }));
            })
            .addToggle(toggle => toggle.setValue(dice.critEffects).onChange(critEffects => update({ critEffects })));
    }

    private appearanceSection(el: HTMLElement) {
        new Setting(el).setName('Appearance').setHeading();
        new Setting(el).setName('Accent color').setDesc("Buttons, chips and highlights. Everything else follows Obsidian's theme.")
            .addColorPicker(picker => picker.setValue(this.plugin.data.accent).onChange(accent => this.plugin.setAccent(accent)))
            .addExtraButton(button => button.setIcon('rotate-ccw').setTooltip('Sky (default)').onClick(() => {
                this.plugin.setAccent(DEFAULT_ACCENT);
                this.display();
            }));
    }
}
