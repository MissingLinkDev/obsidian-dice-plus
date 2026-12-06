// The result popup on the Obsidian Plugin's tray overlay: each roll as the
// compact card (who rolled, the notation, the total) at the top of the
// workspace for a few seconds, kept up while the pointer is on it. Clicking
// it opens the panel, where the full card waits. Called by main.ts.
// CONTEXT.md: Roll Presentation.
import type { RollResultEvent } from '@dice-plus/sdk';
import { renderResultToast, type ResultActions } from './resultView';

/** How long a result stays up */
const SHOW_MS = 6000;

export interface ResultPopup {
    show(event: RollResultEvent): void;
    destroy(): void;
}

/** Mounts the popup in its own layer over the tray, click-through except the row itself. */
export function startResultPopup(onOpen: () => void, actions: () => ResultActions): ResultPopup {
    const host = document.body.querySelector<HTMLElement>('.app-container') ?? document.body;
    const layer = host.createDiv({ cls: 'dice-plus-result-layer' });
    let timer = 0;
    let hovered = false;

    const hide = () => {
        window.clearTimeout(timer);
        layer.empty();
    };
    const wait = () => {
        window.clearTimeout(timer);
        if (!hovered) timer = window.setTimeout(hide, SHOW_MS);
    };

    return {
        show({ result }) {
            if (!result.showResults) return;
            hide();
            hovered = false;
            const row = renderResultToast(layer, result, actions());
            row.addClass('dice-plus-result-popup');
            row.addEventListener('mouseenter', () => { hovered = true; window.clearTimeout(timer); });
            row.addEventListener('mouseleave', () => { hovered = false; wait(); });
            row.addEventListener('click', () => {
                hide();
                onOpen();
            });
            wait();
        },
        destroy() {
            window.clearTimeout(timer);
            layer.remove();
        },
    };
}
