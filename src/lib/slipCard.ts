import { formatKickoff, formatResultLabel } from './scoring';
import type { Fixture, LeaderboardEntry, Prediction, UserProfile } from '../types';

export type SlipScope = 'active' | 'all';

export interface SlipItem {
  fixtureId: string;
  competition: string;
  kickoffLabel: string;
  homeTeam: string;
  homeShort: string;
  homeColor: string;
  awayTeam: string;
  awayShort: string;
  awayColor: string;
  homeGoals: number;
  awayGoals: number;
  confidence: string;
  statusLabel: string;
  statusTone: 'open' | 'live' | 'exact' | 'partial' | 'miss';
  finalScoreLabel?: string;
}

export interface SlipCardOptions {
  profile: UserProfile | null;
  entry?: LeaderboardEntry;
  items: SlipItem[];
  scope: SlipScope;
  hitRate: number;
  hasSettled: boolean;
}

function sanitizeHex(raw: string | undefined, fallback: string): string {
  if (raw && /^#[0-9a-fA-F]{6}$/.test(raw)) return raw;
  return fallback;
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let clipped = text;
  while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  return `${clipped}…`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function buildSlipItems(
  predictions: Prediction[],
  fixtures: Fixture[],
  scope: SlipScope,
): SlipItem[] {
  const fixtureById = new Map(fixtures.map((f) => [f.id, f]));
  const filtered = predictions.filter((pred) => {
    if (scope === 'all') return true;
    const fix = fixtureById.get(pred.fixtureId);
    return pred.resultType === 'pending' && fix?.status !== 'finished';
  });

  const sorted = [...filtered].sort((a, b) => {
    const fa = fixtureById.get(a.fixtureId);
    const fb = fixtureById.get(b.fixtureId);
    const ta = fa ? Date.parse(fa.kickoffAt) : Number.MAX_SAFE_INTEGER;
    const tb = fb ? Date.parse(fb.kickoffAt) : Number.MAX_SAFE_INTEGER;
    return (Number.isFinite(ta) ? ta : Number.MAX_SAFE_INTEGER) - (Number.isFinite(tb) ? tb : Number.MAX_SAFE_INTEGER);
  });

  return sorted.slice(0, 14).map((pred) => {
    const fix = fixtureById.get(pred.fixtureId);
    let statusLabel = 'OPEN';
    let statusTone: SlipItem['statusTone'] = 'open';
    let finalScoreLabel: string | undefined;

    if (pred.resultType === 'exact') {
      statusLabel = `EXACT +${pred.pointsAwarded}`;
      statusTone = 'exact';
    } else if (pred.resultType === 'diff' || pred.resultType === 'outcome') {
      statusLabel = `${formatResultLabel(pred.resultType).toUpperCase()} +${pred.pointsAwarded}`;
      statusTone = 'partial';
    } else if (pred.resultType === 'miss') {
      statusLabel = 'MISS +0';
      statusTone = 'miss';
    } else if (fix?.status === 'live') {
      statusLabel = 'IN PLAY';
      statusTone = 'live';
    }

    if (fix?.status === 'finished') {
      finalScoreLabel = `FT ${fix.homeScore ?? 0}–${fix.awayScore ?? 0}`;
    }

    return {
      fixtureId: pred.fixtureId,
      competition: fix?.competition || 'Matchday Fixture',
      kickoffLabel: fix ? formatKickoff(fix.kickoffAt) : 'Scheduled',
      homeTeam: fix?.homeTeam || 'Home Team',
      homeShort: (fix?.homeShort || (fix?.homeTeam || 'HM').slice(0, 3)).toUpperCase(),
      homeColor: sanitizeHex(fix?.homeColor, '#1E293B'),
      awayTeam: fix?.awayTeam || 'Away Team',
      awayShort: (fix?.awayShort || (fix?.awayTeam || 'AW').slice(0, 3)).toUpperCase(),
      awayColor: sanitizeHex(fix?.awayColor, '#0A7B48'),
      homeGoals: pred.homeGoals,
      awayGoals: pred.awayGoals,
      confidence: pred.confidence.toUpperCase(),
      statusLabel,
      statusTone,
      finalScoreLabel,
    };
  });
}

export function formatSlipTextSummary(options: SlipCardOptions): string {
  const player = options.profile?.displayName || 'Alpha Odds Player';
  const heading =
    options.scope === 'active'
      ? `Alpha Odds — Active Matchday Slip (${player})`
      : `Alpha Odds — Prediction Record (${player})`;
  const lines = [heading, ''];
  for (const item of options.items) {
    const suffix = item.finalScoreLabel ? ` [${item.finalScoreLabel}]` : ` [${item.statusLabel}]`;
    lines.push(`${item.homeTeam} ${item.homeGoals}–${item.awayGoals} ${item.awayTeam} (${item.competition})${suffix}`);
  }
  lines.push('');
  lines.push(
    `Points: ${options.entry?.totalPoints ?? 0} · Exact Scores: ${options.entry?.exactScores ?? 0} · Hit Rate: ${options.hasSettled ? `${options.hitRate}%` : '—'}`,
  );
  return lines.join('\n');
}

export async function renderPredictionSlipPng(options: SlipCardOptions): Promise<Blob> {
  const width = 920;
  const rowHeight = 86;
  const headerHeight = 200;
  const statsHeight = 96;
  const footerHeight = 76;
  const listPaddingTop = 18;
  const listPaddingBottom = 18;
  const visibleItems = options.items.slice(0, 14);
  const bodyHeight = Math.max(visibleItems.length, 1) * rowHeight + listPaddingTop + listPaddingBottom;
  const height = headerHeight + statsHeight + bodyHeight + footerHeight;
  const dpr = 2;

  const canvas = document.createElement('canvas');
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas rendering is unavailable.');
  }
  ctx.scale(dpr, dpr);

  // Background pitch obsidian gradient
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#07120D');
  bg.addColorStop(0.5, '#0B1A13');
  bg.addColorStop(1, '#050C09');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle emerald spotlight top-right
  const glow = ctx.createRadialGradient(width - 120, 40, 20, width - 120, 40, 420);
  glow.addColorStop(0, 'rgba(16, 185, 129, 0.22)');
  glow.addColorStop(1, 'rgba(16, 185, 129, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, 420);

  // Architectural faint pitch arc
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(width / 2, headerHeight + 40, 210, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(40, headerHeight + 40);
  ctx.lineTo(width - 40, headerHeight + 40);
  ctx.stroke();
  ctx.restore();

  // Top emerald accent bar
  const accent = ctx.createLinearGradient(0, 0, width, 0);
  accent.addColorStop(0, '#10B981');
  accent.addColorStop(0.5, '#34D399');
  accent.addColorStop(1, '#0A7B48');
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, width, 6);

  // Outer card frame hairline
  ctx.strokeStyle = 'rgba(16, 185, 129, 0.22)';
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, 18, 22, width - 36, height - 40, 18);
  ctx.stroke();

  // Header brand lockup
  const padX = 48;
  ctx.fillStyle = '#34D399';
  ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillText(
    options.scope === 'active' ? 'ACTIVE MATCHDAY SLIP' : 'FULL PREDICTION RECORD',
    padX,
    52,
  );

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 42px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('ALPHA ODDS', padX, 76);

  const playerName = options.profile?.displayName || 'Alpha Odds Player';
  const clubSuffix = options.profile?.favoriteClub ? ` · ${options.profile.favoriteClub}` : '';
  ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
  ctx.font = '600 16px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(truncateText(ctx, `${playerName}${clubSuffix}`, 520), padX, 134);

  // Top-right date + count badge
  const generatedLabel = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date());
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(148, 163, 184, 0.9)';
  ctx.font = '600 13px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(generatedLabel.toUpperCase(), width - padX, 54);

  drawRoundedRect(ctx, width - padX - 134, 84, 134, 44, 10);
  ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ECFDF5';
  ctx.font = '700 16px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(
    `${visibleItems.length} PICK${visibleItems.length === 1 ? '' : 'S'}`,
    width - padX - 67,
    98,
  );

  // Stats strip
  const statsY = headerHeight - 16;
  const statsW = width - padX * 2;
  drawRoundedRect(ctx, padX, statsY, statsW, 74, 12);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.58)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const metrics = [
    { label: 'TOTAL PTS', value: String(options.entry?.totalPoints ?? 0), accent: false },
    { label: 'EXACT SCORES', value: String(options.entry?.exactScores ?? 0), accent: true },
    { label: 'HIT RATE', value: options.hasSettled ? `${options.hitRate}%` : '—', accent: false },
    { label: 'SELECTIONS', value: String(visibleItems.length), accent: false },
  ];
  const colW = statsW / metrics.length;
  metrics.forEach((m, idx) => {
    const cx = padX + colW * idx + colW / 2;
    if (idx > 0) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.beginPath();
      ctx.moveTo(padX + colW * idx, statsY + 14);
      ctx.lineTo(padX + colW * idx, statsY + 60);
      ctx.stroke();
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(m.label, cx, statsY + 16);

    ctx.fillStyle = m.accent ? '#34D399' : '#FFFFFF';
    ctx.font = '800 24px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(m.value, cx, statsY + 36);
  });

  // Matches list container
  const listY = headerHeight + statsHeight - 10;
  drawRoundedRect(ctx, padX, listY, statsW, bodyHeight, 14);
  ctx.fillStyle = 'rgba(9, 18, 14, 0.75)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.stroke();

  if (visibleItems.length === 0) {
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(203, 213, 225, 0.85)';
    ctx.font = '600 16px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText('No active picks available for this slip.', width / 2, listY + bodyHeight / 2 - 8);
  } else {
    visibleItems.forEach((item, idx) => {
      const y = listY + listPaddingTop + idx * rowHeight;
      if (idx > 0) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padX + 20, y);
        ctx.lineTo(width - padX - 20, y);
        ctx.stroke();
      }

      // Competition + kickoff metadata line
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
      ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(
        `${item.competition.toUpperCase()}  ·  ${item.kickoffLabel}`,
        padX + 22,
        y + 13,
      );

      // Right-aligned status label
      const toneColor =
        item.statusTone === 'exact'
          ? '#34D399'
          : item.statusTone === 'partial'
            ? '#FBBF24'
            : item.statusTone === 'live'
              ? '#F59E0B'
              : item.statusTone === 'miss'
                ? '#F87171'
                : 'rgba(167, 243, 208, 0.78)';
      ctx.textAlign = 'right';
      ctx.fillStyle = toneColor;
      ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      const rightMeta = item.finalScoreLabel
        ? `${item.finalScoreLabel}  ·  ${item.statusLabel}`
        : `${item.confidence} CONF  ·  ${item.statusLabel}`;
      ctx.fillText(rightMeta, width - padX - 22, y + 13);

      // Center score box geometry
      const centerX = width / 2;
      const rowMidY = y + 52;
      const scoreBoxW = 104;
      const scoreBoxH = 38;
      drawRoundedRect(ctx, centerX - scoreBoxW / 2, rowMidY - scoreBoxH / 2, scoreBoxW, scoreBoxH, 8);
      ctx.fillStyle = 'rgba(10, 123, 72, 0.25)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.48)';
      ctx.lineWidth = 1.25;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 21px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(`${item.homeGoals} – ${item.awayGoals}`, centerX, rowMidY + 1);

      // Home shield + name (right aligned toward center score)
      const homeBadgeX = centerX - scoreBoxW / 2 - 28;
      ctx.beginPath();
      ctx.arc(homeBadgeX, rowMidY, 15, 0, Math.PI * 2);
      ctx.fillStyle = item.homeColor;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 9px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(item.homeShort.slice(0, 3), homeBadgeX, rowMidY + 0.5);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#F8FAFC';
      ctx.font = '700 17px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      const maxTeamW = centerX - scoreBoxW / 2 - 54 - (padX + 22);
      ctx.fillText(truncateText(ctx, item.homeTeam, maxTeamW), homeBadgeX - 24, rowMidY + 0.5);

      // Away shield + name (left aligned away from center score)
      const awayBadgeX = centerX + scoreBoxW / 2 + 28;
      ctx.beginPath();
      ctx.arc(awayBadgeX, rowMidY, 15, 0, Math.PI * 2);
      ctx.fillStyle = item.awayColor;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 9px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(item.awayShort.slice(0, 3), awayBadgeX, rowMidY + 0.5);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#F8FAFC';
      ctx.font = '700 17px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText(truncateText(ctx, item.awayTeam, maxTeamW), awayBadgeX + 24, rowMidY + 0.5);
      ctx.textBaseline = 'top';
    });
  }

  // Footer
  const footerY = listY + bodyHeight + 24;
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
  ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('ALPHA ODDS  ·  MATCHDAY PREDICTION SLIP', padX, footerY);

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(52, 211, 153, 0.8)';
  ctx.fillText('VERIFIED SCORE CARD', width - padX, footerY);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Could not export slip image.'));
      },
      'image/png',
      1,
    );
  });
}
