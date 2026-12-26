import { getRewardRerollCost } from '../../engine/rules';
import type { GameSnapshot, RewardOption } from '../../types';
import {
  HELD_ITEM_ICONS,
  RARITY_COLORS,
  escapeHtml,
  renderClassBadge,
  renderPokeIcon,
  renderRarity,
  renderRelicIcon,
  renderRuleText,
  renderTagChips,
  renderTypeBadge,
  speciesName,
} from '../hudShared';
import { formatDelta, renderBeneficiaryLine } from '../hudTips';
import {
  STAT_LABELS,
  describeReward,
  type RewardInsight,
} from '../rewardInsight';

const KIND_LABELS: Record<RewardOption['kind'], string> = {
  evolve: 'Evolve',
  recruit: 'Recruit',
  item: 'Held item',
  artifact: 'Relic',
  upgrade: 'Upgrade',
};

const SHOWN_BENEFICIARIES = 3;

function renderIcon(snap: GameSnapshot, choice: RewardOption): string {
  if (choice.kind === 'evolve' && choice.targetSpeciesId) {
    const unit = snap.activeUnits.find((u) => u.uid === choice.unitUid);
    return `${unit ? `${renderPokeIcon(unit.speciesId, 'lg')}<span class="evo-arrow" aria-hidden="true">→</span>` : ''}${renderPokeIcon(choice.targetSpeciesId, 'lg')}`;
  }
  if (choice.kind === 'recruit' && choice.speciesId) {
    return renderPokeIcon(choice.speciesId, 'lg');
  }
  if (choice.kind === 'item' && choice.itemId) {
    return `<span class="reward-tile">${HELD_ITEM_ICONS[choice.itemId] ?? ''}</span>`;
  }
  return `<span class="reward-tile">${renderRelicIcon(choice.id)}</span>`;
}

function renderKitLines(kit: NonNullable<RewardInsight['kit']>): string {
  return `
    <p><b>Passive</b> ${renderRuleText(kit.passive)}</p>
    <p><b>${escapeHtml(kit.ultName)}</b> ${renderRuleText(kit.ult)}</p>
  `;
}

function renderBeneficiaries(insight: RewardInsight): string {
  const { beneficiaries } = insight;
  if (beneficiaries.length === 0) return '';
  const rest = beneficiaries.length - SHOWN_BENEFICIARIES;
  const more = insight.affectsWholeTeam
    ? 'Your whole team benefits.'
    : rest > 0
      ? `and ${rest} more`
      : '';
  return `
    <ul class="reward-team">${beneficiaries.slice(0, SHOWN_BENEFICIARIES).map(renderBeneficiaryLine).join('')}</ul>
    ${more ? `<p class="muted">${more}</p>` : ''}
  `;
}

function renderBody(choice: RewardOption, insight: RewardInsight): string {
  const { evolution, recruit, kit } = insight;
  if (evolution) {
    return `
      <p class="reward-deltas">${evolution.stats.map(formatDelta).join('')}</p>
      ${evolution.warning ? `<p class="reward-warn">${escapeHtml(evolution.warning)}</p>` : ''}
      ${kit ? renderKitLines(kit) : ''}
    `;
  }
  if (recruit) {
    const { stats } = recruit;
    return `
      <p class="reward-facts">
        <span>${STAT_LABELS.hp} <b>${stats.hp}</b></span>
        <span>${STAT_LABELS.atk} <b>${stats.atk}</b></span>
        <span>${STAT_LABELS.def} <b>${stats.def}</b></span>
        <span>${recruit.isMelee ? 'Melee, range' : 'Range'} <b>${stats.range}</b></span>
      </p>
      ${recruit.isNewAttackType ? `<p class="reward-new">New attack type for your team: ${renderTypeBadge(recruit.attackType)}</p>` : ''}
      ${kit ? renderKitLines(kit) : ''}
      ${recruit.toReserve ? '<p class="muted">Your board is full, so it goes to your reserve.</p>' : ''}
    `;
  }
  return `
    <p>${renderRuleText(choice.desc)}</p>
    ${renderBeneficiaries(insight)}
  `;
}

function getTitle(choice: RewardOption): string {
  if (choice.kind === 'evolve' && choice.targetSpeciesId) {
    return speciesName(choice.targetSpeciesId);
  }
  if (choice.kind === 'recruit' && choice.speciesId) {
    return speciesName(choice.speciesId);
  }
  return choice.title;
}

function renderRewardCard(snap: GameSnapshot, choice: RewardOption): string {
  const insight = describeReward(snap, choice);
  const { recruit, rarity } = insight;
  return `
    <button type="button" class="reward-card" data-key="${escapeHtml(choice.id)}" data-action="pick-reward" data-id="${escapeHtml(choice.id)}" style="--c:${rarity ? RARITY_COLORS[rarity] : 'var(--border-hi)'}">
      <span class="reward-head">
        <span class="reward-icon">${renderIcon(snap, choice)}</span>
        <span class="reward-heading">
          <span class="reward-kind">${KIND_LABELS[choice.kind]}${rarity ? ` ${renderRarity(rarity)}` : ''}</span>
          <span class="reward-title">${escapeHtml(getTitle(choice))}</span>
        </span>
      </span>
      ${
        recruit
          ? `<span class="chip-row">${renderClassBadge(recruit.className)}${recruit.types.map(renderTypeBadge).join('')}</span>`
          : ''
      }
      ${insight.tags.length ? `<span class="chip-row">${renderTagChips(insight.tags)}</span>` : ''}
      <span class="reward-body">${renderBody(choice, insight)}</span>
    </button>
  `;
}

export function renderRewardModal(snap: GameSnapshot): string {
  const cost = getRewardRerollCost(snap.rewardRerollsUsed, snap.wave);
  return `
    <div class="modal-card docked reward-dialog" data-key="reward" role="dialog" aria-modal="false" aria-labelledby="modal-title-reward" tabindex="-1">
      <header class="modal-header">
        <h1 class="modal-title" id="modal-title-reward">Wave ${snap.wave} cleared. Pick one.</h1>
        <button type="button" class="btn" data-action="reroll-rewards" ${snap.gold >= cost ? '' : 'disabled'}>Reroll for ₽${cost}</button>
      </header>
      <div class="reward-grid">${snap.rewardChoices.map((c) => renderRewardCard(snap, c)).join('')}</div>
    </div>
  `;
}
