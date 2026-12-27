import type { AccumulatorResult } from '../types';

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

export async function renderAccumulatorSlipPng(result: AccumulatorResult): Promise<Blob> {
  const width = 920;
  const padX = 48;
  const rowHeight = 104;
  const headerHeight = 200;
  const footerHeight = 92;
  const listPadding = 20;
  const legs = result.legs.slice(0, 8);
  const bodyHeight = Math.max(legs.length, 1) * rowHeight + listPadding * 2;
  const height = headerHeight + bodyHeight + footerHeight;
  const dpr = 2;

  const canvas = document.createElement('canvas');
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas rendering is unavailable.');
  }
  ctx.scale(dpr, dpr);

  // Dark pitch gradient background
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#07120D');
  bg.addColorStop(0.55, '#0B1A13');
  bg.addColorStop(1, '#040B08');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Top emerald radial spotlight
  const glow = ctx.createRadialGradient(width - 140, 40, 20, width - 140, 40, 420);
  glow.addColorStop(0, 'rgba(16, 185, 129, 0.24)');
  glow.addColorStop(1, 'rgba(16, 185, 129, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, 420);

  // Top accent bar
  const accent = ctx.createLinearGradient(0, 0, width, 0);
  accent.addColorStop(0, '#10B981');
  accent.addColorStop(0.5, '#F59E0B');
  accent.addColorStop(1, '#0F7A4A');
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, width, 6);

  // Outer card frame
  ctx.strokeStyle = 'rgba(16, 185, 129, 0.24)';
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, 18, 22, width - 36, height - 40, 18);
  ctx.stroke();

  // Header metadata
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#34D399';
  ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
  const riskLabel = result.riskProfile.replace('_', ' ').toUpperCase();
  ctx.fillText(`AI ACCUMULATOR SLIP  ·  ${riskLabel} PROFILE`, padX, 50);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 36px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(truncateText(ctx, result.title || 'Matchday Accumulator', 580), padX, 76);

  ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
  ctx.font = '500 14px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(
    truncateText(ctx, result.summary || `${legs.length}-leg multi-match analytical slip`, 580),
    padX,
    126,
  );

  // Combined odds box
  const oddsBoxW = 190;
  const oddsBoxH = 92;
  const oddsBoxX = width - padX - oddsBoxW;
  drawRoundedRect(ctx, oddsBoxX, 56, oddsBoxW, oddsBoxH, 12);
  ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.42)';
  ctx.lineWidth = 1.25;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(167, 243, 208, 0.85)';
  ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('EST. COMBINED ODDS', oddsBoxX + oddsBoxW / 2, 72);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 36px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(`${result.combinedOdds.toFixed(2)}x`, oddsBoxX + oddsBoxW / 2, 95);

  // Date label
  const today = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date());
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
  ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(`GENERATED ${today.toUpperCase()}  ·  ${legs.length} LEGS`, padX, 160);

  // Legs container
  const listY = headerHeight;
  const listW = width - padX * 2;
  drawRoundedRect(ctx, padX, listY, listW, bodyHeight, 14);
  ctx.fillStyle = 'rgba(9, 18, 14, 0.78)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.stroke();

  legs.forEach((leg, idx) => {
    const y = listY + listPadding + idx * rowHeight;
    if (idx > 0) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padX + 20, y);
      ctx.lineTo(width - padX - 20, y);
      ctx.stroke();
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = '#34D399';
    ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(
      `LEG ${idx + 1}  ·  ${leg.competition.toUpperCase()}  ·  ${leg.confidence.toUpperCase()} CONF`,
      padX + 22,
      y + 16,
    );

    ctx.fillStyle = '#F8FAFC';
    ctx.font = '700 19px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(truncateText(ctx, leg.fixture, listW - 180), padX + 22, y + 39);

    ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.font = '600 14px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(
      truncateText(ctx, `${leg.market}  ·  Score lean ${leg.predictedScore}`, listW - 180),
      padX + 22,
      y + 68,
    );

    // Odds badge right
    drawRoundedRect(ctx, width - padX - 118, y + 28, 96, 46, 10);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#FBBF24';
    ctx.font = '800 19px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`~${leg.estimatedOdds.toFixed(2)}`, width - padX - 70, y + 41);
  });

  // Footer
  const footerY = listY + bodyHeight + 22;
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
  ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('ALPHA ODDS  ·  AI MATCHDAY ACCUMULATOR', padX, footerY);

  ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
  ctx.font = '500 11px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('Analytical estimates only — not guaranteed outcomes.', padX, footerY + 20);

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(52, 211, 153, 0.85)';
  ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('MATCHDAY SLIP PNG', width - padX, footerY + 8);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Could not export accumulator slip image.'));
      },
      'image/png',
      1,
    );
  });
}
