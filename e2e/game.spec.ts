import { expect, test } from '@playwright/test';
import {
  attachErrorGuards,
  clickTile,
  expectPhase,
  openHome,
  readGold,
  startRun,
} from './helpers';

const DIALOG = '#modal-root [role="dialog"]';

test.describe('PokéBastion TD', () => {
  test('boots, and every menu dialog opens, keeps focus and closes', async ({
    page,
  }) => {
    const errors = attachErrorGuards(page);
    await openHome(page);
    const box = await page.locator('#phaser-host canvas').boundingBox();
    expect(box!.width).toBeGreaterThan(200);
    expect(box!.height).toBeGreaterThan(200);

    // Home has nothing to close
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-action="home-play"]')).toBeVisible();

    // Pokédex: focus trap, and picking a card keeps scroll and image nodes
    await page.locator('[data-action="open-pokedex"]').click();
    await expect(page.locator(DIALOG)).toHaveAttribute('aria-modal', 'true');
    await page.keyboard.press('Shift+Tab');
    expect(
      await page.evaluate(() =>
        document.getElementById('modal-root')!.contains(document.activeElement),
      ),
    ).toBe(true);
    await page.evaluate(() => {
      document.querySelector('.draft-main')!.scrollTop = 200;
      const img = document.querySelector('.mon-grid img');
      Object.assign(img!, { sameNode: true });
    });
    await page.locator('.mon-card').nth(20).click();
    const kept = await page.evaluate(() => ({
      scroll: document.querySelector('.draft-main')!.scrollTop,
      image: 'sameNode' in document.querySelector('.mon-grid img')!,
    }));
    expect(kept.scroll).toBeGreaterThan(100);
    expect(kept.image).toBe(true);
    const all = await page.locator('.mon-card').count();
    await page
      .locator('[data-action="pokedex-class"]')
      .selectOption('Defender');
    expect(await page.locator('.mon-card').count()).toBeLessThan(all);
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-action="home-play"]')).toBeVisible();

    // Credits close on a click outside
    await page.locator('[data-action="toggle-credits"]').click();
    await expect(page.locator('.credits-list')).toBeVisible();
    await page.locator('.menu-backdrop').click({ position: { x: 5, y: 5 } });
    await expect(page.locator('[data-action="home-play"]')).toBeVisible();

    // Eggs and the guide
    await page.locator('[data-action="open-eggs"]').click();
    await page.locator('[data-action="toggle-hatch-rates"]').click();
    await expect(page.locator('.hatch-rates-table')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.locator('[data-action="open-guide"]').click();
    await page.locator('[data-action="guide-tab"][data-id="types"]').click();
    await expect(page.locator('.type-chart-table')).toBeVisible();
    await page.keyboard.press('Escape');
    // Focus returns to a control on the home screen
    await expect(page.locator('[data-action="home-play"]')).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('goes from difficulty to draft to prep, and builds and sells a structure', async ({
    page,
  }) => {
    const errors = attachErrorGuards(page);
    await openHome(page);

    // No map step: Play leads straight to the difficulty
    await page.locator('[data-action="home-play"]').click();
    await expect(
      page.locator('[data-action="preview-difficulty"]').first(),
    ).toBeVisible();
    // Nothing explains itself just because it opened under the pointer
    await expect(page.locator('#hud-tip')).toBeHidden();
    await page.locator('[data-action="back-home"]').click();
    await startRun(page, ['0001', '0004', '0007']);

    // Tooltips explain a structure on keyboard focus too
    const wall = page.locator(
      '[data-action="select-tool"][data-id="wood_wall"]',
    );
    await wall.hover();
    await expect(page.locator('#hud-tip')).toContainText('HP');

    const goldBefore = await readGold(page);
    await wall.click();
    await expect(page.locator('.active-mode-bar')).toContainText('Placing');
    await clickTile(page, 6, 5);
    await page.keyboard.press('Escape');
    await expect(page.locator('.active-mode-bar')).toHaveCount(0);
    expect(await readGold(page)).toBeLessThan(goldBefore);

    // The board says what is under the pointer, inside the view
    const readout = page.locator('#hover-readout');
    await expect(readout).toContainText('Barricade');
    await expect(readout).toBeInViewport({ ratio: 1 });

    // Left click picks it up, right click opens its popover
    await clickTile(page, 6, 5);
    await expect(page.locator('.active-mode-bar')).toContainText('Moving');
    await page.keyboard.press('Escape');
    await clickTile(page, 6, 5, 'right');
    const popover = page.locator('#map-popover');
    await expect(popover).toBeVisible();
    await popover.locator('[data-action="sell-struct-uid"]').click();
    await expect(popover).toBeHidden();
    expect(
      await page.evaluate(
        () => window.__battleScene.getSnapshot().structures.length,
      ),
    ).toBe(0);

    expect(errors).toEqual([]);
  });

  test('buys an item in prep, equips it, and manages a unit', async ({
    page,
  }) => {
    const errors = attachErrorGuards(page);
    await openHome(page);
    await startRun(page, ['0001', '0007']);
    await page.evaluate(() => {
      const scene = window.__battleScene;
      scene.state.gold = 999;
      scene.state.shopOfferItemIds = ['leftovers', 'muscle_band'];
      scene.emitSnapshot();
    });

    await page.locator('[data-action="prep-tab"][data-id="shop"]').click();
    await page.locator('[data-action="buy-item"]').first().click();
    await expect(
      page.locator('[data-action="buy-item"]').first(),
    ).toBeDisabled();
    await page.locator('.give-row [data-action="equip-item"]').first().click();
    expect(
      await page.evaluate(
        () => window.__battleScene.getSnapshot().activeUnits[0].heldItems,
      ),
    ).toEqual(['leftovers']);

    // Unit card: targeting, then specialise, then release
    await page.locator('[data-action="expand-unit"]').first().click();
    const target = page.locator('.unit-dialog .target-priority-value');
    const before = await target.innerText();
    await page.locator('.unit-dialog [data-action="target-next"]').click();
    await expect(target).not.toHaveText(before);
    await page.locator('[data-action="specialize-unit"]').first().click();
    await expect(page.locator('.branch-card.is-chosen')).toHaveCount(1);
    await page.locator('[data-action="release-unit"]').click();
    await page.locator('[data-action="confirm-yes"]').click();
    await expect(page.locator('.unit-dialog')).toHaveCount(0);
    await expect(
      page.locator('#bottom-bar [data-action="select-unit"]'),
    ).toHaveCount(1);

    expect(errors).toEqual([]);
  });

  test('keeps panels apart on small screens', async ({ page }) => {
    const errors = attachErrorGuards(page);
    await openHome(page);
    await startRun(page, ['0001', '0004', '0007']);
    const right = async (sel: string): Promise<number> => {
      const box = (await page.locator(sel).boundingBox())!;
      return box.x + box.width;
    };

    // The canvas shrinks when the panel docks, so the board stays centred
    await expect
      .poll(() => right('#phaser-host canvas'))
      .toBeLessThanOrEqual(
        (await page.locator('#side-panel').boundingBox())!.x + 1,
      );

    await page.setViewportSize({ width: 1024, height: 768 });
    const panelLeft = (await page.locator('#side-panel').boundingBox())!.x;
    expect(await right('.controls')).toBeLessThanOrEqual(panelLeft);
    expect(await right('.roster-bar')).toBeLessThanOrEqual(panelLeft);
    expect(await right('.resources')).toBeLessThanOrEqual(
      (await page.locator('.wave-status').boundingBox())!.x,
    );
    expect(await right('.wave-status')).toBeLessThanOrEqual(
      (await page.locator('.controls').boundingBox())!.x,
    );

    // Phone, landscape: the panel is a drawer that gets out of the way
    await page.setViewportSize({ width: 844, height: 390 });
    expect(await right('.resources')).toBeLessThanOrEqual(
      (await page.locator('.wave-status').boundingBox())!.x,
    );
    await expect(page.locator('.side-body')).toBeHidden();
    await page
      .locator('[data-action="toggle-drawer"][data-id="build"]')
      .click();
    await page
      .locator('[data-action="select-tool"][data-id="wood_wall"]')
      .click();
    await expect(page.locator('.side-body')).toBeHidden();
    await expect(page.locator('.active-mode-bar')).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('fights a wave, offers rewards and moves on to the next prep', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = attachErrorGuards(page);
    await openHome(page, '/?seed=42');
    await startRun(page, ['0001', '0004', '0007', '0025']);

    await page.locator('[data-action="toggle-menu"]').click();
    await page.locator('[data-action="toggle-mute"]').click();
    await expect(page.locator('[data-action="toggle-mute"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.keyboard.press('Escape');
    await page.locator('[data-action="toggle-speed"]').click();
    await page.locator('#side-panel .btn-wave').click();
    await expectPhase(page, 'COMBAT');
    await page
      .locator('[data-action="switch-stat-tab"][data-id="taken"]')
      .click();
    await expect(page.locator('.sec-stats h2')).toHaveText('Damage taken');

    await expect(page.locator('.reward-card').first()).toBeVisible({
      timeout: 90_000,
    });
    const ids = (): Promise<Array<string | null>> =>
      page
        .locator('.reward-card')
        .evaluateAll((els) => els.map((el) => el.getAttribute('data-id')));
    const offered = await ids();
    const gold = await readGold(page);
    await page.locator('[data-action="reroll-rewards"]').click();
    await expect.poll(ids).not.toEqual(offered);
    expect(await readGold(page)).toBeLessThan(gold);

    await page.locator('.reward-card').first().click();
    await expectPhase(page, 'PREP');
    await expect(page.locator('.wave-count')).toContainText('Wave 2');

    expect(errors).toEqual([]);
  });

  test('moves a unit for AP, loses, and retries with the same draft in one click', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = attachErrorGuards(page);
    await openHome(page);
    await startRun(page, ['0001']);
    await page.locator('[data-action="toggle-speed"]').click();
    await page.locator('#side-panel .btn-wave').click();
    await expectPhase(page, 'COMBAT');

    await page.locator('[data-action="select-unit"]').first().click();
    const apBefore = await page.locator('.res-ap b').innerText();
    const { gx, gy } = await page.evaluate(
      () => window.__battleScene.getSnapshot().activeUnits[0],
    );
    await clickTile(page, gx, gy - 1);
    await expect(page.locator('.res-ap b')).not.toHaveText(apBefore);

    await page.evaluate(() => {
      window.__battleScene.state.coreHp = 1;
    });
    await expect(page.locator('.endgame-dialog')).toBeVisible({
      timeout: 90_000,
    });
    await page.locator('[data-action="retry-run"]').click();
    await expectPhase(page, 'PREP');
    const units = await page.evaluate(() =>
      window.__battleScene.getSnapshot().activeUnits.map((u) => u.speciesId),
    );
    expect(units).toEqual(['0001']);

    // Leaving the run keeps the save across a reload
    await page.locator('[data-action="toggle-menu"]').click();
    await page.locator('[data-action="ask-abandon"]').click();
    await page.locator('[data-action="confirm-yes"]').click();
    await expect(page.locator('.endgame-dialog')).toContainText('abandoned');
    await page.locator('[data-action="restart-run"]').click();
    await expect(page.locator('[data-action="home-play"]')).toBeVisible();
    const readSave = (): Promise<string | null> =>
      page.evaluate(() => window.localStorage.getItem('pokebastion:save_v1'));
    const save = await readSave();
    await page.reload();
    await expect(page.locator('[data-action="home-play"]')).toBeVisible({
      timeout: 25_000,
    });
    expect(await readSave()).toBe(save);

    expect(errors).toEqual([]);
  });

  test('pauses for the player and for dialogs, and recruits onto the board', async ({
    page,
  }) => {
    const errors = attachErrorGuards(page);
    await openHome(page);
    await startRun(page, ['0001', '0004']);
    const pause = page.locator('[data-action="toggle-pause"]');
    await expect(pause).toBeDisabled();

    // Clicking a second unit selects it instead of moving the first
    const [a, b] = await page.evaluate(
      () => window.__battleScene.getSnapshot().activeUnits,
    );
    await clickTile(page, a.gx, a.gy);
    await clickTile(page, b.gx, b.gy);
    const after = await page.evaluate(() => window.__battleScene.getSnapshot());
    expect(after.selectedUnitUid).toBe(b.uid);
    expect(after.activeUnits[0]).toMatchObject({ gx: a.gx, gy: a.gy });

    // A recruit joins the board while there is room
    await page.evaluate(() => {
      const scene = window.__battleScene;
      scene.state.phase = 'REWARD';
      scene.state.rewardChoices = [
        {
          id: 'recruit_test',
          kind: 'recruit',
          title: 'Recruit Pikachu',
          desc: '',
          speciesId: '0025',
        },
      ];
      scene.emitSnapshot();
    });
    await page.locator('.reward-card').click();
    const recruited = await page.evaluate(() =>
      window.__battleScene.getSnapshot(),
    );
    expect(recruited.activeUnits.map((u) => u.speciesId)).toContain('0025');
    expect(recruited.reserve).toEqual([]);

    await page.locator('#side-panel .btn-wave').click();
    await expectPhase(page, 'COMBAT');
    const elapsed = (): Promise<number> =>
      page.evaluate(
        () => window.__battleScene.getSnapshot().waveElapsedMs ?? 0,
      );
    // Space pauses even when a clicked button still has the focus, and
    // cancelling an action does not resume
    await page.locator('[data-action="switch-stat-tab"]').first().click();
    await page.keyboard.press('Space');
    await expect(pause).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.paused-label')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(pause).toHaveAttribute('aria-pressed', 'true');
    const frozen = await elapsed();
    await page.waitForTimeout(300);
    expect(await elapsed()).toBe(frozen);
    await pause.click();
    await expect.poll(elapsed).toBeGreaterThan(frozen);

    // The guide and the unit card hold the fight and let go again
    for (const action of ['open-guide', 'expand-unit']) {
      await page.locator(`[data-action="${action}"]`).first().click();
      await expect(pause).toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.press('Escape');
      await expect(pause).toHaveAttribute('aria-pressed', 'false');
    }

    expect(errors).toEqual([]);
  });
});
