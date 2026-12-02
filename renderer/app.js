const $ = (id) => document.getElementById(id);

function h(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function btn(label, cls, fn) {
  const b = h('button', cls, label);
  b.addEventListener('click', fn);
  return b;
}
function setKey(el, key) {
  el.textContent = key || '–';
  if (key) { el.dataset.n = parseInt(key, 10); el.dataset.m = key.slice(-1); }
  else { delete el.dataset.n; delete el.dataset.m; }
}
function badge(key) {
  const b = h('span', 'kb');
  setKey(b, key);
  return b;
}

let S = null, upd = {}, dismissed = false, modalOpen = false;
const RANGES = [0.08, 0.10, 0.16];
const same = (a, b) => Math.abs(a - b) < 1e-6;

// ---------- Listas de sugerencias ----------
function row(t) {
  const r = h('div', 'row');
  r.draggable = true;
  r.title = 'Arrástralo a tu programa de DJ · doble clic: usar como tema actual';
  const main = h('div', 'rmain');
  main.append(h('div', 't', t.title), h('div', 'g', (t.artist ? t.artist + ' · ' : '') + t.label));
  r.append(h('span', 'grip', '⋮⋮'), main, badge(t.key), h('span', 'b', t.bpm + ' BPM'));
  r.addEventListener('dragstart', (e) => { e.preventDefault(); window.api.drag(t.path); });
  r.addEventListener('dblclick', () => window.api.setCurrent(t.path));
  return r;
}
function fill(id, tracks, msg) {
  const box = $(id);
  box.replaceChildren();
  if (!tracks.length) box.append(h('div', 'empty', msg));
  tracks.forEach((t) => box.append(row(t)));
}

window.api.onNow(({ current, same: s, other, missing }) => {
  $('title').textContent = current.title;
  $('sub').textContent = (current.artist ? current.artist + ' · ' : '') + current.label;
  setKey($('key'), current.key);
  $('bpm').textContent = current.bpm ? current.bpm + ' BPM' : '– BPM';
  const none = missing ? 'Este tema no tiene tonalidad o BPM analizados.' : 'No hay temas compatibles con este rango.';
  fill('same', s, none);
  fill('other', other, none);
  $('n1').textContent = '– ' + s.length + ' sugerencias';
  $('n2').textContent = '– ' + other.length + ' sugerencias';
});

window.api.onMissing((m) => {
  $('title').textContent = m.name;
  $('sub').textContent = 'Este tema no está en tu biblioteca todavía.';
  setKey($('key'), null);
  $('bpm').textContent = '– BPM';
  fill('same', [], 'Agrega la librería que lo contiene en Configuración.');
  fill('other', [], 'Agrega la librería que lo contiene en Configuración.');
});

// ---------- Buscador ----------
const q = $('q'), res = $('res');
let timer, first = null;
function choose(t) {
  window.api.setCurrent(t.path);
  q.value = '';
  res.classList.add('hidden');
}
async function doSearch() {
  const r = await window.api.search(q.value);
  first = r[0] || null;
  res.replaceChildren();
  res.classList.toggle('hidden', !q.value.trim());
  if (!r.length) res.append(h('div', 'empty', 'Sin resultados en tus librerías.'));
  r.forEach((t) => {
    const d = h('div', 'res-row');
    d.append(h('span', 't', t.title + (t.artist ? ' – ' + t.artist : '')), badge(t.key), h('span', 'b', (t.bpm || '–') + ' BPM'));
    d.addEventListener('click', () => choose(t));
    res.append(d);
  });
}
q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(doSearch, 120); });
q.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && first) choose(first);
  if (e.key === 'Escape') { q.value = ''; res.classList.add('hidden'); q.blur(); }
});
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'f') { e.preventDefault(); q.focus(); q.select(); }
  if (e.key === 'Escape' && modalOpen) closeModal();
});
document.addEventListener('click', (e) => { if (!e.target.closest('.search')) res.classList.add('hidden'); });

// ---------- Estado general ----------
function renderBanner() {
  const b = $('banner');
  b.replaceChildren();
  const show = (S && S.update && !dismissed) || upd.downloading;
  b.classList.toggle('hidden', !show);
  if (!show) return;
  if (upd.downloading) { b.append(h('span', null, 'Descargando la nueva versión… se abrirá el instalador cuando termine.')); return; }
  b.append(h('span', null, 'Hay una nueva versión de KeyMatch: ' + S.update.version),
    btn('Descargar e instalar', 'btn', () => window.api.installUpdate()),
    btn('Después', 'ghost', () => { dismissed = true; renderBanner(); }));
}

function renderDecks() {
  const box = $('decks');
  box.replaceChildren();
  S.decks.forEach((d) => {
    const c = h('div', 'dchip' + (d.ref ? ' ref' : ''));
    c.title = d.pinned ? 'Fijado: clic para volver a seguir el último tema cargado' : 'Clic para sugerir a partir de este deck';
    c.append(h('span', 'dn', 'DECK ' + d.deck), badge(d.key), h('span', 't', d.title));
    c.addEventListener('click', () => window.api.pinDeck(d.deck));
    box.append(c);
  });
}

function renderState(s) {
  S = s;
  const apps = $('apps');
  apps.replaceChildren();
  if (!s.apps.length) {
    const a = h('div', 'app off');
    a.append(h('span', 'dot'), document.createTextNode('Sin programa DJ detectado'));
    apps.append(a);
  }
  s.apps.forEach((n) => {
    const a = h('div', 'app');
    a.append(h('span', 'dot'), document.createTextNode(n + ' conectado'));
    apps.append(a);
  });
  $('libpill').textContent = s.libs.length ? s.total + ' temas' : 'Sin librerías';

  const r = $('range');
  r.replaceChildren();
  const vals = [...RANGES];
  if (!RANGES.some((x) => same(x, s.settings.range))) vals.push(s.settings.range);
  vals.sort((a, b) => a - b).forEach((v) => {
    const b = h('button', same(v, s.settings.range) ? 'active' : '', '±' + Math.round(v * 100) + '%');
    b.addEventListener('click', () => window.api.setting('range', v));
    r.append(b);
  });

  const empty = !s.libs.length;
  $('empty').classList.toggle('hidden', !empty);
  $('lists').classList.toggle('hidden', empty);

  const hist = $('hist');
  hist.replaceChildren();
  s.history.slice(-8).forEach((t, i, arr) => {
    const c = h('div', 'hchip' + (i === arr.length - 1 ? ' cur' : ''));
    c.title = t.title;
    c.append(badge(t.key), h('span', 't', t.title));
    c.addEventListener('click', () => window.api.setCurrent(t.path));
    hist.append(c);
  });
  if (!s.history.length) hist.append(h('span', 'tip', 'Aquí verás los temas que vas encadenando.'));

  renderNote();
  renderDecks();
  renderBanner();
  if (modalOpen) renderSettings();
}

function renderNote() {
  if (!S) return;
  const n = $('note');
  const off = S.libs.filter((l) => l.status === 'offline');
  if (S.s4Error) { n.textContent = 'No pude leer la base de Serato 4: ' + S.s4Error; return; }
  if (off.length) { n.textContent = 'Librería sin conexión: ' + off.map((l) => l.name).join(', ') + '. ¿Está conectado el disco?'; return; }
  if (S.noKey) {
    n.textContent = S.noKey + ' temas no tienen tonalidad en Serato y no se sugieren. Analízalos en Serato: selecciónalos, clic derecho → Analizar archivos.';
    return;
  }
  n.textContent = S.noBpm ? S.noBpm + ' temas sin BPM (ni en el título ni en Serato) no se sugieren.' : '';
}

window.api.onState(renderState);
window.api.onProgress((p) => { $('libpill').textContent = 'Analizando ' + p.done + ' / ' + p.total; });
window.api.onUpdate((u) => { upd = { ...upd, ...u }; renderBanner(); if (modalOpen) renderSettings(); });

// ---------- Configuración ----------
function sec(title, desc) {
  const s = h('div', 'sec');
  s.append(h('h3', null, title));
  if (desc) s.append(h('p', null, desc));
  return s;
}

function renderSettings() {
  const body = $('sheet-body');
  body.replaceChildren();
  const a = sec('Carpetas', 'Tu biblioteca de Serato 4 se lee sola. Aquí puedes agregar más carpetas de back ups (con _Serato_ o solo música).');
  S.libs.forEach((l) => {
    const r = h('div', 'lib');
    const li = h('div', 'li');
    const n = h('div', 'ln', l.name);
    n.append(h('span', 'tag', l.kind === 'serato4' ? 'Serato 4 · automática' : l.kind === 'serato' ? 'Serato' : 'Música'));
    if (l.status !== 'ok') n.append(h('span', 'tag warn', l.status === 'offline' ? 'sin conexión' : 'error'));
    li.append(n, h('div', 'lp', l.count + ' temas · ' + l.path));
    r.append(li);
    if (l.kind !== 'serato4') r.append(btn('Quitar', 'ghost small danger', () => window.api.removeLib(l.path)));
    a.append(r);
  });
  a.append(btn('+ Agregar carpeta', 'btn', () => window.api.addLibs()));
  body.append(a);

  const u = sec('Actualizaciones', 'KeyMatch versión ' + S.version);
  const status = upd.error ? upd.error : S.update ? 'Hay una versión nueva: ' + S.update.version : upd.manual && upd.checked ? 'Tienes la última versión.' : '';
  const r3 = h('div', 'row2');
  r3.append(S.update ? btn('Descargar e instalar ' + S.update.version, 'btn', () => window.api.installUpdate())
    : btn('Buscar actualizaciones', 'ghost', () => window.api.checkUpdate()));
  if (status) r3.append(h('span', 'tip', status));
  const r4 = h('label', 'row2');
  const auto = h('input');
  auto.type = 'checkbox';
  auto.checked = S.settings.autoUpdate;
  auto.addEventListener('change', () => window.api.setting('autoUpdate', auto.checked));
  r4.append(auto, h('span', null, 'Buscar actualizaciones automáticamente'));
  u.append(r3, r4);
  body.append(u);
}

function closeModal() { modalOpen = false; $('modal').classList.add('hidden'); }
$('gear').addEventListener('click', () => { modalOpen = true; $('modal').classList.remove('hidden'); if (S) renderSettings(); });
$('close').addEventListener('click', closeModal);
$('modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
$('add1').addEventListener('click', () => window.api.addLibs());
$('hclear').addEventListener('click', () => window.api.historyClear());

fill('same', [], 'Busca el tema que está sonando para ver sugerencias.');
fill('other', [], 'Busca el tema que está sonando para ver sugerencias.');
q.focus();
