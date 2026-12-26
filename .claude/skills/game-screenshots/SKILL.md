---
name: game-screenshots
description: Take before and after screenshots of PokéBastion on a desktop and a phone screen. Use when changing anything the player sees (src/ui, styles, index.html, scenes, card text), when asked what the game looks like, or to refresh the pictures in docs/screenshots.
---

# Game screenshots

```bash
npm run build && node scripts/screenshots.mjs OUT_DIR          # both screens
npm run build && node scripts/screenshots.mjs OUT_DIR phone    # or: desktop
```

It starts its own server, plays a seeded run and saves `desktop-*.png` and `phone-*.png`: home, Pokédex, draft, preparation, a staged wave 7, and combat, plus the selected Pokémon on desktop and the build drawer and menu on the phone. It exits with an error if the page logs one.

## Before and after

1. **Before** you edit, build and save to `OUT_DIR/before`. If you already edited, make the old version in a separate worktree (`git worktree add`); do not stash or reset the user's changes.
2. Make the change, build, and save to `OUT_DIR/after`.
3. Open the pairs and look at them. Check for text that is cut off or overlaps, controls outside the screen, and hard-to-read contrast, on the phone above all.
4. Show the pairs that changed in your final message or the PR.

Write to a temporary folder, not the repo.

- **Always check that the build passed.** After a failed build the script shows the old `dist/`.
- Two sets show the same situation but are never equal to the pixel: the board is animated, and combat depends on frame timing. Compare them by eye.

## Other views

For a view the script does not show, write a short Playwright script outside the repo, starting from `capture` in `scripts/screenshots.mjs`. Add it to the script only if later changes will need it too.

- Buttons are found by `data-action` and `data-id`; the handlers are listed in `src/ui/HudOverlay.ts`.
- `window.__battleScene` gives access to the running game. After changing `state` directly, call `emitSnapshot()`.
- Add `?seed=N` to the address to get the same run every time.
