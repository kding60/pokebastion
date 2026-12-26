---
name: asset-loading
description: Add or change images, sprites, sounds or music in PokéBastion without making the game slower to load. Use when adding files to public/assets, changing what BootScene or BattleScene loads, running scripts/sync-assets.mjs, when `npm run check:assets` or `e2e/loading.spec.ts` fails, or when the game loads slowly.
---

# Assets and load time

Players download the files in `public/assets/` as they are. Two rules keep the game quick to open:

1. The home screen waits only for what it cannot appear without.
2. Every file is compressed before it is committed.

## Add or change files

1. Put the file in the right folder of `public/assets/`.
   - **Pictures and sprites:** PNG. JPEG at quality 80 for large paintings.
   - **Sounds:** `ffmpeg -i in.wav -c:a libvorbis -q:a 5 out.ogg`
   - **Music:** `ffmpeg -i in.wav -c:a libvorbis -q:a 2 out.ogg`. Keep the length exactly, because it loops.
   - Always encode from the original. Encoding an Ogg file again costs quality.
2. Run `npm run check:assets -- --fix`. It compresses PNGs without changing a pixel, and lists files that are still too big.
3. Delete the files that the new ones replace.

`scripts/sync-assets.mjs` writes uncompressed files, so run step 2 after it too.

## Choose when it loads

| What                           | Where                                        | When                                    |
| ------------------------------ | -------------------------------------------- | --------------------------------------- |
| Needed to draw the empty board | `BootScene.preload`                          | before the home screen                  |
| Pokémon and enemy sprites      | nothing to do: `ensureSpeciesSpritesLoaded`  | team and next two waves, then on demand |
| Combat effects                 | the VFX manifest, read by `loadVfx`          | behind the menus                        |
| Short sounds                   | `SFX_ASSETS`                                 | behind the menus                        |
| Music                          | `BGM_ASSETS`                                 | last, and not while muted               |
| Pictures in the HUD            | `<img>`, with `loading="lazy"` in long lists | when shown                              |

- Do not add to `BootScene` unless the home screen fails without it.
- Anything loaded later can be missing for a while. Check `textures.exists`, `anims.exists` or `cache.audio.exists` before use, and show or play nothing until it is there.
- Do not wait for the loader's `complete` event for one file: it fires after the whole queue, music included. Use `ensureSpeciesSpritesLoaded` or `filecomplete-<type>-<key>`.

## Check

```bash
npm run check:assets                          # formats, compression and size of each file
npm run build && npm run check:bundle         # size of the code
npx playwright test e2e/loading.spec.ts       # what the home screen waits for, in kB
```

CI runs all of them. If a limit fails, make the file smaller or load it later. Raise the limit only when neither works, and say why in the PR.
