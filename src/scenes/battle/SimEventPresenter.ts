import {
  getSpeciesAttackSfx,
  getSpeciesUltSfx,
  type SfxPlayer,
} from '../../audio/sfx';
import { POKEMON_SPECIES } from '../../data/pokemon';
import type { HealSource, SimEvent } from '../../engine/sim';
import { REACTION_TUNING } from '../../engine/status';
import { TILE_SIZE } from '../../types';
import { GLOSSARY } from '../../ui/glossary';
import { WORLD_HEIGHT, WORLD_WIDTH } from '../../engine/sim/geometry';
import type {
  EffectivenessTier,
  PokemonElementType,
} from '../../engine/typeChart';
import type { EffectsLayer } from './EffectsLayer';
import type { EnemyViews } from './EnemyViews';
import type { UnitViews } from './UnitViews';

type BossEvent = Extract<SimEvent, { type: 'boss' }>;
type DamageEvent = Extract<SimEvent, { type: 'enemy-damaged' }>;
type ReactionEvent = Extract<SimEvent, { type: 'reaction' }>;

const CORE_SHAKE_COOLDOWN_MS = 750;
const HEAL_COLOR = '#4ade80';

/** Steady trickles would bury the numbers that matter. */
const QUIET_HEALS: readonly HealSource[] = ['regen', 'lifesteal'];

const SECONDARY_COLOR = '#cbd5e1';
const TICK_COLORS: Partial<Record<PokemonElementType, string>> = {
  Fire: GLOSSARY.burn.color,
  Poison: GLOSSARY.poison.color,
};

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
        this.presentDamage(event);
        break;
      }
      case 'enemy-missed':
        this.float(event, 24, 'MISS', '#cbd5e1');
        break;
      case 'reaction':
        this.presentReaction(event);
        break;
      case 'enemy-killed':
        sfx.play('faint', 130);
        if (event.apGained > 0) {
          this.float(event, 36, `+${event.apGained} AP`, '#38bdf8');
        }
        this.float(event, 10, `+₽${event.bounty}`, '#facc15');
        break;
      case 'unit-damaged': {
        if (event.amount <= 0) {
          this.float(event, 24, 'BLOCKED', '#7dd3fc');
          break;
        }
        const { suffix, color } = tierFloat(event.tier, '#fb7185');
        const key = `unit:${event.unitUid}`;
        const style = { color, prefix: '-', suffix };
        fx.floatNumber(key, event.x, event.y - 24, event.amount, style);
        break;
      }
      case 'unit-healed':
        if (!QUIET_HEALS.includes(event.source)) {
          const key = `heal:${event.unitUid}`;
          const style = { color: HEAL_COLOR, prefix: '+' };
          fx.floatNumber(key, event.x, event.y - 34, event.amount, style);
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
        if (event.isFree) {
          fx.callout(event.x, event.y - 40, 'FREE ULT!', '#f0abfc');
        }
        break;
      case 'ap-refunded':
        if (event.x === null || event.y === null) break;
        fx.ring(event.x, event.y, 26, 0x38bdf8);
        fx.callout(event.x, event.y - 40, `+${event.amount} AP`, '#38bdf8');
        sfx.play('ui_confirm', 120);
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
        fx.floatNumber(
          `wall:${event.structureUid}`,
          event.x,
          event.y - 20,
          event.amount,
          { color: '#fdba74', prefix: '-' },
        );
        break;
      case 'structure-mended':
        if (event.isRebuilt) {
          fx.ring(event.x, event.y, 24, 0xf0abfc);
          this.fx.callout(event.x, event.y - 24, 'REBUILT!', '#f0abfc');
          break;
        }
        fx.floatNumber(
          `mend:${event.structureUid}`,
          event.x,
          event.y - 8,
          event.amount,
          { color: HEAL_COLOR, prefix: '+', fontSize: 11 },
        );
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

  /** Direct hits get their own number; everything they set off shares one. */
  private presentDamage(event: DamageEvent): void {
    const { fx } = this;
    const { enemyUid, x, y, amount, kind, isCrit, isEmpowered } = event;
    this.enemies.flash(enemyUid);
    if (kind !== 'basic' && kind !== 'ult') {
      const color =
        (kind === 'status' && event.element && TICK_COLORS[event.element]) ||
        SECONDARY_COLOR;
      const style = { color, fontSize: 11 };
      fx.floatNumber(
        `${kind === 'status' ? kind : 'extra'}:${enemyUid}`,
        x + 14,
        y - (kind === 'status' ? 2 : 12),
        amount,
        style,
      );
      return;
    }
    const base = isEmpowered ? '#fb923c' : isCrit ? '#fde047' : '#f8fafc';
    const { suffix, color } = tierFloat(event.tier, base);
    if (isEmpowered) fx.ring(x, y, 18, 0xfde047, 260);
    fx.floatNumber(`hit:${enemyUid}`, x - 4, y - 22, amount, {
      color: isEmpowered ? base : color,
      prefix: isEmpowered ? '✦' : '',
      suffix: `${isCrit ? '!' : ''}${suffix}`,
      fontSize: isEmpowered ? 16 : 13,
    });
  }

  private presentReaction({ reaction, x, y, arcs }: ReactionEvent): void {
    const { fx, sfx } = this;
    if (reaction === 'freeze') {
      fx.ring(x, y, 20, 0xa8e6ff);
      fx.callout(x, y - 34, 'FROZEN', GLOSSARY.frozen.color);
      return;
    }
    const tiles = (radius: number): number => (radius + 0.5) * TILE_SIZE;
    switch (reaction) {
      case 'conduct':
        for (const to of arcs) {
          fx.arc(x, y, to.x, to.y);
          fx.playVfx('projectiles/lightning-bolt-impact', to.x, to.y, 0.7);
        }
        break;
      case 'combust':
        fx.ring(x, y, tiles(REACTION_TUNING.combustRadius), 0xf97316);
        fx.ring(x, y, tiles(REACTION_TUNING.combustRadius) * 0.6, 0xa855f7);
        fx.playVfx('explosions/small-explosion', x, y, 1.1);
        sfx.play('crumble', 160);
        break;
      case 'steam':
        fx.cloud(x, y, tiles(REACTION_TUNING.steamRadius));
        break;
      case 'shatter':
        fx.shards(x, y);
        fx.playVfx('impacts/rock-shatter', x, y, 1);
        fx.shake(60, 0.0012);
        sfx.play('crumble', 160);
        break;
    }
    const { name, color } = GLOSSARY[reaction];
    fx.callout(x, y - 36, `${name.toUpperCase()}!`, color);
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
