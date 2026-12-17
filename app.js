'use strict';
{
const $ = id => document.getElementById(id);
const API = 'https://generativelanguage.googleapis.com/v1beta';

/* ---------- Escenarios ---------- */
const SCENES = [
  {id:'nursery', name:'Cuarto de bebé', hint:'Canasta de mimbre en estante de madera',
   bg:'linear-gradient(160deg,#efe4d6,#c9a57c)',
   p:'Draped over the rim of a woven wicker basket on a light natural-wood shelf in a calm, cozy nursery. In the soft-focus background: neatly folded muslin blankets in cream and beige and a wooden baby toy. Warm soft daylight from a side window, gentle shadows, Scandinavian minimalist style.'},
  {id:'crib', name:'Cuna y mantita', hint:'Sobre sábanas de lino en una cuna',
   bg:'linear-gradient(160deg,#f6eee8,#d9c3b5)',
   p:'Neatly arranged on soft linen bedding inside a white wooden crib, with a knitted blanket and a small plush toy nearby, morning sunlight, airy and tender mood.'},
  {id:'table', name:'Mesa de madera', hint:'Luz natural de ventana',
   bg:'linear-gradient(160deg,#e9d2b0,#9b6b43)',
   p:'Placed on a warm oak wooden table next to a bright window, a ceramic vase with dried flowers and a linen cloth as props, natural soft light, lifestyle editorial look.'},
  {id:'flatlay', name:'Flat lay', hint:'Vista cenital sobre lino',
   bg:'linear-gradient(160deg,#f4efe8,#d8cdbf)',
   p:'Top-down flat lay on textured beige linen fabric, styled with a few small complementary props (dried flowers, a wooden toy, a ribbon) with generous negative space, even soft diffused light.'},
  {id:'white', name:'Fondo blanco', hint:'Estilo tienda online',
   bg:'linear-gradient(160deg,#ffffff,#e9e9e9)',
   p:'Pure seamless white studio background for an e-commerce listing, product centered and fully visible, soft natural contact shadow, bright even studio lighting.'},
  {id:'marble', name:'Mármol y plantas', hint:'Elegante y limpio',
   bg:'linear-gradient(160deg,#f2f2f0,#b9c2b5)',
   p:'On a white marble surface with a small green plant and soft shadows of leaves, clean bright premium boutique look.'},
  {id:'garden', name:'Exterior', hint:'Jardín con sol de tarde',
   bg:'linear-gradient(160deg,#f6e2b3,#7fa36b)',
   p:'Outdoors in a garden on a picnic blanket over green grass, golden hour sunlight, blurred trees in the background, fresh and cheerful.'},
  {id:'custom', name:'Personalizado', hint:'Escribe tu propia escena',
   bg:'repeating-linear-gradient(135deg,#ffe3d9 0 10px,#fff 10px 20px)', p:''},
];
const RATIOS = [['4:5','Instagram 4:5'],['1:1','Cuadrada'],['9:16','Historia'],['3:4','Vertical 3:4'],['16:9','Horizontal']];
const COUNTS = [1,2,3,4];

/* ---------- Estado ---------- */
const S = {
  key: '', model: 'gemini-3.1-flash-image',
  photos: [], scene: 'nursery', ratio: '4:5', count: 2,
};
try { Object.assign(S, JSON.parse(localStorage.getItem('pixela') || '{}')); } catch {}
const save = () => { try { localStorage.setItem('pixela', JSON.stringify({key:S.key, model:S.model, scene:S.scene, ratio:S.ratio, count:S.count, desc:$('desc').value})); } catch {} };
if (!SCENES.some(s => s.id === S.scene)) S.scene = 'nursery';

/* ---------- Utilidades ---------- */
const toast = t => {
  const e = $('toast'); const host = $('viewer').open ? $('viewer') : document.body;
  if (e.parentNode !== host) host.appendChild(e);
  e.textContent = t; e.style.display = 'block';
  clearTimeout(toast.t); toast.t = setTimeout(() => e.style.display = 'none', 3500);
};
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const blobToB64 = b => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = ko; r.readAsDataURL(b); });
const b64ToBlob = (b64, type) => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], {type: type || 'image/png'}); };

async function shrink(file, max = 1600) {
  const bmp = await createImageBitmap(file, {imageOrientation: 'from-image'}).catch(() => null);
  let src = bmp;
  if (!src) { src = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = URL.createObjectURL(file); }); }
  const w0 = src.width || src.naturalWidth, h0 = src.height || src.naturalHeight, s = Math.min(1, max / Math.max(w0, h0));
  const c = document.createElement('canvas'); c.width = Math.round(w0 * s); c.height = Math.round(h0 * s);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return new Promise(ok => c.toBlob(ok, 'image/jpeg', .9));
}

/* ---------- Base de datos local (galería) ---------- */
const db = new Promise((ok, ko) => {
  const r = indexedDB.open('pixela', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('shots', {keyPath: 'id'});
  r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
});
const tx = async (mode, fn) => { const d = await db; return new Promise((ok, ko) => { const t = d.transaction('shots', mode), st = t.objectStore('shots'); const r = fn(st); t.oncomplete = () => ok(r?.result); t.onerror = () => ko(t.error); }); };
const putShot = s => tx('readwrite', st => st.put(s));
const delShot = id => tx('readwrite', st => st.delete(id));
const allShots = () => tx('readonly', st => st.getAll());

/* ---------- Gemini ---------- */
function buildPrompt(sceneText, extra, desc, nPhotos) {
  return [
    `You are a professional product photographer and retoucher. ${nPhotos > 1 ? `The ${nPhotos} attached photos show the same product(s) from different angles.` : 'The attached photo shows the product(s).'}`,
    desc ? `The product: ${desc}.` : '',
    'Create a NEW photorealistic, high-end commercial lifestyle product photograph of exactly these product(s) for an online store.',
    'CRITICAL: keep every product IDENTICAL to the photo — same count, shape, proportions, materials, fabric texture, colors, every printed pattern and illustration, any text printed on it, seams, edges and trim. Do not redraw, simplify, recolor, add or remove details from the products.',
    'You may change the arrangement (folded, draped, overlapping, stacked), camera angle, setting, props, styling and lighting.',
    `Scene: ${sceneText}`,
    extra ? `Additional directions: ${extra}` : '',
    'Photographic style: shot on a full-frame camera with a 50mm lens, natural soft light, realistic shadows, shallow depth of field with the products in sharp focus, clean balanced composition, true-to-life colors. No people, no hands, no added text, logos or watermarks.',
  ].filter(Boolean).join('\n');
}

async function callGemini(parts, ratio, signal, withConfig = true) {
  if (!S.key) throw new Error('Falta tu clave de API. Ve a Ajustes.');
  const body = {contents: [{role: 'user', parts}], generationConfig: {responseModalities: ['IMAGE', 'TEXT']}};
  if (withConfig && ratio) body.generationConfig.imageConfig = {aspectRatio: ratio};
  const r = await fetch(`${API}/models/${encodeURIComponent(S.model)}:generateContent`, {
    method: 'POST', signal,
    headers: {'Content-Type': 'application/json', 'x-goog-api-key': S.key},
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const m = j.error?.message || `Error ${r.status}`;
    if (withConfig && r.status === 400 && /imageConfig|aspect/i.test(m)) return callGemini(parts, ratio, signal, false);
    if (r.status === 429) {
      if (/limit:\s*0\b|free_tier|FreeTier/i.test(m)) throw new Error('Tu clave de Google no tiene saldo para crear imágenes. Activa la facturación en aistudio.google.com (Ajustes → Facturación) y vuelve a intentarlo.');
      throw new Error('Límite de uso de Google alcanzado. Espera un minuto y vuelve a intentarlo. (' + m.slice(0, 120) + ')');
    }
    if (r.status === 400 && /API key/i.test(m)) throw new Error('La clave de API no es válida. Revísala en Ajustes.');
    throw new Error(m);
  }
  const cand = j.candidates?.[0], ps = cand?.content?.parts || [];
  const im = ps.find(p => p.inlineData || p.inline_data);
  if (!im) {
    const why = cand?.finishReason || j.promptFeedback?.blockReason;
    const t = ps.find(p => p.text)?.text;
    throw new Error(why && /SAFETY|PROHIBITED|BLOCK/i.test(why) ? 'Google bloqueó esta imagen por sus filtros. Prueba otra foto o escenario.' : (t ? t.slice(0, 160) : 'El modelo no devolvió imagen. Inténtalo de nuevo.'));
  }
  const d = im.inlineData || im.inline_data;
  return b64ToBlob(d.data, d.mimeType || d.mime_type);
}

async function photoParts(blobs) {
  return Promise.all(blobs.map(async b => ({inlineData: {mimeType: b.type || 'image/jpeg', data: await blobToB64(b)}})));
}

/* ---------- Vista: Crear ---------- */
function renderPhotos() {
  $('thumbs').innerHTML = S.photos.map((p, i) => `<div class="th"><img src="${p.url}" alt="Foto ${i + 1}"><button data-i="${i}" aria-label="Quitar foto">✕</button></div>`).join('');
  $('drop').classList.toggle('has', S.photos.length > 0);
  $('add').hidden = S.photos.length >= 3;
  $('add').querySelector('strong').textContent = S.photos.length ? 'Añadir otro ángulo' : 'Sube la foto de tu producto';
}
async function addFiles(files) {
  for (const f of [...files].filter(f => f.type.startsWith('image/')).slice(0, 3 - S.photos.length)) {
    try { const b = await shrink(f); S.photos.push({blob: b, url: URL.createObjectURL(b)}); }
    catch { toast('No se pudo leer una de las fotos'); }
  }
  renderPhotos();
}
$('add').onclick = () => $('pick').click();
$('pick').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
$('thumbs').onclick = e => { const b = e.target.closest('button'); if (!b) return; const [p] = S.photos.splice(+b.dataset.i, 1); URL.revokeObjectURL(p.url); renderPhotos(); };
const drop = $('drop');
drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); addFiles(e.dataTransfer.files); });
addEventListener('paste', e => { if (e.clipboardData?.files?.length) addFiles(e.clipboardData.files); });

function renderChoices() {
  $('scenes').innerHTML = SCENES.map(s => `<button class="sc${s.id === S.scene ? ' on' : ''}" data-id="${s.id}"><i style="background:${s.bg}"></i><b>${s.name}</b><small>${s.hint}</small></button>`).join('');
  $('ratios').innerHTML = RATIOS.map(([v, n]) => `<button data-v="${v}" class="${v === S.ratio ? 'on' : ''}">${n}</button>`).join('');
  $('counts').innerHTML = COUNTS.map(n => `<button data-v="${n}" class="${n === S.count ? 'on' : ''}">${n}</button>`).join('');
  $('custom').hidden = S.scene !== 'custom';
}
$('scenes').onclick = e => { const b = e.target.closest('.sc'); if (!b) return; S.scene = b.dataset.id; renderChoices(); save(); if (S.scene === 'custom') $('custom').focus(); };
$('ratios').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.ratio = b.dataset.v; renderChoices(); save(); };
$('counts').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.count = +b.dataset.v; renderChoices(); save(); };
$('desc').value = S.desc || '';
$('desc').onchange = save;

const arCss = r => r.replace(':', '/');
let busy = false;
$('go').onclick = async () => {
  if (busy) return;
  if (!S.photos.length) return toast('Primero sube una foto de tu producto');
  if (!S.key) { toast('Añade tu clave de API de Gemini'); return show('ajustes'); }
  const sc = SCENES.find(s => s.id === S.scene);
  const sceneText = S.scene === 'custom' ? $('custom').value.trim() : sc.p;
  if (!sceneText) return toast('Describe tu escenario personalizado');
  busy = true; $('go').disabled = true; $('go').textContent = 'Creando…';
  const prompt = buildPrompt(sceneText, $('extra').value.trim(), $('desc').value.trim(), S.photos.length);
  const parts = [{text: prompt}, ...await photoParts(S.photos.map(p => p.blob))];
  const job = {scene: sc.name, ratio: S.ratio, prompt, src: S.photos[0].blob, photos: S.photos.map(p => p.blob)};
  $('results').innerHTML = '';
  await Promise.all(Array.from({length: S.count}, () => runOne(parts, job, $('results'), 'prepend')));
  busy = false; $('go').disabled = false; $('go').textContent = 'Crear fotos';
};

async function runOne(parts, job, into, where = 'prepend') {
  const card = document.createElement('div');
  card.className = 'res load'; card.style.setProperty('--ar', arCss(job.ratio));
  card.innerHTML = '<div class="st"><div class="spin"></div>Creando tu foto…<br>(10–30 s)</div>';
  into[where](card);
  try {
    const out = await callGemini(parts, job.ratio);
    const shot = {id: Date.now() + '-' + Math.random().toString(36).slice(2, 7), created: Date.now(), scene: job.scene, ratio: job.ratio, prompt: job.prompt, src: job.src, photos: job.photos, out};
    await putShot(shot).catch(() => {});
    fillCard(card, shot);
    renderGallery();
    return shot;
  } catch (err) {
    card.className = 'res err';
    card.innerHTML = `<div class="st">${esc(err.message)}</div>`;
  }
}
function fillCard(card, shot) {
  const url = URL.createObjectURL(shot.out);
  const b = document.createElement('button');
  b.className = 'res'; b.style.setProperty('--ar', arCss(shot.ratio));
  b.innerHTML = `<img src="${url}" alt="Foto creada: ${esc(shot.scene)}">`;
  b.onclick = () => openViewer(shot);
  card.replaceWith(b);
}

/* ---------- Galería ---------- */
async function renderGallery() {
  const shots = (await allShots().catch(() => [])).sort((a, b) => b.created - a.created);
  const g = $('gallery'); g.innerHTML = '';
  $('gempty').hidden = shots.length > 0;
  for (const s of shots) { const ph = document.createElement('div'); g.appendChild(ph); fillCard(ph, s); }
}

/* ---------- Visor ---------- */
let cur = null, urls = [];
function openViewer(shot) {
  cur = shot; urls.forEach(URL.revokeObjectURL);
  urls = [URL.createObjectURL(shot.out), URL.createObjectURL(shot.src)];
  $('vafter').src = urls[0]; $('vbefore').src = urls[1];
  $('vslide').value = 0; $('cmp').style.setProperty('--p', '0%');
  $('vinfo').textContent = `${shot.scene} · ${shot.ratio} · ${new Date(shot.created).toLocaleDateString('es', {day: 'numeric', month: 'short'})}`;
  $('vfix').value = '';
  if (!$('viewer').open) $('viewer').showModal();
}
$('vclose').onclick = () => $('viewer').close();
$('vslide').oninput = e => $('cmp').style.setProperty('--p', e.target.value + '%');
$('vsave').onclick = async () => {
  const ext = (cur.out.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
  const file = new File([cur.out], `pixela-${cur.id}.${ext}`, {type: cur.out.type});
  if (navigator.canShare?.({files: [file]})) {
    try { await navigator.share({files: [file], title: 'Foto de producto'}); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast('Foto descargada');
};
$('vdel').onclick = async () => {
  await delShot(cur.id).catch(() => {}); $('viewer').close(); toast('Foto eliminada'); renderGallery();
};
async function variant(parts, ratio, btn, label) {
  btn.disabled = true; const t = btn.textContent; btn.textContent = label;
  try {
    const out = await callGemini(parts, ratio);
    const shot = {...cur, id: Date.now() + '-' + Math.random().toString(36).slice(2, 7), created: Date.now(), out};
    await putShot(shot).catch(() => {});
    renderGallery(); openViewer(shot); toast('¡Lista!');
  } catch (e) { toast(e.message); }
  btn.disabled = false; btn.textContent = t;
}
$('vagain').onclick = async () => {
  const photos = cur.photos || [cur.src];
  variant([{text: cur.prompt}, ...await photoParts(photos)], cur.ratio, $('vagain'), 'Creando…');
};
$('vfixgo').onclick = async () => {
  const fix = $('vfix').value.trim(); if (!fix) return toast('Escribe qué quieres cambiar');
  const text = `Edit the first image (a product photo): ${fix}.\nKeep the products exactly identical to the second image (the original product photo): same prints, colors, shape and details. Keep everything else as is unless asked. Photorealistic.`;
  variant([{text}, ...await photoParts([cur.out, cur.src])], cur.ratio, $('vfixgo'), '…');
};

/* ---------- Ajustes ---------- */
$('key').value = S.key;
const fillModels = list => {
  const sel = $('model');
  const ms = list?.length ? list : [{id: S.model, name: S.model}];
  if (!ms.some(m => m.id === S.model)) S.model = (ms.find(m => m.id === 'gemini-3.1-flash-image') || ms.find(m => /flash-image/.test(m.id)) || ms[0]).id;
  sel.innerHTML = ms.map(m => `<option value="${esc(m.id)}"${m.id === S.model ? ' selected' : ''}>${esc(m.name)}${m.name !== m.id ? ' — ' + esc(m.id) : ''}</option>`).join('');
};
fillModels(null);
$('model').onchange = e => { S.model = e.target.value; save(); };
async function loadModels(quiet) {
  if (!S.key) return;
  try {
    const r = await fetch(`${API}/models?pageSize=1000`, {headers: {'x-goog-api-key': S.key}});
    const j = await r.json();
    if (!r.ok) throw new Error(j.error?.message || 'Clave no válida');
    const list = (j.models || []).filter(m => /image/i.test(m.name) && !/imagen/i.test(m.name) && (m.supportedGenerationMethods || []).includes('generateContent'))
      .map(m => ({id: m.name.replace(/^models\//, ''), name: m.displayName || m.name}));
    fillModels(list); save();
    $('keymsg').textContent = `✓ Clave correcta. ${list.length} modelos de imagen disponibles.`;
    $('credit').textContent = 'Conectado';
  } catch (e) {
    $('keymsg').textContent = '✕ ' + e.message; $('credit').textContent = '';
    if (!quiet) toast('No se pudo comprobar la clave');
  }
}
$('test').onclick = () => { S.key = $('key').value.trim(); save(); $('keymsg').textContent = 'Comprobando…'; loadModels(); };
$('wipe').onclick = async () => {
  if ($('wipe').dataset.sure !== '1') { $('wipe').dataset.sure = '1'; $('wipe').textContent = 'Toca otra vez para confirmar'; setTimeout(() => { $('wipe').dataset.sure = ''; $('wipe').textContent = 'Borrar toda la galería'; }, 4000); return; }
  await tx('readwrite', st => st.clear()).catch(() => {});
  $('wipe').dataset.sure = ''; $('wipe').textContent = 'Borrar toda la galería'; renderGallery(); toast('Galería borrada');
};
let installEvt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('install').hidden = false; });
$('install').onclick = async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $('install').hidden = true; };

/* ---------- Navegación ---------- */
function show(v) {
  document.querySelectorAll('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  scrollTo(0, 0);
}
document.querySelector('.tabs').onclick = e => { const b = e.target.closest('button'); if (b) show(b.dataset.v); };

/* ---------- Inicio ---------- */
renderPhotos(); renderChoices(); renderGallery(); loadModels(true);
if (!S.key) $('credit').textContent = 'Sin clave de API';
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
