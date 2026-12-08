import { el, bus, fmtTime, clamp } from './util.js';
import { icon, ic } from './icons.js';
import { t } from './i18n.js';
import { player } from './player.js';
import { titleOf, artistOf, albumOf, coverBox, setCover } from './meta.js';
import { menuAtButton, songMenuItems, openEqualizer, openEffects, openTagEditor, saveCover } from './dialogs.js';

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const withAlpha = (color, a) => `color-mix(in srgb, ${color} ${Math.round(a * 100)}%, transparent)`;
let paneOpen = false;
export const isPlayerOpen = () => paneOpen;

/* ------------------------------------------------------- canvas helpers */
function fitCanvas(c) {
  const dpr = window.devicePixelRatio || 1, r = c.getBoundingClientRect();
  const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  return { ctx: c.getContext('2d'), w: r.width, h: r.height, dpr };
}
const rrect = (ctx, x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill(); };
const resolve = (() => { const probe = document.createElement('i'); probe.style.display = 'none'; return (c) => { if (!probe.isConnected) document.body.append(probe); probe.style.color = c; return getComputedStyle(probe).color; }; })();

/** The slider whose resting place (0 st / 100 %) is the exact middle. */
function centerSlider(getPos, onPos) {
  const wrap = el('div', { class: 'cslider' });
  const canvas = el('canvas'); wrap.append(canvas);
  const draw = () => {
    const { ctx, w, h, dpr } = fitCanvas(canvas);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    const pad = 14, W = Math.max(1, w - 2 * pad), cy = h / 2, pos = clamp(getPos(), 0, 1);
    const x = pad + W * pos, cx = pad + W / 2;
    ctx.lineCap = 'round'; ctx.lineWidth = 4;
    ctx.strokeStyle = resolve(withAlpha(css('--dim'), 0.35)); ctx.beginPath(); ctx.moveTo(pad, cy); ctx.lineTo(pad + W, cy); ctx.stroke();
    ctx.strokeStyle = css('--accent'); ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(x, cy); ctx.stroke();
    ctx.strokeStyle = css('--dim'); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx, cy - 10); ctx.lineTo(cx, cy + 10); ctx.stroke();
    ctx.fillStyle = css('--accent'); ctx.beginPath(); ctx.arc(x, cy, 10, 0, Math.PI * 2); ctx.fill();
  };
  const at = (e) => { const r = canvas.getBoundingClientRect(); return clamp((e.clientX - r.left - 14) / Math.max(1, r.width - 28), 0, 1); };
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); onPos(at(e)); canvas._drag = true; });
  canvas.addEventListener('pointermove', (e) => { if (canvas._drag) onPos(at(e)); });
  const up = () => { canvas._drag = false; };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  wrap.draw = draw;
  return wrap;
}

/** The loudness strip: playhead fixed in the middle, the wave scrolls past it. */
function waveform() {
  const box = el('div', { class: 'wave-box' });
  const canvas = el('canvas'); box.append(canvas);
  let shown = 0, dragging = null, phase = 0, last = performance.now();
  const N = () => (player.waveform && player.waveform.length) || 240;
  const prog = () => (player.durationMs > 0 ? clamp(player.positionMs / player.durationMs, 0, 1) : 0);
  const draw = () => {
    const now = performance.now(), dt = now - last; last = now;
    const target = dragging ?? prog();
    shown = dragging != null ? dragging : shown + (target - shown) * Math.min(1, dt / 90);
    if (Math.abs(target - shown) < 1e-5) shown = target;
    phase += dt / 1300 * Math.PI * 2;
    const { ctx, w, h, dpr } = fitCanvas(canvas);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    const bars = player.waveform, n = N(), step = 8, barW = step * 0.62, mid = h / 2, maxH = h * 0.96, minH = Math.min(10, maxH), cx = w / 2, pos = shown * n;
    const dur = player.durationMs || 1;
    if (player.loopA >= 0) {
      const a = player.loopA / dur, b = player.loopB > player.loopA ? player.loopB / dur : -1;
      const x1 = cx + (a * n - pos) * step, x2 = b >= 0 ? cx + (b * n - pos) * step : x1 + 3;
      const l = clamp(x1, 0, w), r = clamp(x2, 0, w);
      ctx.fillStyle = resolve(withAlpha(css('--accent'), 0.16)); if (r > l) ctx.fillRect(l, 0, r - l, h);
      ctx.fillStyle = css('--accent');
      if (x1 >= 0 && x1 <= w) ctx.fillRect(x1, 0, 2, h);
      if (b >= 0 && x2 >= 0 && x2 <= w) ctx.fillRect(x2 - 2, 0, 2, h);
    }
    const first = Math.max(0, Math.floor(pos - cx / step - 1)), lastI = Math.min(n - 1, Math.ceil(pos + (w - cx) / step + 1));
    const animated = player.prefs.waveAnimated && player.isPlaying;
    const played = css('--accent'), rest = resolve(withAlpha(css('--text'), 0.28));
    for (let i = first; i <= lastI; i++) {
      const real = bars && bars.length ? bars[i] / 255 : 0.15;
      let hh = clamp((0.15 + (Math.pow(real, 0.8) - 0.15)) * maxH, minH, maxH);
      if (animated) { const d = Math.abs(i + 0.5 - pos); if (d < 10) hh = clamp(hh * (1 + 0.4 * (1 - d / 10) * Math.sin(phase + i * 0.9)), minH, maxH); }
      ctx.fillStyle = i + 0.5 <= pos ? played : rest;
      rrect(ctx, cx + (i + 0.5 - pos) * step - barW / 2, mid - hh / 2, barW, hh, barW / 2);
    }
    ctx.fillStyle = css('--text'); ctx.fillRect(cx - 1, 0, 2, h);
  };
  const frac = (e) => { const r = canvas.getBoundingClientRect(); return clamp(prog() + (e.clientX - r.left - r.width / 2) / (N() * 8), 0, 1); };
  let startX = 0, startP = 0, moved = false;
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); startX = e.clientX; startP = prog(); moved = false; dragging = startP; });
  canvas.addEventListener('pointermove', (e) => { if (dragging == null) return; if (Math.abs(e.clientX - startX) > 3) moved = true; dragging = clamp(startP - (e.clientX - startX) / (N() * 8), 0, 1); });
  canvas.addEventListener('pointerup', (e) => {
    if (dragging == null) return;
    const f = moved ? dragging : frac(e); dragging = null;
    if (player.durationMs > 0) { shown = f; player.seek(f * player.durationMs); }
  });
  canvas.addEventListener('pointercancel', () => { dragging = null; });
  box.draw = draw;
  return box;
}

/* ----------------------------------------------------------- the pane */
export function buildPlayer(root) {
  const head = el('div', { class: 'pane-head' });
  const btnDown = el('button', { class: 'ib', title: t('cd_collapse'), onclick: () => closePlayer() }, ic('down', 26));
  const hTitle = el('b'), hArtist = el('span');
  const btnLyr = el('button', { class: 'ib', title: t('cd_lyrics'), onclick: () => bus.emit('open-lyrics') }, ic('lyrics', 22));
  const btnEq = el('button', { class: 'ib', title: t('menu_equalizer'), onclick: () => openEqualizer() }, ic('eq', 22));
  const btnFx = el('button', { class: 'ib', title: t('menu_effects'), onclick: () => openEffects() }, ic('fx', 22));
  const btnMore = el('button', { class: 'ib', title: t('cd_more'), onclick: () => {
    const s = player.current; if (!s) return;
    menuAtButton(btnMore, [
      { label: t('menu_tag_editor'), icon: 'edit', onClick: () => openTagEditor(s) },
      { label: t('menu_equalizer'), icon: 'eq', onClick: () => openEqualizer() },
      { label: t('menu_effects'), icon: 'fx', onClick: () => openEffects() },
      { label: t('menu_save_cover'), icon: 'image', onClick: () => saveCover(s) },
      { label: t('menu_reveal'), icon: 'reveal', onClick: () => window.wave.song.reveal(s.id) }
    ]);
  } }, ic('more', 22));
  head.append(btnDown, el('div', { class: 'ttl' }, hTitle, hArtist), btnLyr, btnEq, btnFx, btnMore);

  /* left: cover + queue */
  const cover = coverBox(null, { cls: 'np-cover', size: 90 });
  const mTitle = el('h2'), mSub = el('div');
  const qList = el('div', { class: 'queue-list' });
  const qHead = el('h3');
  const left = el('div', { class: 'np-left' }, cover, el('div', { class: 'np-meta' }, mTitle, mSub), el('div', { class: 'queue-box' }, qHead, qList));

  /* right: waveform, times, transport, controls, loop */
  const wave = waveform();
  const tPos = el('span'), tDur = el('span');
  const mkBtn = (name, title, fn, size = 24, cls = 'ib') => el('button', { class: cls, title, onclick: fn }, ic(name, size));
  const bShuffle = mkBtn('shuffle', t('cd_shuffle'), () => player.toggleShuffle());
  const bPrev = mkBtn('prev', t('cd_previous'), () => player.prev(), 28);
  const bBack = mkBtn('rewind', '', () => player.skip(-player.prefs.seekSeconds * 1000), 28);
  const bPlay = el('button', { class: 'play-btn', title: t('cd_play_pause'), onclick: () => player.toggle() });
  const bFwd = mkBtn('forward', '', () => player.skip(player.prefs.seekSeconds * 1000), 28);
  const bNext = mkBtn('next', t('cd_next'), () => player.next(), 28);
  const bRep = mkBtn('repeat', t('cd_repeat'), () => player.cycleRepeat());
  const transport = el('div', { class: 'transport' }, bShuffle, bPrev, bBack, bPlay, bFwd, bNext, bRep);

  const ctl = (label, extraBtn) => {
    const val = el('div', { class: 'val' });
    const reset = el('button', { class: 'ib dim', title: t('cd_reset') }, ic('refresh', 22));
    const minus = el('button', { class: 'ib', title: t('cd_decrease') }, ic('remove', 22));
    const plus = el('button', { class: 'ib', title: t('cd_increase') }, ic('add', 22));
    return { val, reset, minus, plus, extraBtn, label };
  };
  const pitch = ctl(t('pitch')), tempo = ctl(t('tempo'));
  const pitchSlider = centerSlider(() => player.pitchPosition(), (p) => player.setPitchFromPosition(p));
  const tempoSlider = centerSlider(() => player.tempoPosition(), (p) => player.setTempoFromPosition(p));
  const bJoin = el('button', { class: 'ib', title: t('cd_join'), onclick: () => player.updateJoinActive(!player.prefs.joinActive) }, ic('link', 22));
  const block = (c, slider, extra) => el('div', { class: 'ctl' },
    el('div', { class: 'ctl-top' }, el('div', { class: 'lbl' }, c.label), c.val, extra || null, c.reset),
    el('div', { class: 'ctl-bot' }, c.minus, slider, c.plus));
  const pitchBlock = block(pitch, pitchSlider, bJoin), tempoBlock = block(tempo, tempoSlider);
  pitch.reset.onclick = () => player.resetPitch(); tempo.reset.onclick = () => player.resetTempo();
  pitch.minus.onclick = () => player.setPitch(player.pitchSt - 0.1); pitch.plus.onclick = () => player.setPitch(player.pitchSt + 0.1);
  tempo.minus.onclick = () => player.setTempo(player.tempoPct - 1); tempo.plus.onclick = () => player.setTempo(player.tempoPct + 1);

  const bA = el('button', { class: 'loop-btn', title: 'A', onclick: () => player.markA() }, 'A');
  const bB = el('button', { class: 'loop-btn', title: 'B', onclick: () => player.markB() }, 'B');
  const loopInfo = el('span', { class: 'loop-info' });
  const loopRow = el('div', { class: 'loop-row' }, el('div', { class: 'lbl' }, t('loop')), bA, bB, loopInfo, el('div', { class: 'grow' }), el('button', { class: 'ib', title: t('cd_clear_loop'), onclick: () => player.clearLoop() }, ic('close', 22)));

  const right = el('div', { class: 'np-right' }, wave, el('div', { class: 'time-row' }, tPos, tDur), transport, pitchBlock, tempoBlock, loopRow);
  root.replaceChildren(head, el('div', { class: 'np-body' }, left, right));

  /* ---- updaters */
  const updTrack = () => {
    const s = player.current;
    hTitle.textContent = s ? titleOf(s) : t('nothing_playing'); hArtist.textContent = s ? artistOf(s) : '';
    mTitle.textContent = s ? titleOf(s) : t('nothing_playing'); mSub.textContent = s ? `${artistOf(s)} — ${albumOf(s)}` : '';
    setCover(cover, s && s.id, false);
    updQueue();
  };
  const updPlay = () => {
    bPlay.replaceChildren(ic(player.isPlaying ? 'pause' : 'play', 34));
    bShuffle.classList.toggle('on', player.shuffle);
    bRep.replaceChildren(ic(player.repeat === 2 ? 'repeat_one' : 'repeat', 24)); bRep.classList.toggle('on', player.repeat > 0);
  };
  const updParams = () => {
    pitch.val.textContent = (player.pitchSt >= 0 ? '+' : '') + player.pitchSt.toFixed(2);
    tempo.val.textContent = player.tempoPct + '%';
    pitchSlider.draw(); tempoSlider.draw();
  };
  const updPrefs = () => {
    const pm = player.prefs.plusMinus;
    [pitch.minus, pitch.plus, tempo.minus, tempo.plus].forEach((b) => b.classList.toggle('hidden', !pm));
    bJoin.classList.toggle('hidden', !player.prefs.joinButton); bJoin.classList.toggle('on', player.prefs.joinActive);
    bBack.title = t('cd_seek_back', player.prefs.seekSeconds); bFwd.title = t('cd_seek_forward', player.prefs.seekSeconds);
    updParams();
  };
  const updLoop = () => {
    bA.classList.toggle('on', player.loopA >= 0); bB.classList.toggle('on', player.loopB >= 0);
    loopInfo.textContent = player.loopA >= 0 ? fmtTime(player.loopA) + (player.loopB > player.loopA ? ' – ' + fmtTime(player.loopB) : ' – …') : '';
  };
  const updQueue = () => {
    const list = player.upNext();
    const next = list[1];
    qHead.textContent = next ? t('playing_next', titleOf(next)) : t('queue_up_next');
    qList.replaceChildren(...list.map((s, i) => {
      const row = el('div', { class: 'q-item' + (i === 0 ? ' now' : '') },
        i > 0 ? el('span', { class: 'grab', title: t('cd_drag') }, ic('drag', 20)) : el('span', { style: { width: '20px' } }, ic('play', 18)),
        el('div', { class: 'q-t', onclick: () => i > 0 && player.playQueueItem(i) }, el('div', { style: { fontWeight: 600 } }, titleOf(s)), el('div', { class: 'r-sub' }, artistOf(s))),
        i > 0 ? el('button', { class: 'ib sm dim', onclick: () => player.removeFromQueue(i) }, ic('close', 16)) : null);
      const grab = row.querySelector('.grab');
      if (grab && i > 0) grab.addEventListener('pointerdown', (ev) => {
        ev.preventDefault(); grab.setPointerCapture(ev.pointerId);
        const rows = [...qList.children]; let target = i; row.classList.add('dragging');
        const move = (e2) => {
          const y = e2.clientY; let t = target;
          rows.forEach((r, k) => { r.classList.remove('over'); if (k === 0) return; const b = r.getBoundingClientRect(); if (y >= b.top && y < b.bottom) t = k; });
          if (y >= rows[rows.length - 1].getBoundingClientRect().bottom) t = rows.length - 1;
          target = Math.max(1, t); if (target !== i && rows[target]) rows[target].classList.add('over');
        };
        const up = () => {
          grab.removeEventListener('pointermove', move); grab.removeEventListener('pointerup', up); grab.removeEventListener('pointercancel', up);
          row.classList.remove('dragging'); rows.forEach((r) => r.classList.remove('over'));
          if (target !== i) player.moveInQueue(i, target);
        };
        grab.addEventListener('pointermove', move); grab.addEventListener('pointerup', up); grab.addEventListener('pointercancel', up);
      });
      return row;
    }));
  };
  const updTime = () => { tPos.textContent = fmtTime(player.positionMs); tDur.textContent = fmtTime(player.durationMs); };

  bus.on('track', updTrack); bus.on('playstate', updPlay); bus.on('params', updParams); bus.on('prefs', updPrefs); bus.on('theme', updParams);
  bus.on('loop', updLoop); bus.on('queue', updQueue);
  bus.on('tick', () => { if (paneOpen) updTime(); });
  const frame = () => { if (paneOpen) { wave.draw(); } requestAnimationFrame(frame); };
  requestAnimationFrame(frame);
  window.addEventListener('resize', () => { if (paneOpen) { updParams(); } });
  updTrack(); updPlay(); updPrefs(); updLoop(); updTime();
  root._refresh = () => { updTrack(); updPlay(); updPrefs(); updLoop(); updTime(); };
}

export function openPlayer() {
  const root = document.getElementById('player');
  if (!player.current) return;
  paneOpen = true; root.classList.add('open'); root.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => root._refresh && root._refresh());
}
export function closePlayer() {
  const root = document.getElementById('player');
  paneOpen = false; root.classList.remove('open'); root.setAttribute('aria-hidden', 'true');
}
