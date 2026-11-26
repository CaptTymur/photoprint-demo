// Procedurally drawn sample pictures: the public demo must not contain anyone's personal photos.
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function sky(ctx, w, h, stops) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  stops.forEach(([p, c]) => g.addColorStop(p, c));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function ridge(ctx, w, h, base, amp, color, r) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, h);
  let y = base;
  for (let x = 0; x <= w; x += w / 60) {
    y += (r() - 0.5) * amp;
    y = Math.max(base - amp * 2.2, Math.min(base + amp * 1.5, y));
    ctx.lineTo(x, y);
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();
}

function sun(ctx, x, y, rad, color) {
  const g = ctx.createRadialGradient(x, y, rad * 0.2, x, y, rad * 3);
  g.addColorStop(0, color);
  g.addColorStop(0.3, color.replace('1)', '0.45)'));
  g.addColorStop(1, color.replace('1)', '0)'));
  ctx.fillStyle = g;
  ctx.fillRect(x - rad * 3, y - rad * 3, rad * 6, rad * 6);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, rad, 0, Math.PI * 2);
  ctx.fill();
}

const PAINTERS = [
  { name: 'sample-mountains.jpg', w: 1800, h: 1200, draw(ctx, w, h) {
    const r = rng(7);
    sky(ctx, w, h, [[0, '#2b1a55'], [0.45, '#d9537a'], [0.75, '#ffb25e'], [1, '#ffe2a8']]);
    sun(ctx, w * 0.68, h * 0.62, 70, 'rgba(255,240,200,1)');
    ridge(ctx, w, h, h * 0.62, 38, '#7a4a86', r);
    ridge(ctx, w, h, h * 0.72, 30, '#4d2f66', r);
    ridge(ctx, w, h, h * 0.84, 22, '#241738', r);
  } },
  { name: 'sample-sea.jpg', w: 1800, h: 1200, draw(ctx, w, h) {
    const r = rng(21);
    sky(ctx, w, h * 0.55, [[0, '#4aa3e0'], [1, '#d6f0ff']]);
    sun(ctx, w * 0.3, h * 0.2, 60, 'rgba(255,255,235,1)');
    const g = ctx.createLinearGradient(0, h * 0.55, 0, h);
    g.addColorStop(0, '#1f7fb5'); g.addColorStop(0.7, '#0f4f7d'); g.addColorStop(1, '#e8d6a8');
    ctx.fillStyle = g; ctx.fillRect(0, h * 0.55, w, h * 0.45);
    ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 3;
    for (let i = 0; i < 70; i++) {
      const y = h * 0.57 + r() * h * 0.33, x = r() * w, l = 30 + r() * 120;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + l, y); ctx.stroke();
    }
    ctx.fillStyle = '#fff'; // sail
    ctx.beginPath(); ctx.moveTo(w * 0.72, h * 0.52); ctx.lineTo(w * 0.72, h * 0.36); ctx.lineTo(w * 0.79, h * 0.52); ctx.fill();
    ctx.fillStyle = '#b5372a'; ctx.fillRect(w * 0.695, h * 0.525, w * 0.1, 10);
  } },
  { name: 'sample-city.jpg', w: 1200, h: 1800, draw(ctx, w, h) {
    const r = rng(99);
    sky(ctx, w, h, [[0, '#070b24'], [0.6, '#27306b'], [1, '#e0705a']]);
    ctx.fillStyle = '#fff';
    for (let i = 0; i < 160; i++) { ctx.globalAlpha = r(); ctx.fillRect(r() * w, r() * h * 0.55, 2, 2); }
    ctx.globalAlpha = 1;
    sun(ctx, w * 0.75, h * 0.18, 46, 'rgba(250,246,220,1)');
    let x = 0;
    while (x < w) {
      const bw = 60 + r() * 110, bh = h * (0.18 + r() * 0.34);
      ctx.fillStyle = '#0b0d1f'; ctx.fillRect(x, h - bh, bw, bh);
      ctx.fillStyle = 'rgba(255,205,110,.9)';
      for (let yy = h - bh + 16; yy < h - 20; yy += 26)
        for (let xx = x + 10; xx < x + bw - 14; xx += 20) if (r() > 0.55) ctx.fillRect(xx, yy, 9, 13);
      x += bw + 6;
    }
  } },
  { name: 'sample-hills.jpg', w: 1800, h: 1200, draw(ctx, w, h) {
    const r = rng(5);
    sky(ctx, w, h, [[0, '#7cc4f2'], [0.7, '#e9f7ff'], [1, '#fff']]);
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    for (let i = 0; i < 6; i++) { const cx = r() * w, cy = h * (0.1 + r() * 0.25);
      for (let k = 0; k < 6; k++) { ctx.beginPath(); ctx.arc(cx + k * 34 - 80, cy + (r() - 0.5) * 24, 34 + r() * 22, 0, 7); ctx.fill(); } }
    ridge(ctx, w, h, h * 0.58, 26, '#8fc98b', r);
    ridge(ctx, w, h, h * 0.7, 22, '#5aa85e', r);
    ridge(ctx, w, h, h * 0.83, 16, '#2f7d43', r);
    ctx.fillStyle = '#1d5a30';
    for (let i = 0; i < 24; i++) { const tx = r() * w, ty = h * (0.82 + r() * 0.14), s = 26 + r() * 30;
      ctx.beginPath(); ctx.moveTo(tx, ty - s * 2); ctx.lineTo(tx - s * 0.6, ty); ctx.lineTo(tx + s * 0.6, ty); ctx.fill(); }
  } },
  { name: 'sample-lights.jpg', w: 1200, h: 1800, draw(ctx, w, h) {
    const r = rng(314);
    sky(ctx, w, h, [[0, '#1a1030'], [1, '#3a1746']]);
    const cols = ['255,194,14', '224,37,27', '255,120,60', '120,200,255', '255,255,255'];
    for (let i = 0; i < 90; i++) {
      const x = r() * w, y = r() * h, rad = 30 + r() * 120, c = cols[Math.floor(r() * cols.length)];
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, `rgba(${c},.55)`); g.addColorStop(0.8, `rgba(${c},.28)`); g.addColorStop(1, `rgba(${c},0)`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rad, 0, 7); ctx.fill();
    }
  } },
];

export function sampleCount() { return PAINTERS.length; }

// Returns a canvas with the i-th sample picture.
export function drawSample(i) {
  const p = PAINTERS[i % PAINTERS.length];
  const c = document.createElement('canvas');
  c.width = p.w; c.height = p.h;
  const ctx = c.getContext('2d');
  p.draw(ctx, p.w, p.h);
  ctx.fillStyle = 'rgba(255,255,255,.75)';
  ctx.font = '600 30px system-ui, sans-serif';
  ctx.fillText('DEMO SAMPLE', 28, p.h - 30);
  return { canvas: c, name: p.name };
}
