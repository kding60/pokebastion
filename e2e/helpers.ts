import { expect, type Page } from '@playwright/test';

interface SceneProbe {
  /** The live run. Set up a situation here, then `emitSnapshot`. */
  state: {
    coreHp: number;
    gold: number;
    phase: string;
    shopOfferItemIds: string[];
    rewardChoices: unknown[];
  };
  emitSnapshot(): void;
  getTileScreenPosition(
    gx: number,
    gy: number,
  ): { screenX: number; screenY: number };
  getSnapshot(): {
    phase: string;
    gold: number;
    paused: boolean;
    waveElapsedMs?: number;
    selectedUnitUid: string | null;
    draftIds: string[];
    reserve: Array<{ uid: string; speciesId: string }>;
    activeUnits: Array<{
      uid: string;
      speciesId: string;
      gx: number;
      gy: number;
      heldItems: string[];
    }>;
    structures: Array<{ gx: number; gy: number }>;
  };
}

declare global {
  interface Window {
    __battleScene: SceneProbe;
  }
}

/** Boot preloads every sprite, which takes a while on CI. */
const BOOT_TIMEOUT = 25_000;

export function attachErrorGuards(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  return errors;
}

export async function openHome(page: Page, path = '/'): Promise<void> {
  await page.goto(path);
  await expect(page.locator('[data-action="home-play"]')).toBeVisible({
    timeout: BOOT_TIMEOUT,
  });
}

export async function expectPhase(page: Page, phase: string): Promise<void> {
  await expect(page.locator('#app')).toHaveAttribute('data-phase', phase);
}

/** Home → difficulty → draft exactly `speciesIds` → prep. */
export async function startRun(
  page: Page,
  speciesIds: string[],
): Promise<void> {
  await page.locator('[data-action="home-play"]').click();
  await page.locator('[data-action="confirm-difficulty"]').click();
  await expectPhase(page, 'DRAFT');

  const clear = page.locator('[data-action="clear-draft"]');
  if (await clear.isEnabled()) await clear.click();
  await expect(page.locator('[data-action="confirm-draft"]')).toBeDisabled();
  for (const id of speciesIds) {
    await page
      .locator(`.mon-card[data-action="toggle-draft-card"][data-id="${id}"]`)
      .click();
  }
  await page.locator('[data-action="confirm-draft"]').click();
  await expectPhase(page, 'PREP');
  // The board is fitted into the free space a few frames after the HUD shows.
  await page.waitForTimeout(300);
}

export async function clickTile(
  page: Page,
  gx: number,
  gy: number,
  button: 'left' | 'right' = 'left',
): Promise<void> {
  const { screenX, screenY } = await page.evaluate(
    ([x, y]) => window.__battleScene.getTileScreenPosition(x, y),
    [gx, gy],
  );
  await page.mouse.click(screenX, screenY, { button });
}

export function readGold(page: Page): Promise<number> {
  return page.evaluate(() => window.__battleScene.getSnapshot().gold);
}
