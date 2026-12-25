import { ENEMY_SPECIES } from '../data/pokemon';
import type { GameSnapshot } from '../types';
import { patchHtml } from './domPatch';
import { renderModeBarHtml } from './hudModeBar';
import {
  escapeHtml,
  renderPokeIcon,
  renderSpeciesTypeBadges,
} from './hudShared';
import { classifyStatus, deriveAlerts, type Notice } from './notices';
import { getEnemyTraits } from './waveIntel';

const TOAST_MS = 3600;
const INTRO_MS = 3500;
const LEAVE_MS = 250;
const MAX_TOASTS = 3;

/**
 * The stack above the board: what the next click does, a card for each new
 * kind of enemy, and short messages the player should not miss.
 */
export class HudNotices {
  private readonly modeBar = document.createElement('div');
  private readonly intro = document.createElement('div');
  private readonly toasts = document.createElement('div');
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private introQueue: string[] = [];
  private introActive: string | null = null;
  private lastStatus = '';

  constructor(private readonly root: HTMLElement) {
    this.modeBar.className = 'mode-bar-slot';
    this.intro.className = 'enemy-intro-banner';
    this.intro.setAttribute('aria-live', 'polite');
    this.toasts.className = 'toasts';
    this.toasts.setAttribute('role', 'status');
    root.replaceChildren(this.modeBar, this.intro, this.toasts);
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
    this.toasts.replaceChildren();
  }

  public update(prev: GameSnapshot | null, next: GameSnapshot): void {
    patchHtml(this.modeBar, renderModeBarHtml(next));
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

  public toast({ text, tone }: Notice): void {
    const el = document.createElement('p');
    el.className = `toast is-${tone}`;
    el.textContent = text;
    this.toasts.append(el);
    while (this.toasts.children.length > MAX_TOASTS) {
      this.toasts.firstElementChild?.remove();
    }
    this.after(TOAST_MS, () => {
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
    const text = (special.length ? special : traits)
      .map((t) => t.desc)
      .join(' ');
    this.intro.innerHTML = `
      <div class="enemy-intro" style="--c:${escapeHtml(spec.color)}">
        ${renderPokeIcon(spec.spriteId ?? spec.id, 'lg')}
        <div>
          <p class="enemy-intro-title">New enemy: <b>${escapeHtml(spec.name)}</b> ${renderSpeciesTypeBadges(spec.id, false)}</p>
          <p>${escapeHtml(text)}</p>
        </div>
      </div>
    `;
    this.after(INTRO_MS, () => this.showNextIntro());
  }

  private after(ms: number, run: () => void): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      run();
    }, ms);
    this.timers.add(timer);
  }
}
