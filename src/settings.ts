// The Obsidian Plugin's settings: what it keeps in the vault's data.json (how
// the dice roll and look, the accent, the player's name and color, Roll Chip
// scanning and the Base Roll, how many recent rolls the panel shows, how much
// of each roll its result cards show, and the Roll Log), and the settings tab, the plugin's only settings UI (ADR 0018):
// Room, Player, Roll Chips, Dice, Logs and Appearance, declared so Obsidian's
// settings search finds them. Changes apply at once; the Room card
// (roomCard.ts) follows the Room on its own, and so does the Discord webhook
// row. Called by main.ts.
// CONTEXT.md: Room, Base Roll, Starter Set, Obsidian Theme, Discord Poster, Result Detail.
import { Notice, PluginSettingTab, type App, type ColorComponent, type Plugin, type Setting, type SettingDefinitionItem, type TextComponent } from 'obsidian';
import { discord, type SettleTime, type TraySettings } from '@dice-plus/sdk';
import { BASE_ROLL_PRESETS, DEFAULT_BASE_ROLL, cleanBaseRoll } from './notation';
import { DEFAULT_ACCENT, isHexColor } from './obsidianTheme';
import { DEFAULT_RECENT, RECENT_MAX } from './recentRolls';
import { cleanLogPath, DEFAULT_LOG_PATH, LOG_ROLLS, type LogRolls } from './rollLog';
import { RESULT_DETAILS, type ResultDetail } from './resultDetail';
import type { ObsidianTray } from './tray';
import { mountRoomCard } from './roomCard';

const SETTLE_TIMES: Record<SettleTime, string> = { 'very-fast': 'Very fast', fast: 'Fast', normal: 'Normal', slow: 'Slow', 'very-slow': 'Very slow' };
const QUALITIES = { auto: 'Auto', high: 'High', balanced: 'Balanced', low: 'Low' } as const;
type GraphicsQuality = keyof typeof QUALITIES;
/** The tray's critical effect styles */
const CRIT_STYLES = { classic: 'Classic', divine: 'Divine', arcane: 'Arcane', showstopper: 'Showstopper', minimal: 'Minimal' } as const;
type CritStyle = keyof typeof CRIT_STYLES;
/** The Starter Set a new Dice Bag gets: the bag asks which game (the default), or Polyhedral */
const STARTER_SETS = { ask: 'Ask which game', polyhedral: 'Polyhedral' } as const;
export type StarterSet = keyof typeof STARTER_SETS;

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
    /** Roll As: stat block chips roll in the creature's name; off, every roll is the player's */
    rollAsNames: boolean;
    /** The panel has been opened once; after that Obsidian remembers its place */
    panelOpened: boolean;
    /** The controls' help on clicking chips has opened by itself once */
    clickHelpSeen: boolean;
    /** Recent rolls the panel shows, 0 (none) to RECENT_MAX */
    recentRolls: number;
    /** Whose rolls the Roll Log keeps */
    logRolls: LogRolls;
    /** The Roll Log's note, `{{date:…}}` tokens allowed */
    logPath: string;
    /** What a new Dice Bag starts with; a bag already holding dice keeps them */
    starterSet: StarterSet;
    /** The Discord webhook URL this player posts with, '' for none */
    discordWebhook: string;
    /** How much of each roll the result cards show (Result Detail) */
    resultDetail: ResultDetail;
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
    rollAsNames: true,
    panelOpened: false,
    clickHelpSeen: false,
    recentRolls: DEFAULT_RECENT,
    logRolls: 'off',
    logPath: DEFAULT_LOG_PATH,
    starterSet: 'ask',
    discordWebhook: '',
    resultDetail: 'full',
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

/** How many recent rolls to show, as stored or typed: a whole number from 0 to RECENT_MAX. */
function cleanRecent(value: unknown): number {
    const count = Number(value);
    return value !== null && value !== '' && Number.isFinite(count) ? Math.min(RECENT_MAX, Math.max(0, Math.round(count))) : DEFAULT_RECENT;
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
        rollAsNames: raw.rollAsNames !== false,
        panelOpened: raw.panelOpened === true,
        clickHelpSeen: raw.clickHelpSeen === true,
        recentRolls: cleanRecent(raw.recentRolls),
        logRolls: oneOf(LOG_ROLLS, raw.logRolls, DEFAULT_DATA.logRolls),
        logPath: typeof raw.logPath === 'string' && cleanLogPath(raw.logPath) ? raw.logPath.trim() : DEFAULT_LOG_PATH,
        starterSet: oneOf(STARTER_SETS, raw.starterSet, DEFAULT_DATA.starterSet),
        discordWebhook: typeof raw.discordWebhook === 'string' ? discord.normalizeWebhook(raw.discordWebhook) ?? '' : '',
        resultDetail: oneOf(RESULT_DETAILS, raw.resultDetail, DEFAULT_DATA.resultDetail),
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
    /** The panel shows this many recent rolls from now on */
    setRecentRolls(count: number): void;
    setResultDetail(detail: ResultDetail): void;
    /** Empty the panel's recent rolls (not the Dice Bag's history) */
    clearRecentRolls(): void;
    /** A new Dice Bag starts with this from now on */
    setStarterSet(starterSet: StarterSet): void;
    /** Signed in to Patreon with Premium, as the Dice Bag last said */
    isPremium(): boolean;
    /** Post to this webhook URL from now on; '' for none */
    setDiscordWebhook(webhook: string): void;
    /** The webhook in use, '' for none */
    discordWebhook(): string;
}

/** A player's name and color before they pick their own */
export const DEFAULT_PROFILE = { name: 'Player', color: DEFAULT_ACCENT };

/** The dice settings a control may set, by their key in DiceSettings */
const DICE_KEYS = ['settleTime', 'clearDelaySeconds', 'sound', 'graphicsQuality', 'critHighlight', 'critEffects', 'critStyle'] as const;
type DiceKey = typeof DICE_KEYS[number];
const isDiceKey = (key: string): key is DiceKey => (DICE_KEYS as readonly string[]).includes(key);

/**
 * The settings tab, declared so Obsidian draws it and finds its settings in
 * settings search. Controls read and write through getControlValue and
 * setControlValue; the Room card, the Base Roll and the accent draw their
 * own rows.
 */
export class DicePlusSettingTab extends PluginSettingTab {
    constructor(app: App, private readonly plugin: SettingsHost) {
        super(app, plugin);
    }

    getSettingDefinitions(): SettingDefinitionItem[] {
        const dice = () => this.plugin.data.dice;
        return [
            {
                type: 'group',
                heading: 'Room',
                items: [{
                    name: 'Room',
                    aliases: ['Room Code', 'Passcode', 'Host', 'Join', 'Players'],
                    render: setting => this.renderRoom(setting),
                }],
            },
            {
                type: 'group',
                heading: 'Discord',
                items: [{
                    name: 'Discord webhook',
                    aliases: ['Discord', 'Webhook'],
                    render: setting => this.renderDiscord(setting),
                }],
            },
            {
                type: 'group',
                heading: 'Player',
                items: [
                    {
                        name: 'Name',
                        desc: 'What others in a Room see.',
                        control: { type: 'text', key: 'name', validate: (value: string) => (value.trim() ? undefined : 'Your name can\'t be empty.') },
                    },
                    { name: 'Color', desc: 'Your dice results in a Room are edged in it.', control: { type: 'color', key: 'color' } },
                ],
            },
            {
                type: 'group',
                heading: 'Roll Chips',
                items: [
                    {
                        name: 'Find notation in notes',
                        desc: 'Turn 2d6+3 and bonuses like Stealth +5 in your notes into chips. `dice:` chips always work.',
                        control: { type: 'toggle', key: 'scanText' },
                    },
                    {
                        name: 'Base Roll',
                        desc: 'What a bare bonus rolls: +5 rolls 1d20+5 with a d20.',
                        aliases: ['Bonus'],
                        render: setting => this.renderBaseRoll(setting),
                    },
                    {
                        name: 'Roll as the creature',
                        desc: "Stat block chips roll in the creature's name. Off: every roll shows your name.",
                        aliases: ['Roll As', 'Stat block'],
                        control: { type: 'toggle', key: 'rollAsNames' },
                    },
                ],
            },
            {
                type: 'group',
                heading: 'Dice',
                items: [
                    { name: 'Sound', control: { type: 'toggle', key: 'sound' } },
                    { name: 'Settle time', desc: 'How long dice tumble before they settle.', control: { type: 'dropdown', key: 'settleTime', options: SETTLE_TIMES } },
                    {
                        name: 'Clear dice after',
                        desc: 'Seconds the dice stay after a roll.',
                        control: { type: 'slider', key: 'clearDelaySeconds', min: 1, max: 10, step: 1, displayFormat: value => `${value} s` },
                    },
                    { name: 'Graphics quality', control: { type: 'dropdown', key: 'graphicsQuality', options: QUALITIES } },
                    { name: 'Critical highlight', desc: 'Mark the highest and lowest results.', control: { type: 'toggle', key: 'critHighlight' } },
                    { name: 'Critical effects', desc: 'Play an effect on a critical result.', control: { type: 'toggle', key: 'critEffects' } },
                    { name: 'Effect style', control: { type: 'dropdown', key: 'critStyle', options: CRIT_STYLES }, visible: () => dice().critEffects },
                    {
                        name: 'Starter set',
                        desc: 'The dice a new Dice Bag starts with. Ask shows a picker of games the first time the bag opens. A bag that already has dice keeps them.',
                        aliases: ['System set', 'Game'],
                        control: { type: 'dropdown', key: 'starterSet', options: STARTER_SETS },
                    },
                ],
            },
            {
                type: 'group',
                heading: 'Logs',
                items: [
                    {
                        name: 'Result detail',
                        desc: 'How much of each roll the result cards show: every die (Full), one total per part (Condensed), or labeled subtotals and the total (Totals).',
                        aliases: ['Results', 'Condensed', 'Totals'],
                        control: { type: 'dropdown', key: 'resultDetail', options: RESULT_DETAILS },
                    },
                    {
                        name: 'Recent rolls',
                        desc: 'How many rolls the side panel lists. 0 hides them. The Dice Bag keeps its own history.',
                        aliases: ['History'],
                        control: { type: 'slider', key: 'recentRolls', min: 0, max: RECENT_MAX, step: 1 },
                    },
                    {
                        name: 'Clear recent rolls',
                        desc: "Empty the side panel's list. The Dice Bag's history stays.",
                        action: () => {
                            this.plugin.clearRecentRolls();
                            new Notice('Recent rolls cleared.');
                        },
                    },
                    {
                        name: 'Log rolls to a note',
                        desc: "Add every roll to the end of a note: yours, or everyone's in a Room.",
                        aliases: ['Roll log'],
                        control: { type: 'dropdown', key: 'logRolls', options: LOG_ROLLS },
                    },
                    {
                        name: 'Log note',
                        desc: 'Where the log goes. {{date:YYYY-MM-DD}} starts a new note each day. Folders are made if missing.',
                        control: {
                            type: 'text',
                            key: 'logPath',
                            placeholder: DEFAULT_LOG_PATH,
                            validate: (value: string) => (cleanLogPath(value) ? undefined : 'Give the note a name.'),
                        },
                        visible: () => this.plugin.data.logRolls !== 'off',
                    },
                ],
            },
            {
                type: 'group',
                heading: 'Appearance',
                items: [{
                    name: 'Accent color',
                    desc: "Buttons, chips and highlights. Everything else follows Obsidian's theme.",
                    render: setting => this.renderAccent(setting),
                }],
            },
        ];
    }

    getControlValue(key: string): unknown {
        const { data } = this.plugin;
        if (key === 'name') return (data.profile ?? DEFAULT_PROFILE).name;
        if (key === 'color') return (data.profile ?? DEFAULT_PROFILE).color;
        if (key === 'scanText') return data.scanText;
        if (key === 'rollAsNames') return data.rollAsNames;
        if (key === 'recentRolls') return data.recentRolls;
        if (key === 'resultDetail') return data.resultDetail;
        if (key === 'logRolls') return data.logRolls;
        if (key === 'logPath') return data.logPath;
        if (key === 'starterSet') return data.starterSet;
        if (isDiceKey(key)) return data.dice[key];
        return undefined;
    }

    async setControlValue(key: string, value: unknown): Promise<void> {
        const profile = this.plugin.data.profile ?? DEFAULT_PROFILE;
        if (key === 'name' && typeof value === 'string' && value.trim()) this.plugin.setProfile({ ...profile, name: value.trim() });
        if (key === 'color' && isHexColor(value)) this.plugin.setProfile({ ...profile, color: value });
        if (key === 'scanText' && typeof value === 'boolean') {
            this.plugin.data.scanText = value;
            await this.plugin.saveSettings();
            this.plugin.refreshChips();
        }
        if (key === 'rollAsNames' && typeof value === 'boolean') {
            this.plugin.data.rollAsNames = value;
            await this.plugin.saveSettings();
        }
        if (key === 'recentRolls') this.plugin.setRecentRolls(cleanRecent(value));
        if (key === 'resultDetail' && typeof value === 'string' && value in RESULT_DETAILS) this.plugin.setResultDetail(value as ResultDetail);
        if (key === 'logRolls' && typeof value === 'string' && value in LOG_ROLLS) {
            this.plugin.data.logRolls = value as LogRolls;
            await this.plugin.saveSettings();
            // The note's row shows only while logging is on
            this.refreshDomState();
        }
        if (key === 'logPath' && typeof value === 'string' && cleanLogPath(value)) {
            this.plugin.data.logPath = value.trim();
            await this.plugin.saveSettings();
            // The log note's chips stay off, wherever it now is
            this.plugin.refreshChips();
        }
        if (key === 'starterSet' && typeof value === 'string' && value in STARTER_SETS) this.plugin.setStarterSet(value as StarterSet);
        if (isDiceKey(key)) {
            this.plugin.updateDice({ [key]: value });
            // Effect style shows only while effects are on
            if (key === 'critEffects') this.refreshDomState();
        }
    }

    /** The Room card (roomCard.ts) in place of the row, following the Room live on its own. */
    private renderRoom(setting: Setting): () => void {
        const el = setting.settingEl;
        el.empty();
        const tray = this.plugin.tray;
        if (!tray) {
            el.createDiv({ cls: 'setting-item-description', text: 'Dice+ is still starting.' });
            return () => {};
        }
        // Drawn with Obsidian's settings card variables (styles.css), so it sits among the theme's cards
        return mountRoomCard(el.createDiv({ cls: 'dice-plus-room-card' }), tray);
    }

    /**
     * The Discord webhook row, redrawn as the Room changes. Alone or as the
     * Host it takes the webhook URL (Premium); as a Guest it shows whether
     * the Room posts, since only the Room's webhook is used there.
     */
    private renderDiscord(setting: Setting): () => void {
        const tray = this.plugin.tray;
        const draw = () => {
            setting.controlEl.empty();
            setting.descEl.empty();
            const room = tray?.room();
            const guest = !!room && !room.solo && !room.isHost;
            // Editable, the field sits under the description, full width
            setting.settingEl.toggleClass('dice-plus-stacked-setting', !guest);
            if (guest) {
                setting.setDesc(room.discord
                    ? 'This Room posts rolls to Everyone to Discord while its Host is here. Your own webhook is not used in a Room.'
                    : 'This Room has no Discord webhook. Your own webhook is not used in a Room.');
                setting.controlEl.createSpan({ cls: 'dice-plus-muted', text: room.discord ? 'Set' : 'Not set' });
                return;
            }
            const premium = this.plugin.isPremium();
            setting.setDesc(premium
                ? 'Rolls to Everyone post to this Discord channel: yours when alone, everyone\'s in a Room you host. Saved in this vault\'s plugin settings, so anyone with a copy of the vault can post to the channel.'
                : 'Premium: sign in to Patreon in the Dice Bag to post rolls to a Discord channel.');
            setting.addText(text => {
                text.setPlaceholder('https://discord.com/api/webhooks/…').setValue(this.plugin.data.discordWebhook).setDisabled(!premium);
                // A text input, as Obsidian styles only text-like types (never url); the hint keeps a URL keyboard
                text.inputEl.inputMode = 'url';
                text.inputEl.spellcheck = false;
                // Saved when the field is left or Enter is pressed, as a whole URL
                text.inputEl.addEventListener('change', () => {
                    const webhook = discord.normalizeWebhook(text.getValue());
                    if (webhook === null) return void new Notice('That is not a Discord webhook URL (https://discord.com/api/webhooks/…).');
                    text.setValue(webhook);
                    this.plugin.setDiscordWebhook(webhook);
                });
            });
        };
        draw();
        return tray?.onRoomChange(() => draw()) ?? (() => {});
    }

    /** A preset, or Custom with its own notation in the box beside it. */
    private renderBaseRoll(setting: Setting): void {
        const presets = BASE_ROLL_PRESETS.map(preset => preset.roll);
        const save = async (roll: string) => {
            this.plugin.data.baseRoll = roll;
            await this.plugin.saveSettings();
            this.plugin.refreshChips();
        };
        let custom = !presets.includes(this.plugin.data.baseRoll);
        let box: TextComponent | null = null;
        setting
            .addDropdown(dropdown => {
                for (const preset of BASE_ROLL_PRESETS) dropdown.addOption(preset.roll, preset.label);
                dropdown.addOption('custom', 'Custom');
                dropdown.setValue(custom ? 'custom' : this.plugin.data.baseRoll).onChange(async value => {
                    custom = value === 'custom';
                    box?.setDisabled(!custom);
                    if (custom) return box?.inputEl.focus();
                    box?.setValue('');
                    await save(value);
                });
            })
            .addText(text => {
                box = text;
                text.setPlaceholder('2d10').setValue(custom ? this.plugin.data.baseRoll : '').setDisabled(!custom);
                text.inputEl.addEventListener('change', () => {
                    const roll = cleanBaseRoll(text.getValue());
                    if (!roll) return void new Notice('That is not a roll Dice+ can add a bonus to.');
                    void save(roll);
                });
            });
    }

    /** The accent picker, with a button back to Sky. */
    private renderAccent(setting: Setting): void {
        let picker: ColorComponent | null = null;
        setting
            .addColorPicker(component => {
                picker = component;
                component.setValue(this.plugin.data.accent).onChange(accent => this.plugin.setAccent(accent));
            })
            .addExtraButton(button => button.setIcon('rotate-ccw').setTooltip('Sky (default)').onClick(() => {
                picker?.setValue(DEFAULT_ACCENT);
                this.plugin.setAccent(DEFAULT_ACCENT);
            }));
    }
}
