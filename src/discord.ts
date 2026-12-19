// The Obsidian Plugin's Discord posting. The tray never posts to Discord, so
// the plugin does, as the SDK's `discord` helpers lay out: alone, the player's
// own Everyone rolls; as a Room's Host, every member's; as a Guest, none (the
// Room's Host, or one Owlbear Rodeo player, posts them). The webhook URL is
// kept in data.json (settings.ts). Called by main.ts.
// CONTEXT.md: Discord Poster, Room.
import { Notice, requestUrl, type App } from 'obsidian';
import { discord, type DiscordSend } from '@dice-plus/sdk';
import type { ObsidianTray } from './tray';

/** Obsidian's requestUrl, so the post never depends on Discord's CORS answer. */
const send: DiscordSend = async (url, body) => {
    const response = await requestUrl({ url, method: 'POST', contentType: 'application/json', body, throw: false });
    if (response.status !== 429) return { status: response.status };
    let retryAfter: number | undefined;
    try {
        retryAfter = Number((response.json as { retry_after?: unknown } | null)?.retry_after);
    } catch { /* no JSON: treated as an unknown wait */ }
    return { status: 429, retryAfter };
};

/**
 * 1.2.4 kept the webhook in an Obsidian secret, data.json only its name: the
 * URL from that secret, or '' when there is none or it isn't a Discord webhook.
 */
export function readSecretWebhook(app: App, secretName: unknown): string {
    if (typeof secretName !== 'string' || !secretName) return '';
    try {
        return discord.normalizeWebhook(app.secretStorage.getSecret(secretName) ?? '') ?? '';
    } catch {
        return '';
    }
}

/**
 * Posts the rolls this plugin is the Discord Poster for, and tells the Room
 * whether it has a webhook. Call `announce` after the webhook changes.
 * Returns a function that stops it.
 */
export function startDiscordPosting(tray: ObsidianTray, webhook: () => string): { announce(): void; stop(): void } {
    const poster = discord.createPoster(send);
    const announce = () => void tray.tray.setDiscordPoster(webhook() !== '').catch(() => {});
    const stopResults = tray.onResult(({ result, isOwn }) => {
        if (!discord.postsRoll(tray.room(), isOwn)) return;
        poster.post(result, webhook).catch(() => {
            new Notice('Dice+: could not send the roll to Discord. Check the webhook or try again later.');
        });
    });
    // The tray keeps the flag for its tab; this says it once it is up
    void tray.tray.ready.then(announce, () => {});
    return { announce, stop: stopResults };
}
