import type { GameSnapshot } from '../types';
import { patchHtml } from './domPatch';
import { renderTip } from './hudTips';

const MARGIN = 8;
const GAP = 8;

/**
 * One floating tooltip for every element with a `data-tip` key. It follows
 * hover and keyboard focus and survives HUD re-renders by its key.
 */
export class HudTooltip {
  private readonly el: HTMLElement;
  private anchor: HTMLElement | null = null;
  /** Where the last press was, to tell a moved pointer from a moved page. */
  private press = { x: -1, y: -1 };

  constructor(private readonly getSnapshot: () => GameSnapshot | null) {
    this.el = document.createElement('div');
    this.el.id = 'hud-tip';
    this.el.setAttribute('role', 'tooltip');
    this.el.hidden = true;
    document.body.appendChild(this.el);
    document.addEventListener('pointerdown', this.onPointerDown, true);
    document.addEventListener('pointerover', this.onPointerOver);
    document.addEventListener('focusin', this.onFocusIn);
    document.addEventListener('focusout', this.onFocusOut);
    document.addEventListener('scroll', this.onScroll, true);
  }

  public destroy(): void {
    document.removeEventListener('pointerdown', this.onPointerDown, true);
    document.removeEventListener('pointerover', this.onPointerOver);
    document.removeEventListener('pointermove', this.onPointerOver);
    document.removeEventListener('focusin', this.onFocusIn);
    document.removeEventListener('focusout', this.onFocusOut);
    document.removeEventListener('scroll', this.onScroll, true);
    this.el.remove();
  }

  public hide(): void {
    this.anchor?.removeAttribute('aria-describedby');
    this.anchor = null;
    this.el.hidden = true;
  }

  /** Call after the HUD re-rendered: refreshes numbers or drops a stale tip. */
  public refresh(): void {
    if (!this.anchor) return;
    if (!this.anchor.isConnected || !this.anchor.dataset.tip) {
      this.hide();
      return;
    }
    this.show(this.anchor);
  }

  private readonly onPointerDown = (ev: PointerEvent): void => {
    this.press = { x: ev.clientX, y: ev.clientY };
  };

  private readonly onPointerOver = (ev: PointerEvent): void => {
    if (ev.pointerType === 'touch') return;
    const target = this.findAnchor(ev.target);
    if (target === this.anchor) return;
    // The click opened something under a resting pointer. Nobody pointed at
    // it, so wait for the pointer to move.
    if (target && ev.clientX === this.press.x && ev.clientY === this.press.y) {
      this.hide();
      document.addEventListener('pointermove', this.onPointerOver, {
        once: true,
      });
      return;
    }
    if (target) this.show(target);
    else this.hide();
  };

  private readonly onFocusIn = (ev: FocusEvent): void => {
    const target = this.findAnchor(ev.target);
    if (!target || target !== ev.target) return;
    // A tapped button acts at once; only keyboard focus should explain it.
    const isButton = target instanceof HTMLButtonElement;
    if (isButton && !target.matches(':focus-visible')) return;
    this.show(target);
  };

  private readonly onFocusOut = (ev: FocusEvent): void => {
    if (ev.target === this.anchor) this.hide();
  };

  private readonly onScroll = (): void => this.hide();

  private findAnchor(target: EventTarget | null): HTMLElement | null {
    return target instanceof Element
      ? target.closest<HTMLElement>('[data-tip]')
      : null;
  }

  private show(anchor: HTMLElement): void {
    const snap = this.getSnapshot();
    const html = snap ? renderTip(snap, anchor.dataset.tip ?? '') : '';
    if (!html) {
      this.hide();
      return;
    }
    if (this.anchor !== anchor) {
      this.anchor?.removeAttribute('aria-describedby');
      this.anchor = anchor;
    }
    anchor.setAttribute('aria-describedby', this.el.id);
    patchHtml(this.el, html);
    this.el.hidden = false;
    this.place(anchor);
  }

  private place(anchor: HTMLElement): void {
    const a = anchor.getBoundingClientRect();
    const width = this.el.offsetWidth;
    const height = this.el.offsetHeight;
    const side = anchor.closest('#side-panel')?.getBoundingClientRect();

    let left: number;
    let top: number;
    if (side && side.left > width + GAP + MARGIN) {
      left = side.left - width - GAP;
      top = a.top;
    } else {
      left = a.left + a.width / 2 - width / 2;
      const above = a.top - height - GAP;
      const below = a.bottom + GAP;
      const fitsBelow = below + height + MARGIN <= window.innerHeight;
      top = fitsBelow || above < MARGIN ? below : above;
    }
    const maxLeft = window.innerWidth - width - MARGIN;
    const maxTop = window.innerHeight - height - MARGIN;
    this.el.style.left = `${Math.round(Math.max(MARGIN, Math.min(left, maxLeft)))}px`;
    this.el.style.top = `${Math.round(Math.max(MARGIN, Math.min(top, maxTop)))}px`;
  }
}
