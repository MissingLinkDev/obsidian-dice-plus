// The Obsidian Plugin's first-party Access Key (ADR 0019), approved for
// app://obsidian.md. Public, not a secret: the embeds check the origin.
// CONTEXT.md: Access Key.
export const OBSIDIAN_ACCESS_KEY = 'dp_0e94a6230cb24417b1bcf85c884d8164';

/** Where the embeds come from; a dev build (build.mjs with DICE_PLUS_EMBED_BASE) can point at a local server. */
export const EMBED_BASE_URL = process.env.DICE_PLUS_EMBED_BASE || 'https://dice-plus.missinglinkdev.com';
