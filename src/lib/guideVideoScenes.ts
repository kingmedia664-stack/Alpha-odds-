export interface GuideScene {
  id: string;
  chapter: string;
  headline: string;
  subtitle: string;
  narration: string;
  caption: string;
  durationMs: number;
  accent: string;
}

export const GUIDE_SCENES: GuideScene[] = [
  {
    id: 'intro',
    chapter: '01 Overview',
    headline: 'Welcome to Alpha Odds',
    subtitle: 'Live scores, matchday picks, AI scouting, and friend mini-leagues — built into one fast hub.',
    narration:
      'Welcome to Alpha Odds, your complete football matchday hub. Track live scores, lock in predictions before kickoff, run AI match scouting, and compete with friends — all in one place.',
    caption: 'Welcome to Alpha Odds: live scores, picks, AI scouting, and mini-leagues in one hub.',
    durationMs: 8000,
    accent: '#10B981',
  },
  {
    id: 'live',
    chapter: '02 Live & Teams',
    headline: 'Track Live Scores & My Teams',
    subtitle: 'Scores refresh every 45 seconds. Star your favorite clubs to filter fixtures and turn on goal chimes.',
    narration:
      'Live scores update automatically every 45 seconds. Tap the star beside any club to pin it to My Teams across both Live Scores and Matchday Fixtures, and toggle the sound icon in the header for goal-alert chimes.',
    caption: 'Star clubs for My Teams filtering and toggle the header sound icon for live goal chimes.',
    durationMs: 8000,
    accent: '#34D399',
  },
  {
    id: 'picks',
    chapter: '03 Crowd & Alerts',
    headline: 'Lock Picks & Spot Value Alerts',
    subtitle: 'Tap quick-score chips before kickoff, read Crowd Consensus bars, and catch Crowd vs AI splits.',
    narration:
      'Before kickoff, tap quick-score presets to save your prediction in seconds. Watch real crowd consensus bars fill up as fans vote, and spot amber Value Alerts whenever the crowd strongly disagrees with the logged AI pick.',
    caption: 'Save picks fast with quick-score chips and spot amber Value Alerts when Crowd and AI disagree.',
    durationMs: 8500,
    accent: '#F59E0B',
  },
  {
    id: 'ai-lab',
    chapter: '04 AI Match Lab',
    headline: 'AI Scouting & Accumulator Builder',
    subtitle: 'Analyze team form, scan odds screenshots, or build disciplined 3 to 5 leg accumulator slips.',
    narration:
      'Open the AI Match Lab to run live form predictions, upload odds screenshots for instant analysis, or launch the Accumulator Builder to assemble 3 to 5 leg slips tailored to Safe, Balanced, or High Reward profiles.',
    caption: 'Use AI Match Lab for form predictions, odds screenshot scans, and 3–5 leg accumulator slips.',
    durationMs: 8500,
    accent: '#10B981',
  },
  {
    id: 'scoring',
    chapter: '05 Scoring',
    headline: 'Earn Points, Streaks & Analytics',
    subtitle: '5 pts exact score · 3 pts outcome + goal diff · 2 pts winner or draw. Track progress in My Picks.',
    narration:
      'Matches settle on the official 90-minute score. Earn 5 points for an exact scoreline, 3 points for the right result and goal difference, and 2 points for the winner or draw. Hit 3 in a row to light up a streak badge and watch your cumulative points chart climb in My Picks.',
    caption: '5 pts exact · 3 pts diff · 2 pts outcome. Build 3+ streaks and track your curve in My Picks.',
    durationMs: 9000,
    accent: '#38BDF8',
  },
  {
    id: 'share',
    chapter: '06 Share & Earn',
    headline: 'Share PNG Slips & Earn Free Credits',
    subtitle: 'Download crisp PNG slips, share to WhatsApp, start mini-leagues, and invite friends for free AI credits.',
    narration:
      'Download high-resolution PNG prediction and accumulator slips or share them directly to WhatsApp in one tap. Create private friend mini-leagues with invite codes, and share your VIP referral link to earn one free AI credit every time a friend joins.',
    caption: 'Download PNG slips, share on WhatsApp, run mini-leagues, and earn 1 free AI credit per invite.',
    durationMs: 9000,
    accent: '#10B981',
  },
];

export const TOTAL_GUIDE_DURATION_MS = GUIDE_SCENES.reduce((sum, s) => sum + s.durationMs, 0);

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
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

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  bg: string,
  border: string,
  fg: string,
) {
  drawRoundedRect(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = fg;
  ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + w / 2, y + h / 2 + 0.5);
}

function drawSceneVisual(
  ctx: CanvasRenderingContext2D,
  sceneIndex: number,
  p: number, // 0..1 scene progress
  nowSec: number,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const enter = easeOutCubic(Math.min(1, p * 2.2));
  ctx.save();
  ctx.translate(x, y + (1 - enter) * 28);
  ctx.globalAlpha = 0.25 + enter * 0.75;

  // Main glass panel card
  drawRoundedRect(ctx, 0, 0, w, h, 20);
  ctx.fillStyle = 'rgba(10, 22, 16, 0.86)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.26)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  if (sceneIndex === 0) {
    // 4-tile overview grid representing the whole app
    const tiles = [
      { label: 'LIVE SCORES', val: '45s Sync', color: '#10B981' },
      { label: 'CROWD PICKS', val: 'Consensus', color: '#38BDF8' },
      { label: 'AI MATCH LAB', val: 'Acca & Form', color: '#F59E0B' },
      { label: 'MINI-LEAGUES', val: 'Invite Codes', color: '#34D399' },
    ];
    const gap = 18;
    const tw = (w - 60 - gap) / 2;
    const th = (h - 60 - gap) / 2;
    tiles.forEach((t, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const tx = 30 + col * (tw + gap);
      const ty = 30 + row * (th + gap);
      const pop = easeOutCubic(Math.max(0, Math.min(1, p * 2.4 - i * 0.18)));
      ctx.save();
      ctx.globalAlpha = pop;
      drawRoundedRect(ctx, tx, ty + (1 - pop) * 16, tw, th, 14);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
      ctx.fill();
      ctx.strokeStyle = `${t.color}55`;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = t.color;
      ctx.font = '700 12px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(t.label, tx + 22, ty + 28);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 28px system-ui, -apple-system, sans-serif';
      ctx.fillText(t.val, tx + 22, ty + 60);

      // Subtle animated accent bar
      drawRoundedRect(ctx, tx + 22, ty + th - 26, (tw - 44) * pop, 5, 3);
      ctx.fillStyle = t.color;
      ctx.fill();
      ctx.restore();
    });
  } else if (sceneIndex === 1) {
    // Live scoreboard + Star + Goal chime pulse
    const pulse = 0.5 + 0.5 * Math.sin(nowSec * 5);
    drawBadge(ctx, 30, 26, 126, 30, '● LIVE  67\'', 'rgba(16,185,129,0.2)', 'rgba(52,211,153,0.6)', '#6EE7B7');
    drawBadge(ctx, w - 180, 26, 150, 30, 'SOUND: ON', 'rgba(245,158,11,0.16)', 'rgba(251,191,36,0.5)', '#FCD34D');

    const matches = [
      { home: 'Arsenal', away: 'Chelsea', score: '2 – 1', min: "67'", starred: true },
      { home: 'Real Madrid', away: 'Barcelona', score: '1 – 1', min: "54'", starred: false },
      { home: 'Liverpool', away: 'Man City', score: '3 – 2', min: "FT", starred: true },
    ];
    matches.forEach((m, i) => {
      const ry = 80 + i * 94;
      drawRoundedRect(ctx, 30, ry, w - 60, 76, 12);
      ctx.fillStyle = i === 0 ? `rgba(16,185,129,${0.08 + pulse * 0.08})` : 'rgba(15,23,42,0.58)';
      ctx.fill();
      ctx.strokeStyle = i === 0 ? 'rgba(52,211,153,0.55)' : 'rgba(255,255,255,0.08)';
      ctx.stroke();

      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillStyle = m.starred ? '#FBBF24' : '#475569';
      ctx.font = '700 22px system-ui, sans-serif';
      ctx.fillText('★', 52, ry + 38);

      ctx.fillStyle = '#F8FAFC';
      ctx.font = '700 20px system-ui, sans-serif';
      ctx.fillText(`${m.home}  vs  ${m.away}`, 86, ry + 38);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 24px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(m.score, w - 98, ry + 38);

      ctx.fillStyle = m.min === 'FT' ? '#94A3B8' : '#34D399';
      ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(m.min, w - 50, ry + 38);
    });
  } else if (sceneIndex === 2) {
    // Quick score chips + Crowd consensus bar + Value Alert badge
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#94A3B8';
    ctx.font = '700 12px ui-monospace, monospace';
    ctx.fillText('MATCHDAY FIXTURE  ·  PREMIER LEAGUE', 32, 28);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 28px system-ui, sans-serif';
    ctx.fillText('Arsenal   2 – 1   Tottenham', 32, 56);

    // Quick score chips
    const chips = ['1–0', '2–0', '2–1', '1–1', '0–1'];
    chips.forEach((c, i) => {
      const cx = 32 + i * 96;
      const active = i === 2;
      drawRoundedRect(ctx, cx, 114, 82, 42, 8);
      ctx.fillStyle = active ? '#0F7A4A' : 'rgba(30,41,59,0.8)';
      ctx.fill();
      ctx.strokeStyle = active ? '#34D399' : 'rgba(148,163,184,0.28)';
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 16px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(c, cx + 41, 135);
    });

    // Value alert badge
    const alertPop = easeOutCubic(Math.max(0, Math.min(1, p * 2 - 0.25)));
    ctx.save();
    ctx.globalAlpha = alertPop;
    drawRoundedRect(ctx, 32, 182, w - 64, 48, 10);
    ctx.fillStyle = 'rgba(245, 158, 11, 0.16)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FCD34D';
    ctx.font = '700 14px system-ui, sans-serif';
    ctx.fillText('⚠ Value Alert: Crowd vs AI', 48, 206);
    ctx.textAlign = 'right';
    ctx.font = '700 12px ui-monospace, monospace';
    ctx.fillText('CROWD ARS 71%  ·  AI DRAW (1–1)', w - 48, 206);
    ctx.restore();

    // Animated crowd consensus bar
    const barW = w - 64;
    const fillProg = easeOutCubic(Math.max(0, Math.min(1, p * 1.9 - 0.1)));
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '700 12px ui-monospace, monospace';
    ctx.fillText('CROWD CONSENSUS', 32, 258);

    drawRoundedRect(ctx, 32, 286, barW, 20, 10);
    ctx.fillStyle = 'rgba(30,41,59,0.85)';
    ctx.fill();

    const wHome = barW * 0.71 * fillProg;
    const wDraw = barW * 0.17 * fillProg;
    const wAway = barW * 0.12 * fillProg;
    ctx.fillStyle = '#10B981';
    ctx.fillRect(32, 286, wHome, 20);
    ctx.fillStyle = '#94A3B8';
    ctx.fillRect(32 + wHome, 286, wDraw, 20);
    ctx.fillStyle = '#3B82F6';
    ctx.fillRect(32 + wHome + wDraw, 286, wAway, 20);

    ctx.fillStyle = '#34D399';
    ctx.font = '700 13px ui-monospace, monospace';
    ctx.fillText('ARS 71%', 32, 318);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#CBD5E1';
    ctx.fillText('DRAW 17%', w / 2, 318);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#60A5FA';
    ctx.fillText('TOT 12%', w - 32, 318);
  } else if (sceneIndex === 3) {
    // Accumulator Builder slip visual
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#34D399';
    ctx.font = '700 12px ui-monospace, monospace';
    ctx.fillText('AI ACCUMULATOR BUILDER  ·  BALANCED', 32, 28);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 24px system-ui, sans-serif';
    ctx.fillText('3-Leg Matchday Slip', 32, 54);

    // Combined odds box
    drawRoundedRect(ctx, w - 168, 28, 136, 56, 10);
    ctx.fillStyle = 'rgba(16,185,129,0.18)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(52,211,153,0.5)';
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#A7F3D0';
    ctx.font = '700 10px ui-monospace, monospace';
    ctx.fillText('EST. ODDS', w - 100, 36);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 24px ui-monospace, monospace';
    ctx.fillText('4.85x', w - 100, 54);

    const legs = [
      { fix: 'Arsenal vs Chelsea', mkt: 'Over 1.5 Goals', odds: '~1.42' },
      { fix: 'Bayern vs Dortmund', mkt: 'BTTS — Yes', odds: '~1.65' },
      { fix: 'Inter vs AC Milan', mkt: 'Home / Draw', odds: '~2.07' },
    ];
    legs.forEach((l, i) => {
      const ly = 112 + i * 74;
      const slide = easeOutCubic(Math.max(0, Math.min(1, p * 2.5 - i * 0.22)));
      ctx.save();
      ctx.globalAlpha = slide;
      drawRoundedRect(ctx, 32 + (1 - slide) * 24, ly, w - 64, 62, 10);
      ctx.fillStyle = 'rgba(15,23,42,0.7)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.09)';
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#34D399';
      ctx.font = '700 11px ui-monospace, monospace';
      ctx.fillText(`LEG ${i + 1}`, 50, ly + 12);

      ctx.fillStyle = '#F8FAFC';
      ctx.font = '700 17px system-ui, sans-serif';
      ctx.fillText(l.fix, 50, ly + 29);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#FCD34D';
      ctx.font = '800 18px ui-monospace, monospace';
      ctx.fillText(l.odds, w - 50, ly + 20);

      ctx.fillStyle = '#94A3B8';
      ctx.font = '600 12px system-ui, sans-serif';
      ctx.fillText(l.mkt, w - 125, ly + 23);
      ctx.restore();
    });
  } else if (sceneIndex === 4) {
    // Scoring tiers + animated cumulative points line chart
    const tiers = [
      { pts: '5 PTS', desc: 'Exact Score', color: '#10B981' },
      { pts: '3 PTS', desc: 'Goal Diff', color: '#38BDF8' },
      { pts: '2 PTS', desc: 'Outcome', color: '#F59E0B' },
    ];
    tiers.forEach((t, i) => {
      const tw = (w - 92) / 3;
      const tx = 32 + i * (tw + 14);
      drawRoundedRect(ctx, tx, 28, tw, 76, 12);
      ctx.fillStyle = 'rgba(15,23,42,0.68)';
      ctx.fill();
      ctx.strokeStyle = `${t.color}66`;
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = t.color;
      ctx.font = '800 26px ui-monospace, monospace';
      ctx.fillText(t.pts, tx + tw / 2, 42);
      ctx.fillStyle = '#CBD5E1';
      ctx.font = '600 13px system-ui, sans-serif';
      ctx.fillText(t.desc, tx + tw / 2, 76);
    });

    // Animated points progression chart
    const gx = 44;
    const gy = 136;
    const gw = w - 88;
    const gh = 178;
    drawRoundedRect(ctx, gx - 12, gy - 12, gw + 24, gh + 40, 12);
    ctx.fillStyle = 'rgba(15,23,42,0.52)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.stroke();

    const data = [0, 2, 7, 10, 15, 18, 23, 28];
    const progress = easeOutCubic(Math.max(0.05, Math.min(1, p * 1.6)));
    const visiblePts = Math.max(2, Math.round(data.length * progress));

    ctx.beginPath();
    for (let i = 0; i < visiblePts; i++) {
      const px = gx + (i / (data.length - 1)) * gw;
      const py = gy + gh - (data[i] / 30) * gh;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = '#10B981';
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.stroke();

    for (let i = 0; i < visiblePts; i++) {
      const px = gx + (i / (data.length - 1)) * gw;
      const py = gy + gh - (data[i] / 30) * gh;
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#34D399';
      ctx.fill();
    }

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#94A3B8';
    ctx.font = '700 12px ui-monospace, monospace';
    ctx.fillText('MY PICKS · CUMULATIVE POINTS', gx, gy + gh + 8);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#FBBF24';
    ctx.fillText('STREAK: 4 IN A ROW', gx + gw, gy + gh + 8);
  } else {
    // Share PNG, WhatsApp, Mini-leagues, Referral rewards
    const actions = [
      { title: 'PNG Slip Export', sub: '1-tap high-res card ready for status', color: '#10B981' },
      { title: 'WhatsApp Share', sub: 'Send picks & invites to friends instantly', color: '#22C55E' },
      { title: 'Friend Mini-Leagues', sub: 'Private tables keyed by invite code', color: '#38BDF8' },
      { title: '+1 Free AI Credit', sub: 'Earned every time a friend joins your link', color: '#F59E0B' },
    ];
    actions.forEach((a, i) => {
      const ay = 28 + i * 80;
      const pop = easeOutCubic(Math.max(0, Math.min(1, p * 2.5 - i * 0.16)));
      ctx.save();
      ctx.globalAlpha = pop;
      drawRoundedRect(ctx, 30, ay + (1 - pop) * 14, w - 60, 66, 12);
      ctx.fillStyle = 'rgba(15,23,42,0.68)';
      ctx.fill();
      ctx.strokeStyle = `${a.color}66`;
      ctx.stroke();

      drawRoundedRect(ctx, 48, ay + 22, 10, 22, 5);
      ctx.fillStyle = a.color;
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 18px system-ui, sans-serif';
      ctx.fillText(a.title, 74, ay + 14);
      ctx.fillStyle = '#94A3B8';
      ctx.font = '500 13px system-ui, sans-serif';
      ctx.fillText(a.sub, 74, ay + 38);
      ctx.restore();
    });
  }

  ctx.restore();
}

export function renderGuideFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  elapsedMs: number,
  showCaptions: boolean,
) {
  const clamped = Math.max(0, Math.min(TOTAL_GUIDE_DURATION_MS - 1, elapsedMs));
  let cursor = 0;
  let sceneIndex = 0;
  let sceneElapsed = 0;
  for (let i = 0; i < GUIDE_SCENES.length; i++) {
    const s = GUIDE_SCENES[i];
    if (clamped < cursor + s.durationMs) {
      sceneIndex = i;
      sceneElapsed = clamped - cursor;
      break;
    }
    cursor += s.durationMs;
  }

  const scene = GUIDE_SCENES[sceneIndex];
  const p = sceneElapsed / scene.durationMs;
  const nowSec = elapsedMs / 1000;

  // Pitch obsidian studio backdrop
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#040C08');
  bg.addColorStop(0.55, '#081811');
  bg.addColorStop(1, '#040A07');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle radial glow animated slowly
  const gx = width * 0.72 + Math.sin(nowSec * 0.4) * 35;
  const gy = height * 0.25 + Math.cos(nowSec * 0.35) * 20;
  const glow = ctx.createRadialGradient(gx, gy, 30, gx, gy, 520);
  glow.addColorStop(0, 'rgba(16, 185, 129, 0.22)');
  glow.addColorStop(1, 'rgba(16, 185, 129, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Pitch center-circle line motif
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(width * 0.5, height * 0.5, 240, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, height * 0.5);
  ctx.lineTo(width, height * 0.5);
  ctx.stroke();
  ctx.restore();

  // Top broadcast hairline
  ctx.fillStyle = scene.accent;
  ctx.fillRect(0, 0, width, 5);

  // Header brand + chapter indicator
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#34D399';
  ctx.font = '800 18px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('ALPHA ODDS', 64, 38);
  ctx.fillStyle = 'rgba(148,163,184,0.85)';
  ctx.font = '600 14px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('OFFICIAL GUIDE', 198, 41);

  drawBadge(
    ctx,
    width - 220,
    34,
    156,
    32,
    scene.chapter.toUpperCase(),
    'rgba(16,185,129,0.14)',
    'rgba(52,211,153,0.42)',
    '#A7F3D0',
  );

  // Left editorial column
  const leftEnter = easeOutCubic(Math.min(1, p * 2.5));
  ctx.save();
  ctx.translate(64, 148 + (1 - leftEnter) * 20);
  ctx.globalAlpha = leftEnter;

  ctx.fillStyle = scene.accent;
  ctx.font = '700 14px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`STEP ${sceneIndex + 1} OF ${GUIDE_SCENES.length}`, 0, 0);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 50px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const headlineLines = wrapText(ctx, scene.headline, 470);
  headlineLines.forEach((line, idx) => {
    ctx.fillText(line, 0, 34 + idx * 58);
  });

  const subY = 34 + headlineLines.length * 58 + 20;
  ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
  ctx.font = '500 22px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const subLines = wrapText(ctx, scene.subtitle, 460);
  subLines.forEach((line, idx) => {
    ctx.fillText(line, 0, subY + idx * 32);
  });

  ctx.restore();

  // Right animated visual stage
  drawSceneVisual(ctx, sceneIndex, p, nowSec, 578, 134, 638, 376);

  // Optional captions strip
  if (showCaptions) {
    drawRoundedRect(ctx, 110, height - 118, width - 220, 56, 12);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.82)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '600 18px system-ui, -apple-system, sans-serif';
    ctx.fillText(scene.caption, width / 2, height - 90);
  }

  // Bottom progress rail across all 6 scenes
  const totalRatio = clamped / TOTAL_GUIDE_DURATION_MS;
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(64, height - 34, width - 128, 6);
  ctx.fillStyle = '#10B981';
  ctx.fillRect(64, height - 34, (width - 128) * totalRatio, 6);
}
