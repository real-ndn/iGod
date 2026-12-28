// ───────────────────────── God's Eye · tour film ─────────────────────────
// The tour as a pre-recorded film, made on real imagery by tools/record-tour.mjs (see the README).
// A film plays smoothly on any device, because nothing has to load mid-flight. God's Eye still narrates
// live, in sync with the picture, and when it ends the live globe is waiting at the last stop.
{
const $ = GE.$, C = Cesium;
const F = (GE.tourFilm = { meta: null, open: false });
const BASE = 'tour/';

F.ready = () => !!(F.meta && F.meta.chapters && F.meta.duration);
// tour.json is a few hundred bytes; the film itself only streams once you tap Tour
F.load = async () => {
  loadVoice();
  try { const m = await GE.fetchJSON(BASE + 'tour.json', { timeout: 8000 }); if (m && m.chapters && m.duration && m.file) F.meta = m; } catch {}
  return F.ready();
};

// ── the recorded narrator ──────────────────────────────────
// Clips are fetched whole (so the service worker keeps them for offline) and played through one audio element,
// which the Tour tap unlocks. Without them, the device's own voice reads the captions as before.
const clips = {}, player = new Audio();
const SILENCE = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==';
let voiced = false; // a clip is partway through
async function loadVoice() {
  try {
    const index = await GE.fetchJSON('narration/index.json', { timeout: 8000 });
    await Promise.all(Object.entries(index).map(async ([name, c]) => {
      const r = await fetch('narration/' + c.file); if (r.ok) clips[name] = { text: c.text, url: URL.createObjectURL(await r.blob()) };
    }));
  } catch {}
}
function unlock() {
  voiced = false;
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
  player.src = SILENCE; const p = player.play(); if (p && p.catch) p.catch(() => {});
}
function narrate(name, text) {
  const clip = clips[name];
  player.pause(); voiced = false;
  if (!GE.prefs.voice) return;
  if (!clip) return GE.milo && GE.milo.speak(text);
  GE.milo && GE.milo.stopVoice();
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
  player.src = clip.url; voiced = true;
  const p = player.play(); if (p && p.catch) p.catch((e) => { if (e.name !== 'AbortError') { voiced = false; GE.milo && GE.milo.speak(clip.text); } });
}
function hush() { player.pause(); GE.milo && GE.milo.stopVoice(); }
player.addEventListener('ended', () => (voiced = false));

const el = () => $('film'), vid = () => $('filmVideo');
let raf = 0, next = 0, idleT = 0, startT = 0, landed = null, warmed = false;
const toEnd = (e) => GE.camera.setView({ destination: C.Cartesian3.fromDegrees(e.lon, e.lat, e.height), orientation: { heading: e.heading, pitch: e.pitch, roll: e.roll || 0 } });
// the last seconds: the live globe loads the closing view behind the film, so it's sharp the moment the film ends
function warm() {
  const m = F.meta; warmed = true; if (!m.end) return;
  GE.viewer.useDefaultRenderLoop = true; toEnd(m.end); GE.scene.requestRender();
}

function caption(c) {
  const cap = $('filmCap');
  if (!c || !c.text) { cap.classList.remove('on'); return; }
  cap.innerHTML = ''; const s = document.createElement('small'); s.textContent = c.eyebrow || '';
  cap.append(s, document.createTextNode(c.text)); cap.classList.add('on');
}
// cues: each stop's caption and its narration line, at the moment the film reaches it
function cues() {
  const v = vid(), m = F.meta; if (!F.open) return;
  while (next < m.chapters.length && v.currentTime >= m.chapters[next].t) {
    const c = m.chapters[next++]; landed = c.name || landed;
    const text = (clips[c.name] && clips[c.name].text) || c.text; caption({ ...c, text });
    if (text) narrate(c.name, text);
  }
  if (!warmed && m.duration - v.currentTime < 8) warm();
  raf = requestAnimationFrame(cues);
}
// the ✕ steps aside while the film plays; a tap or the mouse brings it back for a few seconds
function wake() { const e = el(); e.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => !vid().paused && e.classList.add('idle'), 2600); }
function toggle() {
  const v = vid(), e = el(); wake();
  if (v.paused) { const p = v.play(); if (p && p.catch) p.catch(() => {}); e.classList.remove('paused'); if (voiced && GE.prefs.voice) player.play().catch(() => {}); }
  else { v.pause(); e.classList.add('paused'); hush(); }
}

F.play = () => {
  if (F.open || !F.ready()) return;
  const m = F.meta, e = el(), v = vid();
  unlock(); GE.cam.stop(); GE.cam.set('tour');
  F.open = true; next = 0; landed = null; warmed = false; caption(null);
  e.hidden = false; e.classList.remove('playing', 'paused', 'idle'); requestAnimationFrame(() => e.classList.add('on'));
  const src = BASE + m.file + '?v=' + encodeURIComponent(m.recorded || '');
  if (v.getAttribute('src') !== src) { v.poster = m.poster ? BASE + m.poster : ''; v.src = src; }
  try { v.currentTime = 0; } catch {}
  GE.viewer.useDefaultRenderLoop = false; // the globe rests while the film plays, so the iPad gives it everything
  const p = v.play(); if (p && p.catch) p.catch(() => fallback());
  startT = performance.now(); cancelAnimationFrame(raf); raf = requestAnimationFrame(cues); wake();
  // nothing moving after 12 s (no connection, or the film isn't there): fly the live tour instead
  clearTimeout(F.watch); F.watch = setTimeout(() => { if (F.open && v.currentTime < 0.05) fallback(); }, 12000);
};

function fallback() {
  if (!F.open) return;
  F.close(false, true);
  GE.toast("The tour film didn't load, so here's the live 3D tour instead.", 5000);
  GE.cam.tour({ live: true });
}

// finished: land the live globe exactly where the film ends. Closed early: jump to the stop on screen.
F.close = (finished, quiet) => {
  if (!F.open) return;
  F.open = false; cancelAnimationFrame(raf); clearTimeout(F.watch); clearTimeout(idleT);
  const v = vid(), e = el(), m = F.meta;
  try { v.pause(); } catch {}
  GE.viewer.useDefaultRenderLoop = true;
  if (finished && m.end) {
    toEnd(m.end);
  } else if (!quiet && landed) {
    const p = GE.PLACES.find((x) => x.name === landed); if (p) GE.cam.toPlace(p, { duration: 0 });
  }
  if (!finished) { voiced = false; hush(); }
  caption(null); e.classList.remove('on');
  setTimeout(() => { if (!F.open) e.hidden = true; }, 750);
  if (GE.cam.mode === 'tour') GE.cam.stop();
  GE.scene.requestRender();
  if (finished) {
    const line = clips.outro ? clips.outro.text : 'That was the tour. Tell me where to go next.';
    GE.milo && GE.milo.show(line); narrate('outro', line);
  }
};

F.init = () => {
  const e = el(), v = vid();
  v.addEventListener('playing', () => { e.classList.add('playing'); e.classList.remove('paused'); });
  v.addEventListener('ended', () => F.close(true));
  v.addEventListener('error', () => { if (F.open && v.currentTime < 0.05) fallback(); });
  // a tap brings the ✕ back; with it showing, a tap pauses or carries on. The ✕ ends the tour.
  e.addEventListener('click', (ev) => {
    if (ev.target.closest('#filmClose')) return;
    if (e.classList.contains('idle') && !v.paused) return wake();
    toggle();
  });
  e.addEventListener('pointermove', (ev) => { if (F.open && ev.pointerType === 'mouse') wake(); });
  $('filmClose').onclick = (ev) => { ev.stopPropagation(); F.close(false); };
  addEventListener('keydown', (ev) => { if (!F.open) return; if (ev.key === 'Escape') F.close(false); if (ev.key === ' ') { ev.preventDefault(); toggle(); } });
  // the Tour button or God's Eye stopping the tour also ends the film
  GE.on('camMode', (mode) => { if (F.open && mode !== 'tour') F.close(false); });
  // leaving the app pauses the film; coming back leaves it paused, ready to carry on with a tap
  document.addEventListener('visibilitychange', () => { if (document.hidden && F.open && !v.paused) { v.pause(); e.classList.add('paused'); e.classList.remove('idle'); hush(); } });
};
}
