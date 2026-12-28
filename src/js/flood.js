// ───────────────────────── God's Eye · flood memory ─────────────────────────
// Mark a wash crossing, then log how high the water (or its mud line) got after a storm.
// Everything stays on this device: text in localStorage, photos in IndexedDB. No signal needed.
{
const C = Cesium, $ = GE.$, F = GE.fmt;
const LEVELS = [['Dry', '#7be3b5'], ['Mud or puddles', '#d9c19a'], ['Ankle', '#8fd8ff'], ['Knee', '#ffc95c'], ['Waist', '#ff8f45'], ['Higher', '#ff4d3a']];
const RAIN = ['Not sure', 'None here', 'Light', 'Hard'];
const FL = (GE.flood = { spots: GE.store.get('floodSpots', []), ds: null });
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
// these are records people can't re-create, so a failed save is said out loud (GE.store stays quiet)
function save() {
  try { localStorage.setItem('ge.floodSpots', JSON.stringify(FL.spots)); return true; }
  catch { GE.toast('Not saved: this browser is blocking storage or is out of room.', 7000); return false; }
}

// ── photos ─────────────────────────────────────────────────
const idb = () => new Promise((ok, no) => { const r = indexedDB.open('ge-flood', 1); r.onupgradeneeded = () => r.result.createObjectStore('photos'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const photos = async (mode, fn) => {
  const db = await idb();
  try { return await new Promise((ok, no) => { const tx = db.transaction('photos', mode), req = fn(tx.objectStore('photos')); tx.oncomplete = () => ok(req.result); tx.onerror = tx.onabort = () => no(tx.error); }); }
  finally { db.close(); }
};
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const k = Math.min(1, 1280 / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('photo'))), 'image/jpeg', 0.8));
  } finally { URL.revokeObjectURL(url); }
}

// ── map markers and list ───────────────────────────────────
const worst = (s) => s.obs.reduce((m, o) => Math.max(m, o.level), -1);
function draw() {
  FL.ds.entities.removeAll();
  for (const s of FL.spots) {
    const w = worst(s), e = FL.ds.entities.add({ position: C.Cartesian3.fromDegrees(s.lon, s.lat),
      point: { pixelSize: 14, color: C.Color.fromCssColorString(w < 0 ? '#c9d3e3' : LEVELS[w][1]), outlineColor: C.Color.fromCssColorString('#5aa9ff'), outlineWidth: 3, heightReference: C.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: 2.5e6 } });
    e.ge = { kind: 'flood', id: s.id };
  }
  const list = $('floodList');
  list.replaceChildren(...FL.spots.map((s) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = `${s.name} · ${s.obs.length}`; b.onclick = () => { GE.ui.sheet(null); FL.show(s.id, true); }; return b; }));
  GE.scene.requestRender();
}
FL.enable = (on) => { FL.ds.show = on; GE.scene.requestRender(); };

FL.addAt = (p) => {
  const name = prompt('Name this crossing', p.name || 'Wash crossing'); if (name == null) return;
  const s = { id: uid(), name: name.trim() || 'Wash crossing', lat: p.lat, lon: p.lon, obs: [] };
  FL.spots.push(s); if (!save()) return FL.spots.pop();
  GE.prefs.flood = true; GE.savePrefs(); GE.emit('prefs'); FL.enable(true); draw(); FL.show(s.id);
};

FL.show = (id, fly) => {
  const s = FL.spots.find((x) => x.id === id); if (!s) return;
  GE.sel = { name: s.name, lat: s.lat, lon: s.lon }; if (GE.pin) GE.pin.show = false; GE.emit('sel');
  const last = s.obs[s.obs.length - 1], w = worst(s);
  GE.ui.openCard({ key: 'fd' + s.id, kind: 'Flood memory', kc: 'var(--ice)', title: s.name, sub: 'Your records on this device. Not a flood warning.',
    facts: [['Records', String(s.obs.length)], ['Highest seen', w < 0 ? '—' : LEVELS[w][0]], last ? ['Latest', LEVELS[last.level][0], '', new Date(last.t).toLocaleDateString()] : null],
    acts: [{ label: 'Log water', pri: true, fn: () => logForm(s) }, s.obs.length ? { label: 'History', icon: 'history', fn: () => history(s) } : null,
      { label: 'Delete', icon: 'x', fn: () => remove(s) }],
    coords: [s.lat, s.lon] });
  if (fly) GE.cam.flyTo({ lon: s.lon, lat: s.lat, pitch: -45, range: 600 });
};
async function remove(s) {
  if (!confirm(`Delete "${s.name}" and its ${s.obs.length} records?`)) return;
  const before = FL.spots; FL.spots = before.filter((x) => x !== s); if (!save()) { FL.spots = before; return; }
  for (const o of s.obs) if (o.photo) photos('readwrite', (st) => st.delete(o.id)).catch(() => {});
  GE.ui.closeCard(); draw();
}

// ── panel: log a record, or read the history ───────────────
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
let urls = [];
function close() { $('floodPanel').hidden = true; $('floodPanel').replaceChildren(); urls.forEach(URL.revokeObjectURL); urls = []; }
function open(title, ...kids) {
  close(); $('floodPanel').append(el('header', {}, el('b', { textContent: title }), el('button', { type: 'button', className: 'pill', textContent: 'Close', onclick: close })), ...kids);
  $('floodPanel').hidden = false;
}
function chips(labels, start) {
  const box = el('div', { className: 'chips' }); let value = start;
  labels.forEach((t, i) => box.append(el('button', { type: 'button', className: 'chip', textContent: t, onclick: () => { value = i; sync(); } })));
  const sync = () => [...box.children].forEach((b, i) => b.setAttribute('aria-pressed', i === value)); sync();
  return { box, get: () => value };
}
function logForm(s) {
  const level = chips(LEVELS.map((l) => l[0]), -1), rain = chips(RAIN, 0);
  const now = new Date(), when = el('input', { type: 'datetime-local', value: new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16) });
  const note = el('input', { type: 'text', placeholder: 'Note (optional)', maxLength: 200 });
  const file = el('input', { type: 'file', accept: 'image/*' });
  const go = el('button', { type: 'button', className: 'pill pri', textContent: 'Save record' });
  go.onclick = async () => {
    if (level.get() < 0) return GE.toast('Pick how high the water got.');
    go.disabled = true;
    const o = { id: uid(), t: Date.parse(when.value) || Date.now(), level: level.get(), rain: RAIN[rain.get()], note: note.value.trim(), photo: false };
    if (file.files[0]) {
      try { const blob = await shrink(file.files[0]); await photos('readwrite', (st) => st.put(blob, o.id)); o.photo = true; }
      catch { GE.toast('The photo could not be saved. Saving the rest of the record.', 6000); }
    }
    s.obs.push(o); s.obs.sort((a, b) => a.t - b.t);
    if (!save()) { s.obs.splice(s.obs.indexOf(o), 1); go.disabled = false; return; }
    close(); draw(); FL.show(s.id);
  };
  open(s.name, el('p', { className: 'warn', textContent: 'Never walk or drive into moving water for a photo.' }),
    el('label', { textContent: 'How high (water or mud line)' }), level.box, el('label', { textContent: 'Rain here' }), rain.box,
    el('label', { textContent: 'When' }), when, el('label', { textContent: 'Photo (optional)' }), file, note, go);
}
function history(s) {
  const rows = [...s.obs].reverse().map((o) => {
    const row = el('div', { className: 'rec' }, el('b', { textContent: LEVELS[o.level][0] }), el('small', { textContent: `${new Date(o.t).toLocaleString()} · Rain: ${o.rain}` }));
    if (o.note) row.append(el('span', { textContent: o.note }));
    if (o.photo) photos('readonly', (st) => st.get(o.id)).then((blob) => { if (!blob || !row.isConnected) return; const src = URL.createObjectURL(blob); urls.push(src); row.append(el('img', { src, alt: 'Crossing photo' })); }).catch(() => {});
    return row;
  });
  open(s.name, ...rows);
}
function backup() {
  if (!FL.spots.length) return GE.toast('No crossings to export yet.');
  const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(FL.spots, null, 2)], { type: 'application/json' })), download: 'flood-memory.json' });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

FL.init = () => {
  FL.ds = new C.CustomDataSource('flood'); GE.viewer.dataSources.add(FL.ds); FL.ds.show = GE.prefs.flood;
  $('floodAdd').onclick = () => { const p = GE.sel || GE.viewCenter(); if (!p) return GE.toast('Zoom in on a crossing first.'); GE.ui.sheet(null); FL.addAt({ lat: p.lat, lon: p.lon, name: p.name }); };
  $('floodExport').onclick = backup;
  draw();
};
}
