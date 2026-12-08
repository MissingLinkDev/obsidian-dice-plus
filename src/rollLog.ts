// The Roll Log for the Obsidian Plugin: every finished roll (this player's, or
// everyone's in the Room) written as one line at the end of a note in the
// vault. This module is the pure half: which rolls go in, which note (a path
// with `{{date:…}}` tokens, one note a day by default), the note's first text,
// and each roll's line. rollLogNote.ts writes them. The note is marked
// `dice-plus: false`, and its lines are styled as small cards by its
// `dice-plus-log` class (styles.css). CONTEXT.md: Roll Presentation.
import { presentation } from '@dice-plus/sdk';
import type { ShownRoll } from './resultView';
import { bodyText, nodeText, totalText } from './resultText';

/** Whose rolls the log keeps */
export type LogRolls = 'off' | 'mine' | 'everyone';
export const LOG_ROLLS: Record<LogRolls, string> = { off: 'Off', mine: 'Mine', everyone: "Everyone's" };

export const DEFAULT_LOG_PATH = 'Dice+/Roll log {{date:YYYY-MM-DD}}.md';

/** `{{date}}` or `{{date:FORMAT}}`, FORMAT in moment's tokens */
const DATE_TOKEN = /\{\{date(?::([^}]*))?\}\}/g;
const DEFAULT_DATE_FORMAT = 'YYYY-MM-DD';

/** The note's properties when the log creates it: styled as cards, and never scanned for chips */
export const LOG_NOTE_START = '---\ncssclasses: dice-plus-log\ndice-plus: false\n---\n';

/** Whether this roll goes in the log. */
export function shouldLog(setting: LogRolls, isOwn: boolean): boolean {
    return setting === 'everyone' || (setting === 'mine' && isOwn);
}

/** A typed path tidied as a vault path: forward slashes, none leading, `.md` at the end. Empty when nothing is left. */
export function cleanLogPath(path: string): string {
    const clean = path.trim().replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/^\/+|\/+$/g, '');
    if (!clean) return '';
    return /\.md$/i.test(clean) ? clean : `${clean}.md`;
}

/** Whether the path names a note a day (or another stretch of time) rather than one note. */
export function hasDateToken(template: string): boolean {
    return /\{\{date(?::[^}]*)?\}\}/.test(template);
}

/** The note a roll at this time goes in: the template with its date tokens filled by `format` (moment's). */
export function logPath(template: string, format: (pattern: string) => string): string {
    return cleanLogPath(template.replace(DATE_TOKEN, (_, pattern?: string) => format(pattern?.trim() || DEFAULT_DATE_FORMAT)));
}

/** Whether a note is one the template writes, on any date: its chips stay off even if its property is removed. */
export function isLogNote(template: string, path: string): boolean {
    const clean = cleanLogPath(template);
    if (!clean) return false;
    const parts = clean.split(/\{\{date(?::[^}]*)?\}\}/);
    const pattern = parts.map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+');
    return new RegExp(`^${pattern}$`, 'i').test(path);
}

/** Text as Markdown would show it: every character that could start formatting, a link, a tag or math is escaped */
function plain(text: string): string {
    return text.replace(/[\\`*_[\]#|<>~=^$%!]/g, '\\$&').replace(/\s+/g, ' ').trim();
}

/** Notation as inline code: no Markdown inside, and not a `dice:` chip */
function code(text: string): string {
    return `\`${text.replace(/`/g, "'")}\``;
}

/**
 * One roll's line: when, who (the Roll As name first), its label and notation,
 * the dice line and the total, the line's only bold (styled as the card's total). A multi-roll gives each row's dice and
 * total. `time` is already formatted.
 */
export function logLine(roll: ShownRoll, time: string): string {
    const shown = presentation.present(roll.result);
    const who = roll.rollAs ? `${roll.rollAs} (${roll.playerName})` : roll.playerName;
    const parts = [plain(time), plain(who)];
    if (shown.label) parts.push(plain(shown.label));
    parts.push(code(shown.notation || roll.result.diceNotation));
    if (shown.body.kind === 'rows') {
        parts.push(shown.body.rows.map(row => {
            const label = row.label ? `${plain(row.label)}: ` : '';
            return `${label}${plain(nodeText(row.node))} = **${plain(totalText(row))}**`;
        }).join('; '));
    } else {
        const dice = bodyText(shown);
        const total = `**${plain(totalText(shown))}**`;
        parts.push(dice && dice !== String(shown.total) ? `${plain(dice)} = ${total}` : total);
    }
    return `- ${parts.join(' · ')}`;
}

