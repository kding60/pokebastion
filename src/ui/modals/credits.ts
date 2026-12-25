import { renderDialog } from './dialog';

export function renderCreditsModal(): string {
  return renderDialog({
    id: 'credits',
    title: 'Asset credits',
    closeAction: 'close-overlay',
    size: 'compact',
    body: `
      <div class="credits-list">
          <div class="credit-item">
            <strong>Tiles, Forest Props & Pokémon Center — Ekat's Public Tiles</strong>
            <span>Ekat's Public Tiles (Route 224, Tall Grass, Citrus Outdoors, Cold Storage)</span>
          </div>
          <div class="credit-item">
            <strong>Tile Textures — MPWSP01</strong>
            <a href="https://scarloxy.itch.io/mpwsp01" target="_blank" rel="noopener noreferrer">
              scarloxy.itch.io
            </a>
          </div>
          <div class="credit-item">
            <strong>Pokémon Sprites — PMD / PMDCollab</strong>
            <a href="https://sprites.pmdcollab.org" target="_blank" rel="noopener noreferrer">
              sprites.pmdcollab.org
            </a>
          </div>
          <div class="credit-item">
            <strong>Attack VFX — PVFX Foundry</strong>
            <a href="https://nerijs.itch.io/pvfx-foundry/devlog/1750877/pvfx-foundry-10-101-new-effects-rebuilt-for-quality" target="_blank" rel="noopener noreferrer">
              PVFX Foundry (itch.io)
            </a>
          </div>
          <div class="credit-item">
            <strong>Sound Effects &amp; Music — Tuxemon &amp; Kelvin Shadewing</strong>
            <a href="https://github.com/Tuxemon/Tuxemon" target="_blank" rel="noopener noreferrer">
              github.com/Tuxemon/Tuxemon
            </a>
            <span>Includes SFX by Nick &ldquo;Kelvin Shadewing&rdquo; Kovacs (kelvinshadewing.net) &amp; Tuxemon contributors, plus JRPGCollection BGM loops</span>
          </div>
          <div class="credit-item">
            <strong>Held Item Sprites — PokeAPI / PokéSprite</strong>
            <a href="https://pokeapi.github.io/sprites/#/item" target="_blank" rel="noopener noreferrer">
              pokeapi.github.io/sprites
            </a>
          </div>
        </div>
    `,
  });
}
