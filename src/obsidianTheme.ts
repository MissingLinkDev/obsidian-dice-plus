// Obsidian Theme: Obsidian's backgrounds, text and mode, read from the CSS
// variables its themes set on <body>, with the player's accent (Sky's by
// default, the darker Sky in light mode). The Tray and Bag Embeds wear it as
// their EmbedTheme; the plugin's own controls are Obsidian's and only take
// the accent, as CSS variables on each window's <body>. Called by main.ts.
// CONTEXT.md: Obsidian Theme.
import type { EmbedTheme } from '@dice-plus/sdk';

/** Sky, Dice+'s accent, and its darker self that reads on light backgrounds */
export const DEFAULT_ACCENT = '#5cc8ff';
const DEFAULT_ACCENT_LIGHT = '#0a6fb3';

/** Whether a stored value is a `#rrggbb` color. */
export function isHexColor(value: unknown): value is string {
    return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

/** A CSS color as #rrggbb, through the browser's own parsing; the fallback when it isn't a color. */
function toHex(doc: Document, value: string, fallback: string): string {
    const probe = createSpan();
    probe.style.color = value.trim();
    if (!probe.style.color) return fallback;
    doc.body.appendChild(probe);
    const rgb = getComputedStyle(probe).color;
    probe.remove();
    const parts = rgb.match(/\d+(\.\d+)?/g)?.slice(0, 3).map(Number);
    if (!parts || parts.length < 3) return fallback;
    return `#${parts.map(part => Math.round(part).toString(16).padStart(2, '0')).join('')}`;
}

const isDark = (doc: Document) => doc.body.classList.contains('theme-dark');

/** The accent as it shows: the default swaps to its darker self on a light theme, where the bright one doesn't read. */
function shownAccent(doc: Document, accent: string): string {
    return !isDark(doc) && accent.toLowerCase() === DEFAULT_ACCENT ? DEFAULT_ACCENT_LIGHT : accent;
}

/** Ink on the accent: black or white, whichever reads (WCAG relative luminance). */
function inkOn(hex: string): string {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#000000' : '#ffffff';
}

/**
 * The accent and the ink on it as CSS variables on one window's body, for
 * what the plugin draws there (Roll Chips, the controls' Roll button and
 * selected dice). Each window, popouts included, gets its own.
 */
export function applyAccentVariables(doc: Document, accent: string): void {
    const shown = shownAccent(doc, accent);
    doc.body.setCssProps({ '--dice-plus-accent': shown, '--dice-plus-on-accent': inkOn(shown) });
}

/** Takes the accent variables off a window's body, when the plugin unloads. */
export function clearAccentVariables(doc: Document): void {
    doc.body.setCssProps({ '--dice-plus-accent': '', '--dice-plus-on-accent': '' });
}

/** Obsidian's current colors in this window with the accent, as a Site Theme for the Tray and Bag Embeds. */
export function obsidianEmbedTheme(doc: Document, accent: string): EmbedTheme {
    const style = getComputedStyle(doc.body);
    const dark = isDark(doc);
    // The fallbacks are Obsidian's default theme, for a theme that leaves a variable unset
    const read = (name: string, fallback: string) => toHex(doc, style.getPropertyValue(name) || fallback, fallback);
    return {
        mode: dark ? 'dark' : 'light',
        primary: shownAccent(doc, accent),
        background: read('--background-primary', dark ? '#1e1e1e' : '#ffffff'),
        surface: read('--background-secondary', dark ? '#262626' : '#f6f6f6'),
        text: read('--text-normal', dark ? '#dadada' : '#222222'),
    };
}
