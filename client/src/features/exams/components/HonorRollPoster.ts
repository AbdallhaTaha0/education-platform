import { formatDurationSeconds, type ExamLeaderboard } from '../types';

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawMedalCrest(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  rank: number,
  color: string,
  fillRgba: string,
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = fillRgba;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = color;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${Math.round(radius * 0.9)}px Cairo, system-ui, sans-serif`;
  ctx.fillStyle = color;
  ctx.fillText(`#${rank}`, cx, cy + 2);
  ctx.restore();
}

function gradeText(grade: string | null, ar: boolean): string {
  if (grade === 'FIRST_SECONDARY') return ar ? 'الصف الأول الثانوي' : '1st Secondary';
  if (grade === 'SECOND_SECONDARY') return ar ? 'الصف الثاني الثانوي' : '2nd Secondary';
  if (grade === 'THIRD_SECONDARY') return ar ? 'الصف الثالث الثانوي' : '3rd Secondary';
  return ar ? 'جميع الصفوف' : 'All Grades';
}

/**
 * Generates a crisp 1080×1350 (4:5 Instagram/Facebook/WhatsApp) branded FAYQ
 * Honor Roll PNG poster on HTML5 Canvas containing ZERO PII (only display name,
 * governorate, score %, points, and time).
 */
export function renderHonorRollCanvas(
  leaderboard: ExamLeaderboard,
  lang: 'ar' | 'en',
): HTMLCanvasElement {
  const ar = lang === 'ar';
  const width = 1080;
  const height = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // FAYQ Obsidian background
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#070a0d');
  bg.addColorStop(0.55, '#0b1016');
  bg.addColorStop(1, '#070a0d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle architectural grid texture
  ctx.strokeStyle = 'rgba(0, 229, 245, 0.045)';
  ctx.lineWidth = 1;
  for (let gx = 60; gx < width; gx += 60) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, height);
    ctx.stroke();
  }
  for (let gy = 60; gy < height; gy += 60) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(width, gy);
    ctx.stroke();
  }

  // Cyan top-center aura + warm gold aura behind #1
  const orbCyan = ctx.createRadialGradient(width / 2, 120, 20, width / 2, 120, 520);
  orbCyan.addColorStop(0, 'rgba(0, 229, 245, 0.20)');
  orbCyan.addColorStop(1, 'rgba(0, 229, 245, 0)');
  ctx.fillStyle = orbCyan;
  ctx.fillRect(0, 0, width, height);

  const orbGold = ctx.createRadialGradient(width / 2, 460, 10, width / 2, 460, 320);
  orbGold.addColorStop(0, 'rgba(245, 158, 11, 0.14)');
  orbGold.addColorStop(1, 'rgba(245, 158, 11, 0)');
  ctx.fillStyle = orbGold;
  ctx.fillRect(0, 0, width, height);

  // Crisp outer frame
  ctx.strokeStyle = 'rgba(0, 229, 245, 0.22)';
  ctx.lineWidth = 2;
  roundRect(ctx, 36, 36, width - 72, height - 72, 32);
  ctx.stroke();

  // Top cyan accent bar
  const topBar = ctx.createLinearGradient(280, 36, width - 280, 36);
  topBar.addColorStop(0, 'rgba(0, 229, 245, 0)');
  topBar.addColorStop(0.5, '#00e5f5');
  topBar.addColorStop(1, 'rgba(0, 229, 245, 0)');
  ctx.strokeStyle = topBar;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(280, 36);
  ctx.lineTo(width - 280, 36);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.direction = ar ? 'rtl' : 'ltr';

  // Brand pill
  ctx.fillStyle = 'rgba(0, 229, 245, 0.12)';
  ctx.strokeStyle = 'rgba(0, 229, 245, 0.45)';
  ctx.lineWidth = 1.5;
  roundRect(ctx, width / 2 - 130, 74, 260, 48, 24);
  ctx.fill();
  ctx.stroke();
  ctx.font = 'bold 23px Cairo, system-ui, sans-serif';
  ctx.fillStyle = '#00e5f5';
  ctx.fillText('FAYQ · فايق', width / 2, 106);

  // Main Headline
  ctx.font = '900 54px Cairo, system-ui, sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(ar ? 'لوحة شرف الأوائل' : 'Honor Roll', width / 2, 190);

  // Exam title (clean 2-line wrap)
  const examTitle = (ar ? leaderboard.titleAr : leaderboard.titleEn).trim();
  ctx.font = 'bold 28px Cairo, system-ui, sans-serif';
  ctx.fillStyle = '#fbbf24';
  const maxTitleWidth = width - 140;
  if (ctx.measureText(examTitle).width <= maxTitleWidth) {
    ctx.fillText(examTitle, width / 2, 242);
  } else {
    const words = examTitle.split(/\s+/);
    let line1 = '';
    let idx = 0;
    while (idx < words.length) {
      const candidate = line1 ? `${line1} ${words[idx]}` : words[idx]!;
      if (ctx.measureText(candidate).width > maxTitleWidth && line1) break;
      line1 = candidate;
      idx++;
    }
    const line2 = words.slice(idx).join(' ');
    ctx.fillText(line1, width / 2, 232);
    if (line2) ctx.fillText(line2, width / 2, 268, maxTitleWidth);
  }

  // Grade & subject subtitle
  const subtitle = [
    gradeText(leaderboard.grade, ar),
    leaderboard.subject ? (ar ? leaderboard.subject.nameAr : leaderboard.subject.nameEn) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  ctx.font = '600 22px Cairo, system-ui, sans-serif';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(subtitle, width / 2, 306);

  // Top 3 staggered podium cards with geometric crests
  const top3 = leaderboard.entries.slice(0, 3);
  const podiumOrder = [
    { entry: top3[1], x: 76, y: 378, w: 290, h: 215, color: '#cbd5e1', fillRgba: 'rgba(203, 213, 225, 0.14)', rank: 2 },
    { entry: top3[0], x: 395, y: 340, w: 290, h: 253, color: '#fbbf24', fillRgba: 'rgba(251, 191, 36, 0.18)', rank: 1 },
    { entry: top3[2], x: 714, y: 396, w: 290, h: 197, color: '#d97706', fillRgba: 'rgba(217, 119, 6, 0.16)', rank: 3 },
  ];

  for (const slot of podiumOrder) {
    if (!slot.entry) continue;
    ctx.fillStyle = 'rgba(17, 24, 34, 0.92)';
    ctx.strokeStyle = slot.color;
    ctx.lineWidth = slot.rank === 1 ? 3 : 2;
    roundRect(ctx, slot.x, slot.y, slot.w, slot.h, 24);
    ctx.fill();
    ctx.stroke();

    const cx = slot.x + slot.w / 2;
    drawMedalCrest(ctx, cx, slot.y + 46, slot.rank === 1 ? 28 : 24, slot.rank, slot.color, slot.fillRgba);

    ctx.textAlign = 'center';
    ctx.font = 'bold 25px Cairo, system-ui, sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(slot.entry.displayName.slice(0, 19), cx, slot.y + (slot.rank === 1 ? 108 : 100));

    ctx.font = '600 18px Cairo, system-ui, sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(slot.entry.governorate || (ar ? 'مصر' : 'Egypt'), cx, slot.y + (slot.rank === 1 ? 138 : 128));

    // Score pill inside podium card
    const pillW = 128;
    const pillH = 44;
    const pillY = slot.y + slot.h - 68;
    ctx.fillStyle = 'rgba(52, 211, 153, 0.14)';
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.45)';
    ctx.lineWidth = 1.5;
    roundRect(ctx, cx - pillW / 2, pillY, pillW, pillH, 22);
    ctx.fill();
    ctx.stroke();

    ctx.font = '900 28px Cairo, system-ui, sans-serif';
    ctx.fillStyle = '#34d399';
    ctx.fillText(`${slot.entry.scorePercent}%`, cx, pillY + 31);

    ctx.save();
    ctx.direction = 'ltr';
    ctx.font = '600 15px Cairo, system-ui, sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(
      `${slot.entry.earnedPoints} / ${slot.entry.totalPoints}`,
      cx,
      slot.y + slot.h - 10,
    );
    ctx.restore();
  }

  // Remaining rows (4..10)
  const rest = leaderboard.entries.slice(3, 10);
  let rowY = 632;
  const rowH = 82;
  for (const entry of rest) {
    ctx.fillStyle = 'rgba(17, 24, 34, 0.72)';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1.5;
    roundRect(ctx, 76, rowY, width - 152, rowH - 12, 16);
    ctx.fill();
    ctx.stroke();

    ctx.font = '900 24px Cairo, system-ui, sans-serif';
    ctx.fillStyle = '#00e5f5';
    ctx.textAlign = ar ? 'right' : 'left';
    ctx.fillText(`#${entry.rank}`, ar ? width - 104 : 104, rowY + 43);

    ctx.font = 'bold 24px Cairo, system-ui, sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(entry.displayName.slice(0, 26), ar ? width - 172 : 172, rowY + 43);

    ctx.font = '600 19px Cairo, system-ui, sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    ctx.fillText(
      `${entry.governorate || (ar ? 'مصر' : 'Egypt')} · ${formatDurationSeconds(entry.timeSpentSeconds)}`,
      width / 2 + (ar ? -110 : 110),
      rowY + 43,
    );

    ctx.font = '900 26px Cairo, system-ui, sans-serif';
    ctx.fillStyle = '#34d399';
    ctx.textAlign = ar ? 'left' : 'right';
    ctx.fillText(`${entry.scorePercent}%`, ar ? 104 : width - 104, rowY + 43);

    rowY += rowH;
  }

  // Footer divider + brand
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(140, height - 118);
  ctx.lineTo(width - 140, height - 118);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.font = 'bold 22px Cairo, system-ui, sans-serif';
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText(
    ar ? 'منصة فايق التعليمية · fayqedu.com' : 'FAYQ Education Platform · fayqedu.com',
    width / 2,
    height - 76,
  );

  return canvas;
}

export function downloadHonorRollPng(leaderboard: ExamLeaderboard, lang: 'ar' | 'en'): void {
  const canvas = renderHonorRollCanvas(leaderboard, lang);
  const link = document.createElement('a');
  link.download = `fayq-honor-roll-${leaderboard.examId.slice(0, 8)}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
