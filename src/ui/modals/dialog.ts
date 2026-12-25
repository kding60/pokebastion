/** Wraps a card in the painted full-screen menu background. */
export function onMenuBackdrop(card: string, drift = false): string {
  return `<div class="menu-backdrop"><img class="menu-backdrop-img ${drift ? 'is-drifting' : ''}" src="assets/ui/menu-bg.jpg" alt="" aria-hidden="true" />${card}</div>`;
}

/** A titled dialog with a close button, used over the menu and in a run. */
export function renderDialog(opts: {
  id: string;
  title: string;
  closeAction: string;
  body: string;
  size?: 'compact' | 'wide';
  /** Extra controls between the title and the close button. */
  actions?: string;
}): string {
  return `
    <div class="modal-card dialog ${opts.size ?? ''} ${opts.id}-dialog" data-key="${opts.id}" role="dialog" aria-modal="true" aria-labelledby="modal-title-${opts.id}" tabindex="-1">
      <header class="modal-header">
        <h1 class="modal-title" id="modal-title-${opts.id}">${opts.title}</h1>
        ${opts.actions ?? ''}
        <button type="button" class="btn btn-icon" data-action="${opts.closeAction}" aria-label="Close" title="Close (Esc)">✕</button>
      </header>
      ${opts.body}
    </div>
  `;
}
