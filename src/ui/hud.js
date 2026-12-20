import { TAU, clamp } from '../core/math.js';
import { state } from '../core/state.js';
import { LANE, LEVEL, FORK_AT, RIVAL_COLORS } from '../data/constants.js';
import { laintWallet } from '../game/economy.js';
import { $ } from './dom.js';

export function hud() {
  const { player, race, bots } = state;
  const notice = $('collisionNotice');
  if (notice) {
    const showNotice = state.phase === 'race' && state.collisionNoticeTimer > 0;
    notice.hidden = !showNotice;
    if (showNotice) notice.style.opacity = clamp(state.collisionNoticeTimer / 0.35, 0, 1).toFixed(2);
  }
  const elimNotice = $('rivalElimNotice');
  if (elimNotice) {
    const showElim = state.phase === 'race' && state.rivalElimNoticeTimer > 0 && state.rivalElimNoticeText;
    elimNotice.hidden = !showElim;
    if (showElim) {
      elimNotice.textContent = state.rivalElimNoticeText;
      elimNotice.style.opacity = clamp(state.rivalElimNoticeTimer / 0.4, 0, 1).toFixed(2);
    }
  }
  const banner = $('raceModeBanner');
  if (banner) {
    const showBanner = state.phase === 'race' && state.raceBannerTimer > 0 && state.raceBannerText && !state.cleanRaceUI;
    banner.hidden = !showBanner;
    if (showBanner) {
      banner.textContent = state.raceBannerText;
      banner.style.opacity = clamp(state.raceBannerTimer / 0.45, 0, 1).toFixed(2);
    }
  }
  const offNotice = $('offTrackNotice');
  if (offNotice) {
    const showOff = state.phase === 'race' && state.offTrackTimer > 0;
    offNotice.hidden = !showOff;
    if (showOff) {
      const sub = $('offTrackSub');
      if (sub) sub.textContent = 'Принудительное возвращение через ' + Math.max(1, Math.ceil(state.offTrackTimer)) + '...';
    }
  }
  const hasRivals = race.kind === 'orbit' || race.kind === 'duel';
  const showRear = state.phase === 'race' && hasRivals && !state.cleanRaceUI;
  const radarEl = $('radar');
  if (radarEl) radarEl.hidden = false;
  const rearEl = $('rearMirror');
  if (rearEl) {
    rearEl.hidden = !showRear;
    if (showRear) {
      rearEl.classList.toggle('isThreat', Boolean(state.rearThreat));
      const distEl = $('rearDist');
      if (distEl) {
        let closest = Infinity;
        for (const b of bots) {
          if (b.destroyedAt != null) continue;
          const dz = player.z - b.z;
          if (dz > 1 && dz < 220 && dz < closest) closest = dz;
        }
        distEl.textContent = Number.isFinite(closest) ? `-${Math.round(closest)} м` : 'ЧИСТО';
      }
    }
  }
  const resetCamBtn = $('resetCam');
  if (resetCamBtn) {
    const moved = Math.abs(state.yaw) > 0.04 || Math.abs(state.pitch - 0.2) > 0.04 || Math.abs(state.zoom - 1) > 0.04;
    resetCamBtn.hidden = !(['race', 'countdown'].includes(state.phase) && moved);
  }
  const posGrid = $('posGrid');
  if (posGrid) {
    const singleRow = race.kind === 'fork' && race.branch === 'small';
    posGrid.classList.toggle('isSingleRow', singleRow);
    const curCol = clamp(Math.round(player.x), -1, 1);
    const curRow = singleRow ? 0 : clamp(Math.round(player.y), -1, 1);
    const nextDebris = race.kind === 'orbit' ? race.fields.find((f) => f.z >= player.z - 24 && f.z - player.z < 1300) : null;
    const aheadMeteors =
      race.kind !== 'orbit'
        ? (state.meteors || []).filter((m) => m.z >= player.z - 24 && m.z - player.z < 1300)
        : [];
    for (const cell of posGrid.querySelectorAll('.pgCells i')) {
      const c = Number(cell.dataset.c);
      const r = Number(cell.dataset.r);
      cell.classList.toggle('active', c === curCol && r === curRow);
      const debrisHaz = Boolean(nextDebris && (c === nextDebris.col || c === nextDebris.col + 1) && (r === nextDebris.row || r === nextDebris.row + 1));
      const meteorHaz = aheadMeteors.some((m) => {
        const mc = clamp(Math.round(m.x / LANE), -1, 1);
        const mr = singleRow ? 0 : clamp(Math.round(m.y / LEVEL), -1, 1);
        return mc === c && mr === r;
      });
      cell.classList.toggle('hazard', debrisHaz || meteorHaz);
    }
    const dot = $('posDot');
    if (dot) {
      dot.style.left = (clamp((player.x + 1.5) / 3, 0.06, 0.94) * 100).toFixed(1) + '%';
      dot.style.top = singleRow ? '50%' : (clamp((1.5 - player.y) / 3, 0.06, 0.94) * 100).toFixed(1) + '%';
    }
    const lbl = $('posLabel');
    if (lbl) lbl.textContent = singleRow ? 'Я1 · П' + (curCol + 2) : 'Я' + (curRow + 2) + ' · П' + (curCol + 2);
  }
  const slipEl = $('slipstreamBadge');
  if (slipEl) {
    const padOn = state.phase === 'race' && state.boostPadTimer > 0;
    const slipOn = state.phase === 'race' && state.slipstream > 0.2;
    slipEl.hidden = !(padOn || slipOn);
    if (padOn) slipEl.textContent = '⚡ УСКОРИТЕЛЬ +15%';
    else if (slipOn) slipEl.textContent = '⚡ СЛИПСТРИМ +10%';
  }
  const kmh = Math.round(player.v * 3.6);
  const m = Math.floor(Math.min(player.z, race.length));
  const hasEngineUpgrade = (laintWallet.upgrades?.engine ?? 0) > 0;
  const speedMax = hasEngineUpgrade ? 1000 : 900;
  const scaleLabels = hasEngineUpgrade ? ['160', '330', '500', '660', '830', '1000'] : ['150', '300', '450', '600', '750', '900'];
  document.querySelectorAll('.speedScaleLabel').forEach((el, idx) => {
    if (scaleLabels[idx] && el.textContent !== scaleLabels[idx]) el.textContent = scaleLabels[idx];
  });
  $('speed').textContent = kmh;
  $('needle').setAttribute('transform', 'rotate(' + (150 + (240 * clamp(kmh, 0, speedMax)) / speedMax) + ' 80 78)');
  $('odo').textContent = String(Math.floor(m / 1000)).padStart(3, '0') + '.' + String(m % 1000).padStart(3, '0') + ' км';
  $('progress').textContent = (race.kind === 'orbit' ? 'Круг 1/1 · ' : 'Путь · ') + ((m / race.length) * 100).toFixed(1) + '%';
  const g = $('trackmap').getContext('2d');
  g.clearRect(0, 0, 320, 320);
  const fork = race.kind === 'fork';
  if ($('botLegend')) $('botLegend').hidden = bots.length === 0;
  if (race.kind !== 'orbit') {
    const drawLine = (x, y, u, v, col) => {
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(u, v);
      g.strokeStyle = col;
      g.lineWidth = 6;
      g.stroke();
    };
    const point = (z, branch = race.branch || race.choice) => {
      const f = clamp(z / race.length, 0, 1);
      if (!fork) return [105, 288 - f * 249];
      if (z <= FORK_AT) return [160, 288 - (61 * z) / FORK_AT];
      const t = clamp((z - FORK_AT) / (race.length - FORK_AT), 0, 1);
      return [160 + (branch === 'small' ? 76 : -76) * t, 227 - 188 * t];
    };
    if (fork) {
      drawLine(160, 288, 160, 227, '#9fd0d8');
      drawLine(160, 227, 84, 39, '#bc88ee');
      drawLine(160, 227, 236, 39, '#75dcca');
    } else {
      drawLine(105, 288, 105, 39, '#86cad5');
    }
    bots.forEach((b, i) => {
      if (b.destroyedAt != null) return;
      const [x, y] = point(b.z);
      g.fillStyle = RIVAL_COLORS[i % 3];
      g.beginPath();
      g.arc(x + b.x * 13, y, 4, 0, TAU);
      g.fill();
    });
    for (const m of state.meteors || []) {
      const [mx, my] = point(clamp(m.z, 0, race.length));
      g.fillStyle = '#ff9848';
      g.beginPath();
      g.arc(mx + clamp(m.x / 8, -2, 2) * 10, my, 3.6, 0, TAU);
      g.fill();
    }
    const [x, y] = point(player.z);
    g.fillStyle = '#8afff5';
    g.beginPath();
    g.moveTo(x, y - 10);
    g.lineTo(x - 7, y + 7);
    g.lineTo(x + 7, y + 7);
    g.closePath();
    g.fill();
    g.textAlign = 'center';
    g.fillStyle = '#fff';
    g.font = 'bold 24px monospace';
    if (!fork) g.fillText(race.length / 1000 + ' км', 215, 155);
    const alertBox = $('alert');
    if (state.phase === 'race' && state.meteorNoticeTimer > 0) {
      alertBox.hidden = false;
      alertBox.textContent = 'Вы вошли в зону метеоритного дождя';
    } else if (state.phase === 'race' && state.magneticTimer > 0) {
      alertBox.hidden = false;
      alertBox.textContent = 'Магнитный поток +10%';
    } else if (state.phase === 'race' && state.checkpointBoostTimer > 0.75) {
      alertBox.hidden = false;
      alertBox.textContent = 'Кольцо чекпоинта +15 лаинтов!';
    } else {
      alertBox.hidden = true;
    }
    return;
  }
  const pos = (z, r) => {
    const a = (z / race.length) * TAU - Math.PI / 2;
    return [160 + r * Math.cos(a), 160 + r * Math.sin(a)];
  };
  for (const r of [99, 122]) {
    g.beginPath();
    g.arc(160, 160, r, 0, TAU);
    g.strokeStyle = '#88516b';
    g.lineWidth = 3;
    g.stroke();
  }
  g.fillStyle = '#fff';
  g.fillRect(156, 24, 8, 42);
  for (const f of race.fields) {
    const [x, y] = pos(f.z, 130);
    g.fillStyle = '#ff6b3d';
    g.save();
    g.translate(x, y);
    g.rotate(Math.PI / 4);
    g.fillRect(-7, -7, 14, 14);
    g.restore();
  }
  bots.forEach((b, i) => {
    if (b.destroyedAt != null) return;
    const [x, y] = pos(b.z, 100 + 8 * i);
    g.beginPath();
    g.arc(x, y, 7, 0, TAU);
    g.fillStyle = RIVAL_COLORS[i];
    g.fill();
  });
  const [x, y] = pos(player.z, 114);
  g.save();
  g.translate(x, y);
  g.rotate((player.z / race.length) * TAU);
  g.beginPath();
  g.moveTo(12, 0);
  g.lineTo(-8, -8);
  g.lineTo(-8, 8);
  g.closePath();
  g.fillStyle = '#ff426a';
  g.fill();
  g.strokeStyle = 'white';
  g.lineWidth = 2;
  g.stroke();
  g.restore();
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.font = 'bold 32px monospace';
  const aheadBots = bots.filter(
    (b) =>
      b.destroyedAt == null &&
      (b.z > player.z ||
        (b.z === player.z && b.v > player.v) ||
        (state.phase === 'race' && race.time > 0 && player.z === 0 && player.v === 0))
  ).length;
  const activeTotal = 1 + bots.filter((b) => b.destroyedAt == null).length;
  g.fillText(1 + aheadBots + ' / ' + activeTotal, 160, 164);
  g.font = '18px monospace';
  g.fillText(race.length / 1000 + ' км', 160, 191);
  const next = race.fields.find((f) => f.z >= player.z - 24 && f.z - player.z < 1300);
  const eventMsg =
    state.phase === 'race' && state.magneticTimer > 0
      ? 'Магнитный поток +10%'
      : state.phase === 'race' && state.turbulenceTimer > 0
        ? 'Зона турбулентности!'
        : '';
  $('alert').hidden = !next && !eventMsg;
  if (next) {
    $('alert').textContent =
      '◆ Завал · ярусы ' +
      (next.row + 2) +
      '–' +
      (next.row + 3) +
      ' · полосы ' +
      (next.col + 2) +
      '–' +
      (next.col + 3) +
      ' · ' +
      Math.max(0, Math.round(next.z - player.z)) +
      ' м';
  } else if (eventMsg) {
    $('alert').textContent = eventMsg;
  }
}
