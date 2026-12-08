// Writes the Roll Log (rollLog.ts) into the vault: each roll's line appended
// to the end of its note, the note and its folders made when missing, one
// write at a time so quick rolls keep their order. Called by main.ts on every
// finished roll the log keeps. CONTEXT.md: Obsidian Plugin.
import { moment, normalizePath, Notice, TFile, type App } from 'obsidian';
import type { ShownRoll } from './resultView';
import { hasDateToken, LOG_NOTE_START, logLine, logPath } from './rollLog';

/**
 * The part of Obsidian's bundled moment we use, typed here: moment's own
 * types come from a package this plugin doesn't list, so a checker that
 * installs only our dependencies would see it untyped.
 */
type MomentAt = (time: number) => { format(pattern: string): string };
const momentAt = moment as unknown as MomentAt;

/** Appends rolls to the log; a failed write says so once per note and keeps going. */
export function startRollLog(app: App) {
    let queue: Promise<void> = Promise.resolve();
    const warned = new Set<string>();

    async function makeFolders(path: string) {
        const parts = path.split('/').slice(0, -1);
        for (let i = 1; i <= parts.length; i++) {
            const folder = parts.slice(0, i).join('/');
            if (!app.vault.getAbstractFileByPath(folder)) await app.vault.createFolder(folder);
        }
    }

    async function write(template: string, roll: ShownRoll) {
        const when = momentAt(roll.timestamp);
        const path = normalizePath(logPath(template, pattern => when.format(pattern)));
        if (!path) return;
        const line = logLine(roll, when.format(hasDateToken(template) ? 'HH:mm' : 'YYYY-MM-DD HH:mm'));
        const file = app.vault.getAbstractFileByPath(path);
        if (file instanceof TFile) {
            await app.vault.process(file, text => `${text}${text === '' || text.endsWith('\n') ? '' : '\n'}${line}\n`);
            return;
        }
        if (file) throw new Error(`${path} is a folder`);
        await makeFolders(path);
        await app.vault.create(path, `${LOG_NOTE_START}\n${line}\n`);
    }

    return {
        /** Add the roll to the note the template names for its time. */
        append(template: string, roll: ShownRoll) {
            queue = queue.then(() => write(template, roll)).catch((error: unknown) => {
                if (warned.has(template)) return;
                warned.add(template);
                console.error('[Dice+] Could not write the roll log:', error);
                new Notice(`Dice+ could not write the roll log: ${error instanceof Error ? error.message : String(error)}`);
            });
        },
    };
}
