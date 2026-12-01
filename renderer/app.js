const $ = (id) => document.getElementById(id);

function h(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function row(t) {
  const r = h('div', 'row');
  r.draggable = true;
  r.title = t.path + '\n(doble clic: usar como tema actual)';
  r.append(h('span', 'grip', '⋮⋮'), h('span', 't', t.title + (t.artist ? ' – ' + t.artist : '')),
    h('span', 'g', t.label), h('span', 'k', t.key), h('span', 'b', t.bpm + ' BPM'));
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

function setServato(found) {
  $('dot').classList.toggle('on', found);
  $('serato').textContent = found ? 'Serato conectado' : 'Serato no detectado';
  $('pick').classList.toggle('hidden', found);
}

$('root').addEventListener('change', (e) => window.api.setRoot(e.target.value));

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
  res.classList.toggle('hidden', !r.length);
  r.forEach((t) => {
    const d = h('div', 'res-row', t.title + (t.artist ? ' – ' + t.artist : ''));
    d.append(h('span', 'res-k', (t.key || '–') + ' · ' + (t.bpm || '–') + ' BPM'));
    d.addEventListener('click', () => choose(t));
    res.append(d);
  });
}
q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(doSearch, 120); });
q.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && first) choose(first);
  if (e.key === 'Escape') { q.value = ''; res.classList.add('hidden'); }
});

$('pick').addEventListener('click', () => window.api.pickSerato());
$('range').addEventListener('change', (e) => window.api.setRange(parseFloat(e.target.value)));
$('pin').addEventListener('click', (e) => {
  const on = !e.target.classList.contains('active');
  e.target.classList.toggle('active', on);
  e.target.textContent = on ? 'Fijada encima' : 'Fijar encima';
  window.api.pin(on);
});

let disabled = new Set();
function drawGenres(genres) {
  const box = $('glist');
  box.replaceChildren();
  genres.forEach((g) => {
    const c = h('label', 'chip' + (disabled.has(g) ? ' off' : ''));
    const cb = h('input');
    cb.type = 'checkbox';
    cb.checked = !disabled.has(g);
    cb.addEventListener('change', () => {
      cb.checked ? disabled.delete(g) : disabled.add(g);
      c.classList.toggle('off', !cb.checked);
      window.api.setGenres([...disabled]);
    });
    c.append(cb, document.createTextNode(g));
    box.append(c);
  });
}

window.api.onStatus((s) => {
  setServato(s.found);
  if (s.found && !s.session) $('note').textContent = 'No detecto el tema automáticamente. Búscalo arriba para ver sugerencias.';
});

window.api.onLibrary((l) => {
  setServato(l.found);
  $('range').value = String(l.range);
  disabled = new Set(l.disabled);
  drawGenres(l.genres);
  const sel = $('root');
  sel.replaceChildren();
  [['auto', 'Automático' + (l.rootName ? ' (' + l.rootName + ')' : '')], ['none', 'Ninguno'], ...l.tops.map((n) => [n, n])]
    .forEach(([v, t]) => { const o = h('option', null, t); o.value = v; sel.append(o); });
  sel.value = l.rootCfg;
  if (!l.found) {
    $('lib').textContent = '';
    $('note').textContent = 'No encontré la carpeta _Serato_ en ~/Music ni en tus discos externos.';
    return;
  }
  $('lib').textContent = l.count + ' temas';
  $('note').textContent = l.noData ? l.noData + ' temas no tienen tonalidad o BPM analizados en Serato y no se sugerirán.' : '';
});

window.api.onNow(({ current, same, other, missing }) => {
  $('title').textContent = current.title;
  $('sub').textContent = (current.artist ? current.artist + ' · ' : '') + current.label;
  $('key').textContent = current.key || '–';
  $('bpm').textContent = current.bpm ? current.bpm + ' BPM' : '– BPM';
  const none = missing ? 'Este tema no tiene tonalidad o BPM analizados en Serato.' : 'No hay temas compatibles con este rango.';
  fill('same', same, none);
  fill('other', other, none);
  $('n1').textContent = '– ' + same.length + ' sugerencias';
  $('n2').textContent = '– ' + other.length + ' sugerencias';
});

window.api.onMissing((m) => {
  $('title').textContent = m.name;
  $('sub').textContent = 'Este tema no está en la biblioteca de Serato todavía.';
  $('key').textContent = '–';
  $('bpm').textContent = '– BPM';
  fill('same', [], 'Analiza el tema en Serato y vuelve a cargarlo.');
  fill('other', [], 'Analiza el tema en Serato y vuelve a cargarlo.');
});

const now = $('now');
['dragover', 'dragenter'].forEach((ev) => now.addEventListener(ev, (e) => { e.preventDefault(); now.classList.add('over'); }));
now.addEventListener('dragleave', () => now.classList.remove('over'));
now.addEventListener('drop', (e) => {
  e.preventDefault();
  now.classList.remove('over');
  const f = e.dataTransfer.files[0];
  if (f) window.api.setCurrent(window.api.pathForFile(f));
});

fill('same', [], 'Busca el tema que está sonando para ver sugerencias.');
fill('other', [], 'Busca el tema que está sonando para ver sugerencias.');
