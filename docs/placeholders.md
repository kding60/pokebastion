# Placeholders & Procedural Fallbacks

The board's art is in `public/assets/themes/cel25d/`; Pokémon sprites and combat VFX come from PMDCollab SpriteCollab and PVFX Foundry. These are drawn by code instead:

1. **Connected walls:** `src/scenes/battle/wallTiles.ts` draws the three walls so that neighbors join up. Their PNGs are only used in the build menu.
2. **Ruined structures:** `BootScene.ts` draws the cracked rubble (`48×48` px).
3. **PMD Sprite Fallback:** If any PMDCollab spritesheet fails to load or is offline, `BattleScene` automatically falls back to a procedural colored pixel circle with species initials and tween hop/lunge animations.
4. **Audio / SFX:** No audio files are included in the prototype; combat feedback is purely visual (PVFX spritesheets, floating damage numbers, hit flashes).
