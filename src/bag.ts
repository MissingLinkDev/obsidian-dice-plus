// The Obsidian Plugin's Dice Bag: the SDK's Bag Embed in a modal over the
// workspace, with its dice, Collections, history and stats; Obsidian's
// settings tab holds every setting (ADR 0018). Like the web roller's, it
// lives hidden between openings, because moving or remounting an iframe
// reloads it. Patreon sign-in finishes in the system browser, which often
// opens behind Obsidian, so a notice stays up while the bag waits on it.
// A new player's bag gets the Starter Set the settings name (or asks), read
// once as the bag loads. Called by main.ts, which also opens it from the
// controls' Bag button.
// CONTEXT.md: Bag Embed, Dice Bag, Starter Set.
import { Notice } from 'obsidian';
import { DicePlusBag, type EmbedTheme } from '@dice-plus/sdk';
import { OBSIDIAN_ACCESS_KEY, EMBED_BASE_URL } from './accessKey';
import type { StarterSet } from './settings';

export interface ObsidianBag {
    readonly bag: DicePlusBag;
    open(): void;
    close(): void;
    isOpen(): boolean;
    setTheme(theme: EmbedTheme): void;
    destroy(): void;
}

/** Starts the Bag Embed hidden, in a modal shown by open(). */
export function startObsidianBag(body: HTMLElement, theme: EmbedTheme, starterSet: StarterSet): ObsidianBag {
    const backdrop = body.createDiv({ cls: 'dice-plus-bag-backdrop' });
    const panel = body.createDiv({ cls: 'dice-plus-bag', attr: { 'aria-label': 'Dice bag' } });
    let shown = false;

    const show = (open: boolean) => {
        shown = open;
        backdrop.toggleClass('is-open', open);
        panel.toggleClass('is-open', open);
        if (open) {
            panel.setAttribute('role', 'dialog');
            panel.setAttribute('aria-modal', 'true');
            panel.removeAttribute('aria-hidden');
        } else {
            panel.removeAttribute('role');
            panel.removeAttribute('aria-modal');
            panel.setAttribute('aria-hidden', 'true');
        }
    };
    show(false);

    const onKey = (event: KeyboardEvent) => {
        if (event.key === 'Escape' && shown) {
            event.stopPropagation();
            show(false);
        }
    };
    backdrop.addEventListener('click', () => show(false));
    window.addEventListener('keydown', onKey, true);

    const bag = new DicePlusBag({
        apiKey: OBSIDIAN_ACCESS_KEY,
        // Inside the panel, which is ours: the SDK may pin its container relative
        container: panel.createDiv({ cls: 'dice-plus-embed' }),
        baseUrl: EMBED_BASE_URL,
        theme,
        starterSet,
    });
    bag.on('close-requested', () => show(false));
    bag.on('unauthorized', ({ message }) => new Notice(`Dice+: ${message}`));
    let signInNotice: Notice | null = null;
    bag.on('sign-in-state', ({ waiting }) => {
        signInNotice?.hide();
        signInNotice = waiting ? new Notice('Finish signing in on the Patreon page in your browser. Dice+ picks it up on its own.', 0) : null;
    });

    return {
        bag,
        open: () => show(true),
        close: () => show(false),
        isOpen: () => shown,
        setTheme(next) {
            void bag.setTheme(next).catch(() => {});
        },
        destroy() {
            window.removeEventListener('keydown', onKey, true);
            signInNotice?.hide();
            bag.destroy();
            backdrop.remove();
            panel.remove();
        },
    };
}
