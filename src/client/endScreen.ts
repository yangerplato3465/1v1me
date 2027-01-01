import { CS_TO_WIN, type WinReason } from '../sim/defs';
import type { Score } from '../sim/world';
import { t } from './i18n';

export interface EndStats extends Score {
  enemyCs: number;
}

/** Why the match ended, from your side. */
export function describeEnd(victory: boolean, reason: WinReason): string {
  return t().end.reason(victory, reason, CS_TO_WIN);
}

/** The connection to the match is gone for good, so who won isn't known here. */
export function showLostScreen(stats: EndStats): void {
  showScreen('lost', t().end.lost, t().end.lostWhy, stats);
}

/** The match can't start on this page. Reloading it gets you back into the match, if it is online. */
export function showFailedStart(): void {
  if (!document.getElementById('end-screen')) showScreen('lost', t().end.failed, t().end.failedWhy, null, t().end.reload);
}

/** LoL-style Victory / Defeat banner over the frozen game, with the match stats. */
export function showEndScreen(victory: boolean, reason: WinReason, stats: EndStats): void {
  showScreen(victory ? 'victory' : 'defeat', victory ? t().end.victory : t().end.defeat, describeEnd(victory, reason), stats);
}

/** The button (or Enter) reloads the page, which closes the game and any server connection. */
function showScreen(look: 'victory' | 'defeat' | 'lost', headline: string, explanation: string, stats: EndStats | null, leaveLabel = t().end.backToMenu): void {
  const root = document.createElement('div');
  root.id = 'end-screen';
  root.className = look;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');

  const title = document.createElement('h1');
  title.textContent = headline;
  const why = document.createElement('p');
  why.className = 'why';
  why.textContent = explanation;
  const line = document.createElement('p');
  line.className = 'stats';
  if (stats) line.textContent = t().end.stats(stats.kills, stats.deaths, stats.cs, stats.enemyCs, stats.gold);
  const back = document.createElement('button');
  back.type = 'button';
  back.textContent = leaveLabel;
  const leave = () => location.reload();
  back.addEventListener('click', leave);
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Enter' || e.code === 'NumpadEnter') leave();
  });

  root.append(title, why, line, back);
  document.body.append(root);
  // Not right away, so a click or key held from the fight doesn't skip the screen.
  back.disabled = true;
  setTimeout(() => {
    back.disabled = false;
    back.focus();
  }, 800);
}
