import Phaser from 'phaser';

export type PmdAnim = 'Idle' | 'Walk' | 'Attack';

/** Plays a PMD sheet animation unless it is already running. */
export function playPmdLoop(
  sprite: Phaser.GameObjects.Sprite,
  spriteId: string,
  anim: 'Idle' | 'Walk',
  facingDir: number,
): void {
  const key = `anim:pmd:${spriteId}:${anim}:${facingDir}`;
  if (sprite.anims.isPlaying && sprite.anims.currentAnim?.key === key) return;
  if (sprite.scene.anims.exists(key)) sprite.play(key, true);
}

/** Plays one swing. Returns false when the sheet has no attack animation. */
export function playPmdAttack(
  sprite: Phaser.GameObjects.Sprite,
  spriteId: string,
  facingDir: number,
  onDone: () => void,
): boolean {
  const key = `anim:pmd:${spriteId}:Attack:${facingDir}`;
  if (!sprite.scene.anims.exists(key)) return false;
  sprite.off(Phaser.Animations.Events.ANIMATION_COMPLETE);
  sprite.play(key, false);
  sprite.once(Phaser.Animations.Events.ANIMATION_COMPLETE, onDone);
  return true;
}

/** Position between two simulation steps; jumps are not smoothed. */
export function interpolate(from: number, to: number, alpha: number): number {
  return Math.abs(to - from) > 40 ? to : from + (to - from) * alpha;
}
