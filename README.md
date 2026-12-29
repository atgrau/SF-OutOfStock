# Out of Stock

![Out of Stock 1.0](images/title_1.0.png)

**[Website](https://atgrau.github.io/SF-OutOfStock/)** · **[Nexus Mods](https://www.nexusmods.com/starfield/mods/19307)** · **[Download 1.0](https://github.com/atgrau/SF-OutOfStock/releases/tag/v1.0)**

Vendors rarely stock resources, and trade them at twice the price. Explore, mine and build outposts to get what you need.

**In 5 languages:** English · Español · Français · Deutsch · Italiano

## Gameplay Options

Gameplay Options > Out of Stock > Vendor Resources:

| Mode | Resources in stock | XP bonus |
|---|---|---|
| Normal | As in the base game | 0% |
| Scarce (default) | Few, and only a few units of each | 1% |
| None | None | 2% |

In every mode, resources cost twice as much and vendors pay twice as much for yours. The clinic's supply job also pays double, as it goes by the value of what it asks for.

"Resources" are raw resources and manufactured components. World loot is not changed, nor the stock and prices of food, ammo, weapons and every other item. Quark-Degenerate Tissues, which cannot be produced, stay in stock at hunters in settlements as in the base game, in every mode.

Chance of each resource to be in stock in Scarce mode:

| Rarity | Chance |
|---|---|
| Common | 48% |
| Uncommon | 25% |
| Rare | 12% |
| Exotic | 5% |
| Unique | 2% |

### Local resources

In Scarce mode, where you shop matters. On a planet, vendors stock its own minerals, gases and liquids more often, above all in settlements and outposts. The Trade Authority, ships and stations are not affected.

### Restock

Vendors change their stock the next time they restock (48 hours UT, as in the base game). Traders in settlements you have already visited keep the stock they had.

## Languages

English, Spanish, French, German and Italian. Item names stay in the language of the game, in all 9 of them.

## Installation

Download the [latest release](https://github.com/atgrau/SF-OutOfStock/releases/latest) and install it with a mod manager, or copy both files from its `Data` folder to the game's `Data` folder and enable the plugin:

- `OutOfStock.esm`
- `OutOfStock - Main.ba2`

SFSE is not needed. As with any mod not from Creations, achievements are disabled.

## Uninstallation

Remove both files. Vendors go back to normal the next time they restock.

## Compatibility

Load it after other mods that change vendor stock. If two mods change the same resource item or vendor list, the last one loaded wins. Shattered Space vendors are covered. Vendors added by Creations are covered when they use the stock lists of the base game.

## Technical overview

The plugin is generated from `Starfield.esm`, with no manual Creation Kit work:

- **Stock**: each limited entry of the vendor lists (`LVLI`) becomes two sublists, vanilla and scarce. Globals (`OOS_Vanilla_*`, `OOS_Scarce_*`) open one of them, or none. Loot lists shared with the rest of the game are not changed, nor the stock unlocked as a quest reward.
- **Local stock**: a condition of the game, "this planet has this resource", asked about the player. Many settlement traders share one container kept in a holding cell, so asking about the container would not work.
- **Prices**: come from the base value of each item (`MISC`), which drives both what vendors charge and what they pay. It is fixed in the plugin, so it does not follow the option: perks can only change prices by vendor, not by item. The names of the changed items are copied from the game's string tables in its 9 languages, so they stay translated.
- **Script**: `src/OutOfStock.psc` sets the globals when the option changes and when a save is loaded.

## Building from source

Requires Node.js and the Starfield Creation Kit (Papyrus Compiler and Archive2).

1. Edit `src\config.json`: default mode, XP bonus per mode, chance of not being in stock (0-100), amount multiplier, local stock of settlements and cities, price multiplier and days to restock (2 in the base game; keep it for a release).
2. Run `src\Build.cmd`. Run it again after a game update.

The plugin, the string tables and the BA2 are written to `output`. The base game script sources are unzipped from the Creation Kit on the first run; they are Bethesda's and are not part of this repository.

## Project structure

```
src/        Papyrus script, plugin generator, settings and build scripts
loc/        Translations: one file per language, English<TAB>translation
images/     Mod page images
docs/       Website
release/    Packaged release
```

## License

All rights reserved. Redistribution, modified versions and commercial use require the author's permission, and any permitted use must give credit. See [LICENSE](LICENSE).
