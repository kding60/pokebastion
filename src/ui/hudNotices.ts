import { BOSS_SPECS } from '../data/bosses';
import { ENEMY_SPECIES } from '../data/pokemon';
import type { BossSpec, GameSnapshot } from '../types';
import { patchHtml } from './domPatch';
import { renderModeBarHtml } from './hudModeBar';
import { renderBossText } from './hudTips';
import {
  escapeHtml,
  renderPokeIcon,
  renderSpeciesTypeBadges,
} from './hudShared';
import { classifyStatus, deriveAlerts, type Notice } from './notices';
import { getEnemyTraits, getRunWaves } from './waveIntel';

const TOAST_MS = 3600;
const INTRO_MS = 3500;
/** A boss card has a mechanic and its counter to read. */
const BOSS_INTRO_MS = 9000;
const LEAVE_MS = 250;
const MAX_TOASTS = 3;

type Timer = ReturnType<typeof setTimeout>;

interface ShownToast {
  el: HTMLElement;
  count: number;
  timer: Timer;
}

/**
 * The stack above the board: what the next click does, a card for each new
 * kind of enemy, and short messages the player should not miss.
 */
export class HudNotices {
  private readonly paused = document.createElement('p');
  private readonly modeBar = document.createElement('div');
  private readonly intro = document.createElement('div');
  private readonly toasts = document.createElement('div');
  private readonly timers = new Set<Timer>();
  private introQueue: string[] = [];
  private introActive: string | null = null;
  private lastStatus = '';
  private snap: GameSnapshot | null = null;
  private readonly shown = new Map<string, ShownToast>();

  constructor(private readonly root: HTMLElement) {
    this.paused.className = 'paused-label';
    this.paused.textContent = 'Paused';
    this.paused.hidden = true;
    this.modeBar.className = 'mode-bar-slot';
    this.intro.className = 'enemy-intro-banner';
    this.intro.setAttribute('aria-live', 'polite');
    this.toasts.className = 'toasts';
    this.toasts.setAttribute('role', 'status');
    root.replaceChildren(this.paused, this.modeBar, this.intro, this.toasts);
  }

  public destroy(): void {
    this.reset();
    this.root.replaceChildren();
  }

  /** Drops everything that belongs to the previous run. */
  public reset(): void {
    this.timers.forEach(clearTimeout);
    this.timers.clear();
    this.introQueue = [];
    this.introActive = null;
    this.intro.replaceChildren();
    this.clearToasts();
  }

  public update(prev: GameSnapshot | null, next: GameSnapshot): void {
    this.snap = next;
    this.paused.hidden = !(next.paused && next.phase === 'COMBAT');
    patchHtml(this.modeBar, renderModeBarHtml(next));
    // Messages about the last phase only get in the way of the next one.
    if (prev && prev.phase !== next.phase) this.clearToasts();
    for (const alert of deriveAlerts(prev, next)) this.toast(alert);
    // The count tells a repeated message from an unchanged one.
    const status = `${next.statusSeq ?? 0}:${next.statusMessage}`;
    if (status === this.lastStatus) return;
    this.lastStatus = status;
    const tone = classifyStatus(next.statusMessage);
    // The reward and end screens already say how the wave went.
    const announced =
      next.phase === 'REWARD' ||
      next.phase === 'VICTORY' ||
      next.phase === 'DEFEAT';
    if (
      tone === 'warn' ? next.phase !== 'DEFEAT' : tone === 'good' && !announced
    ) {
      this.toast({ text: next.statusMessage, tone });
    }
  }

  private clearToasts(): void {
    for (const toast of this.shown.values()) this.cancel(toast.timer);
    this.shown.clear();
    this.toasts.replaceChildren();
  }

  /** Shows a message; one that is still up counts instead of stacking. */
  public toast({ text, tone }: Notice): void {
    const same = this.shown.get(text);
    if (same) {
      same.count += 1;
      same.el.textContent = `${text} ×${same.count}`;
      this.cancel(same.timer);
      same.timer = this.leaveLater(text, same.el);
      return;
    }
    const el = document.createElement('p');
    el.className = `toast is-${tone}`;
    el.textContent = text;
    this.toasts.append(el);
    this.shown.set(text, { el, count: 1, timer: this.leaveLater(text, el) });
    for (const [oldText, old] of this.shown) {
      if (this.shown.size <= MAX_TOASTS) break;
      this.cancel(old.timer);
      old.el.remove();
      this.shown.delete(oldText);
    }
  }

  private leaveLater(text: string, el: HTMLElement): Timer {
    return this.after(TOAST_MS, () => {
      this.shown.delete(text);
      el.classList.add('is-leaving');
      this.after(LEAVE_MS, () => el.remove());
    });
  }

  public introduceEnemy(speciesId: string): void {
    if (!ENEMY_SPECIES[speciesId]) return;
    if (this.introActive === speciesId) return;
    if (this.introQueue.includes(speciesId)) return;
    this.introQueue.push(speciesId);
    if (!this.introActive) this.showNextIntro();
  }

  private showNextIntro(): void {
    this.introActive = this.introQueue.shift() ?? null;
    if (!this.introActive) {
      this.intro.replaceChildren();
      return;
    }
    const spec = ENEMY_SPECIES[this.introActive];
    const traits = getEnemyTraits(spec);
    const special = traits.filter((t) => t.id !== 'ground');
    const boss = this.getBoss(this.introActive);
    const text = (special.length ? special : traits)
      .map((t) => t.desc)
      .join(' ');
    this.intro.innerHTML = `
      <div class="enemy-intro" style="--c:${escapeHtml(spec.color)}">
        ${renderPokeIcon(spec.spriteId ?? spec.id, 'lg')}
        <div>
          <p class="enemy-intro-title">${boss ? 'Boss' : 'New enemy'}: <b>${escapeHtml(boss?.name ?? spec.name)}</b> ${renderSpeciesTypeBadges(spec.id, false)}</p>
          ${boss ? renderBossText(boss.id) : `<p>${escapeHtml(text)}</p>`}
        </div>
      </div>
    `;
    this.after(boss ? BOSS_INTRO_MS : INTRO_MS, () => this.showNextIntro());
  }

  private getBoss(speciesId: string): BossSpec | null {
    const { snap } = this;
    const def =
      snap &&
      getRunWaves(snap.selectedMapId, snap.selectedDifficulty)[snap.wave - 1];
    const boss = def?.bossId ? BOSS_SPECS[def.bossId] : null;
    return boss?.speciesId === speciesId ? boss : null;
  }

  private cancel(timer: Timer): void {
    clearTimeout(timer);
    this.timers.delete(timer);
  }

  private after(ms: number, run: () => void): Timer {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      run();
    }, ms);
    this.timers.add(timer);
    return timer;
  }
}
