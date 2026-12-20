<p align="center"><img src="media/logo.png" alt="Dice+" width="160"></p>

# Dice+ for Obsidian

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/MissingLinkDev/obsidian-dice-plus/HEAD/assets/compatible-with-atlas-vtt-dark.svg">
    <img src="https://raw.githubusercontent.com/MissingLinkDev/obsidian-dice-plus/HEAD/assets/compatible-with-atlas-vtt-light.svg" alt="Compatible with Atlas VTT" width="188" height="28">
  </picture>
</p>

Dice+ is a community extension. It is not made, endorsed or supported by Atlas VTT or Atlas Online. For help with Dice+, [open an issue](https://github.com/MissingLinkDev/obsidian-dice-plus/issues).

3D physics dice in your notes. Click dice notation to roll it on a tray that drops across your workspace, use the dice controls in the sidebar, bring your Dice+ bag, and roll together in shared Rooms with players on Owlbear Rodeo or the web.

Dice+ is a dice roller for tabletop games: [dice-plus.missinglinkdev.com](https://dice-plus.missinglinkdev.com).

## Features

- **Roll Chips**: notation in your notes (`2d6+3`, `1d20+5`, `Stealth +7`) turns into a chip. Click it to roll, right-click to open it in the controls first. Works in Reading view and Live Preview, and skips code, links and frontmatter.
- **Inline code**: `` `dice: 1d20+2` `` is always a chip, even with notation finding turned off. Give it its own text in brackets: `` `dice: [Attack] 1d20+8` `` shows a chip that says "Attack" and rolls 1d20+8. The text is only the button's; add `# Longsword` to the notation for a label on the result.
- **Rolls that stay in the note**: `` `dice-mod: 4d6kh3` `` rolls once and keeps the result in the note as `` `dice-mod: 4d6kh3 = 14` ``, shown as the total. Click it to reroll, reset it to the unrolled chip, or keep the number as plain text. Its own text works here too: `` `dice-mod: [Strength] 4d6kh3` ``.
- **Roll lists**: a `dice-plus` code block turns each line into a chip, with an optional label:

  ````
  ```dice-plus
  Longsword: 1d8+3
  Sneak Attack: 3d6
  ```
  ````

- **Controls**: a sidebar with a tile for each die in your bag, advantage and disadvantage, a modifier, a notation field, and your recent rolls (how many is a setting, up to 100; the Dice Bag keeps its own history).
- **Roll log**: turn on *Log rolls to a note* in settings to add every roll, yours or everyone's in a Room, to the end of a note. The note's path can hold a date, like the default `Dice+/Roll log {{date:YYYY-MM-DD}}.md`, for a new note each day. Each roll is one line (time, who, label, notation, dice and total), shown as a small card.
- **Dice Bag**: your Dice+ dice, materials and roll stats. Sign in with Patreon to use your premium dice and keep your bag backed up. The first time a new bag opens, it asks which game you play and fills itself with that game's dice; set *Starter set* to *Polyhedral* in settings to skip the question.
- **Rooms**: host a Room or join one with its Room Code to see each other's dice, including players on Owlbear Rodeo and the Dice+ website.
- **Discord**: with Premium, rolls to Everyone post to a Discord channel through its webhook. Paste the webhook URL under **Discord webhook** in settings. Rolling alone, your own rolls post; in a Room you host, everyone's do, while you're there. A Room has one webhook: when you join someone else's Room, theirs is used (or, in an Owlbear Rodeo table's Room, the GM's) and yours is not.
- **Bare bonuses**: a lone `+5` rolls as your Base Roll plus 5 (`1d20+5` by default; change it in settings). Every bonus becomes a chip, even `+2 AC`, so none is missed; signs inside numbers (`2.0+1`, phone numbers) stay text.
- **Stat blocks**: rolls from a creature's stat block are made in its name, so the table sees "Assassin · *you*" and the ability ("Shortsword · Attack"). This covers [Atlas VTT](https://github.com/ByteMirror/obsidian-atlas-vtt) and [Fantasy Statblocks](https://github.com/javalent/fantasy-statblocks) blocks, whose own dice then roll on Dice+ (Alt/Option-click still uses theirs; Atlas's hit points stay Atlas's), and every chip in a note with `statblock: true` in its properties, named by its `name` or else the note's. Right-click shows "As Assassin" in the controls; clear it to roll as yourself. To always roll as yourself, turn off **Roll as the creature** in the plugin settings under Roll Chips; stat block dice still roll on Dice+ and keep their ability labels.

### Clicking chips

| | |
|---|---|
| Click | Roll |
| Right-click | Put it in the controls to change it first |
| Shift-click | Add it to the last roll in the controls: `2d8+5 #Slashing + 1d10 #Poison` |
| Ctrl-click (Cmd-click on a Mac) | Add it to the controls as another roll: `1d20+9, 2d8+5`. The same chip again rolls it 2, 3… times: `3#1d20+9` |
| Alt-click (Option-click on a Mac) | On Atlas VTT and Dice Roller dice, use their own roll |

Shift and Ctrl open the controls and build the roll in the notation field; press **Roll** to send it all at once. Shift and Ctrl together count as Shift. In Atlas VTT's token and link popups, which Ctrl/Cmd holds open, Ctrl/Cmd-click rolls straight away.

A chip takes its label from the words around it: `(2d8 + 5) Slashing damage` rolls as `2d8+5 #Slashing`, `Intelligence +9` as `1d20+9 #Intelligence`, and `Saving Throws Dex +5` as `#Dex Save`. A label the chip already has wins. In a stat block each roll keeps one short label: damage and healing dice their type (`Piercing`, `Poison`), a skill or save its own name (`Stealth`, `Dex Save`), and an attack the ability's name (`Venomfang Bite`).

The **Times** stepper beside the modifier rolls each roll that many times by writing a repeat in the field: `1d20+9` at ×2 becomes `2#1d20+9`, and `1d20+9, 2d8+5` becomes `2#1d20+9, 2#2d8+5`. Back to ×1 takes the repeats away. The **i** button beside Roll shows a short version of this.

### Keeping text from becoming a chip

Only notation Dice+ finds on its own is skipped; `dice:`, `dice-mod:` and `dice-plus` blocks always roll. With [Atlas VTT](https://github.com/ByteMirror/obsidian-atlas-vtt) on, its own dice links still show in escaped text and roll on Atlas, not Dice+.

- **One roll**: put a backslash before it: `Stealth \+5`, `\2d6`. Before `+` or `-` the backslash is Markdown's own escape and doesn't show; before a number it does, so wrap those in backticks instead (`` `2d6` ``) if you'd rather not see it. In Reading view, a roll written both with and without a backslash in the same paragraph stays a chip in both places.
- **A section**: put these comments on their own lines around it. Obsidian hides comments, so nothing shows; leave out the closing one to turn chips off to the end of the note.

  ```
  %% dice-plus: off %%
  Call 555-0100 +1 ext. 4
  %% dice-plus: on %%
  ```

- **A whole note**: add the property `dice-plus: false`. The roll log's notes get it automatically.

Dice+ supports the full Dice+ notation: keep and drop, exploding, rerolls, dice pools, Fudge dice, table rolls and more. See the [notation guide](https://dice-plus.missinglinkdev.com/learn-more).

## Commands

- Open controls
- Open Dice Bag
- Roll last notation again
- Host a Room, Join a Room, Leave the Room
- Insert last result at cursor

## For other plugins and scripts

```js
const dice = app.plugins.plugins['dice-plus']?.api;
const result = await dice.roll('2d20kh1+5'); // resolves once the dice settle
const total = await dice.rollTotal('3d6');
dice.openControls('1d8+3');
```

Workspace events: `dice-plus:api-ready` (with the api), `dice-plus:result` (every finished roll you can see) and `dice-plus:api-unload`.

## Network use and accounts

Dice+ draws its dice tray and Dice Bag from `dice-plus.missinglinkdev.com`, so it needs an internet connection:

- The tray and the bag are pages from that site, embedded in Obsidian. Your dice bag, settings and roll history live in that embedded page's storage on your computer.
- Rooms connect to the Dice+ relay at `relay.dice-plus.missinglinkdev.com` while you are in one. Your name, color and rolls are shared with the players in that Room.
- A Patreon account is optional. Signing in opens Patreon in your browser. Signed in, your bag is backed up to Dice+, and for patrons your roll history and stats too.
- Nothing in your notes is sent anywhere. Only the notation you roll leaves the plugin.
- The roll log, when you turn it on, writes only to the note you choose in your vault. The panel's recent rolls are saved in the plugin's folder.
- With a Discord webhook set, rolls to Everyone are posted to that Discord webhook (`discord.com`): who rolled, the result and the notation. Nothing is posted without one. The webhook URL is saved in the plugin's settings in your vault (`data.json`), so anyone with a copy of your vault can post to that channel. Others in a Room learn only that it has a webhook, never its address.
- The clipboard is used only when you click a copy button for a Room Code or passcode in settings, to put it there. Dice+ never reads the clipboard.


## Building

```sh
npm install
npm run build                              # dist/main.js, manifest.json, styles.css
OBSIDIAN_VAULT=/path/to/vault npm run build  # also installs it into that vault
npm test                                   # notation finding, dice-mod and the controls' notation edits
npm run lint                               # the rules Obsidian's review runs
```

## License

MIT. The Dice+ tray, bag and dice are served by Dice+ through [`@dice-plus/sdk`](https://www.npmjs.com/package/@dice-plus/sdk) and are not part of this repository.
