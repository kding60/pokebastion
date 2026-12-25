import {
  getSpeciesAttackSfx,
  getSpeciesUltSfx,
  type SfxPlayer,
} from '../../audio/sfx';
import { POKEMON_SPECIES } from '../../data/pokemon';
import type { HealSource, SimEvent } from '../../engine/sim';
import { WORLD_HEIGHT, WORLD_WIDTH } from '../../engine/sim/geometry';
import type { EffectivenessTier } from '../../engine/typeChart';
import type { EffectsLayer } from './EffectsLayer';
import type { EnemyViews } from './EnemyViews';
import type { UnitViews } from './UnitViews';

type BossEvent = Extract<SimEvent, { type: 'boss' }>;

const CORE_SHAKE_COOLDOWN_MS = 750;
const HEAL_COLOR = '#4ade80';

/** Steady trickles would bury the numbers that matter. */
const QUIET_HEALS: readonly HealSource[] = ['regen', 'lifesteal'];

const TIER_FLOATS: Partial<
  Record<EffectivenessTier, { suffix: string; color: string }>
> = {
  extremely: { suffix: ' 2×!', color: '#facc15' },
  super: { suffix: ' 1.5×!', color: '#fbbf24' },
  not_very: { suffix: ' 0.5×', color: '#94a3b8' },
  very_ineffective: { suffix: ' 0.35×', color: '#64748b' },
};

/** Turns simulation events into animations, effects, numbers and sounds. */
export class SimEventPresenter {
  private lastCoreShakeAtMs = -CORE_SHAKE_COOLDOWN_MS;

  constructor(
    private readonly fx: EffectsLayer,
    private readonly sfx: SfxPlayer,
    private readonly units: UnitViews,
    private readonly enemies: EnemyViews,
    private readonly now: () => number,
  ) {}

  present(event: SimEvent): void {
    const { fx, sfx } = this;
    switch (event.type) {
      case 'unit-attacked':
        this.units.attack(event.unitUid);
        sfx.play(getSpeciesAttackSfx(event.speciesId), 85);
        break;
      case 'enemy-attacked':
        this.enemies.attack(event.enemyUid);
        break;
      case 'enemy-damaged': {
        this.enemies.flash(event.enemyUid);
        const base = event.isCrit ? '#fde047' : '#f8fafc';
        const { suffix, color } = tierFloat(event.tier, base);
        const mark = event.isCrit ? '!' : '';
        this.float(event, 22, `${event.amount}${mark}${suffix}`, color);
        break;
      }
      case 'enemy-killed':
        sfx.play('faint', 130);
        if (event.apGained > 0) {
          this.float(event, 36, `+${event.apGained} AP`, '#38bdf8');
        }
        this.float(event, 10, `+₽${event.bounty}`, '#facc15');
        break;
      case 'unit-damaged': {
        const { suffix, color } = tierFloat(event.tier, '#fb7185');
        this.float(event, 24, `-${event.amount}${suffix}`, color);
        break;
      }
      case 'unit-healed':
        if (!QUIET_HEALS.includes(event.source)) {
          this.float(event, 24, `+${event.amount}`, HEAL_COLOR);
        }
        break;
      case 'unit-endured':
        this.float(event, 36, 'ENDURED!', '#fde047');
        break;
      case 'unit-revived':
        this.float(event, 24, 'REVIVED!', HEAL_COLOR);
        break;
      case 'unit-moved':
        if (!event.teleported) break;
        fx.playVfx('shadow/void-implosion', event.fromX, event.fromY, 0.7);
        fx.playVfx('shadow/void-implosion', event.toX, event.toY, 0.8);
        sfx.play(getSpeciesAttackSfx(event.speciesId), 80);
        break;
      case 'unit-evolved':
        fx.playVfx('holy/holy-heal', event.x, event.y, 1.15);
        sfx.play('ui_confirm', 0);
        break;
      case 'unit-specialized':
        sfx.play('ui_confirm', 0);
        break;
      case 'ult-cast':
        this.units.attack(event.unitUid);
        fx.playVfx(
          POKEMON_SPECIES[event.speciesId].ultVfx,
          event.x,
          event.y,
          1.15,
        );
        sfx.play(getSpeciesUltSfx(event.speciesId), 100);
        break;
      case 'ult-refunded':
        this.float(event, 24, 'SNIPE REFUND!', '#fde047');
        break;
      case 'projectile-landed':
        fx.playVfx(event.impactKey, event.x, event.y, 0.85, event.rotation);
        break;
      case 'impact':
        fx.playVfx(event.vfxKey, event.x, event.y, event.scale);
        break;
      case 'structure-built':
      case 'structure-repaired':
        sfx.play('build', 60);
        break;
      case 'structure-sold':
        sfx.play('coin', 40);
        break;
      case 'structure-damaged':
        this.float(event, 20, `-${event.amount}`, '#fdba74');
        break;
      case 'structure-destroyed':
        sfx.play('crumble', 120);
        break;
      case 'barrel-exploded':
        fx.playVfx('explosions/big-explosion', event.x, event.y, 1.1);
        fx.shake(110, 0.0025);
        sfx.play('crumble', 60);
        break;
      case 'core-hit':
        this.presentCoreHit(event.amount);
        break;
      case 'wave-cleared':
        sfx.play('wave_clear', 0);
        break;
      case 'defeat':
        sfx.play('faint', 0);
        break;
      case 'boss':
        this.presentBoss(event);
        break;
      default:
        break;
    }
  }

  private presentCoreHit(amount: number): void {
    const now = this.now();
    if (now - this.lastCoreShakeAtMs >= CORE_SHAKE_COOLDOWN_MS) {
      this.lastCoreShakeAtMs = now;
      this.fx.shake(45, 0.0007);
    }
    this.fx.floatText(
      WORLD_WIDTH / 2,
      WORLD_HEIGHT / 2 - 24,
      `-${amount}`,
      '#f43f5e',
    );
  }

  private presentBoss(event: BossEvent): void {
    const { fx, sfx } = this;
    const { x, y } = event;
    switch (event.action) {
      case 'surfaced':
        fx.playVfx('explosions/big-explosion', x, y, 1.1);
        fx.shake(160, 0.003);
        sfx.play('crumble', 0);
        break;
      case 'curse_broken':
        this.float(event, 36, 'CURSE BROKEN!', '#f0abfc');
        break;
      case 'barrier_broken':
        fx.playVfx('holy/holy-heal', x, y, 1.2);
        fx.shake(110, 0.002);
        sfx.play('crumble', 0);
        this.float(event, 40, 'BARRIER DOWN!', '#f9a8d4');
        break;
      case 'cursed':
      case 'teleported':
        fx.playVfx('shadow/void-implosion', x, y, 1.1);
        break;
      default:
        break;
    }
  }

  private float(
    at: { x: number; y: number },
    rise: number,
    text: string,
    color: string,
  ): void {
    this.fx.floatText(at.x, at.y - rise, text, color);
  }
}

function tierFloat(
  tier: EffectivenessTier | undefined,
  color: string,
): { suffix: string; color: string } {
  return (tier && TIER_FLOATS[tier]) ?? { suffix: '', color };
}
