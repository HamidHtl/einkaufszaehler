import * as L from './logic.js';

const KEY = 'einkaufszaehler';
const $ = id => document.getElementById(id);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

const CAMERA = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>';

let view = 'month';
let rowPhotoId = null;
let state = load();
let editingId = null;
let draftPhoto = '';
let photoJob = Promise.resolve();

function load() {
  const raw = localStorage.getItem(KEY);
  if (!raw) return L.emptyState();
  try {
    return L.parseBackup(raw);
  } catch {
    // Unlesbare Daten aufheben statt beim nächsten Speichern zu überschreiben.
    localStorage.setItem(KEY + '-defekt', raw);
    setTimeout(() => toast('Gespeicherte Daten waren unlesbar und wurden beiseitegelegt.'));
    return L.emptyState();
  }
}

// Erst speichern, dann übernehmen: bei vollem Speicher bleibt der alte Stand.
function commit(next) {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    toast('Speicher voll. Die Änderung wurde nicht gespeichert.');
    return false;
  }
  state = next;
  render();
  return true;
}

let toastTimer;
function toast(text) {
  const el = $('toast');
  el.textContent = text;
  if (el.matches(':popover-open')) el.hidePopover();
  el.showPopover();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.hidePopover(), 3500);
}

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function button(className, text, label, onclick) {
  const b = el('button', { type: 'button', className, textContent: text, onclick });
  b.setAttribute('aria-label', label);
  return b;
}

function productRow({ product, count }) {
  const thumb = button('thumb', '', `Foto für ${product.name} wählen`, () => {
    rowPhotoId = product.id;
    $('row-photo').click();
  });
  if (product.photo) thumb.append(el('img', { src: product.photo, alt: '' }));
  else thumb.innerHTML = CAMERA;
  thumb.dataset.key = 'photo-' + product.id;
  const info = el('button', { type: 'button', className: 'info', onclick: () => openProduct(product.id) },
    el('span', { className: 'name', textContent: product.name }),
    el('span', { className: 'count', textContent: count }));
  info.setAttribute('aria-label', `${product.name}, ${count} Mal gekauft, bearbeiten`);
  const minus = button('minus', '−', `${product.name} um eins verringern`,
    () => commit(L.removeLatest(state, product.id, view, Date.now())));
  minus.disabled = count === 0;
  minus.dataset.key = 'minus-' + product.id;
  const plus = button('plus', '+1', `${product.name} um eins erhöhen`,
    () => commit(L.addPurchase(state, product.id, Date.now(), uid())));
  plus.dataset.key = 'plus-' + product.id;
  return el('li', { className: 'row' }, thumb, info, minus, plus);
}

function priceRow({ product, count, sum, mixed }) {
  const input = el('input', { type: 'text', inputMode: 'decimal', value: priceText(product.priceCents) });
  input.setAttribute('aria-label', `Preis für ${product.name} in Euro`);
  input.dataset.key = 'price-' + product.id;
  // Erst bei "change" übernehmen, nicht bei jedem Tastendruck.
  input.onchange = () => {
    const cents = L.parsePrice(input.value);
    if (cents === undefined) {
      input.value = priceText(product.priceCents);
      toast('Bitte einen Preis wie 1,19 eingeben.');
      return;
    }
    // Neu zeichnen erst nach dem Fokuswechsel, damit ein Tipp auf "Fertig" ankommt.
    setTimeout(() => commit(L.updateProduct(state, product.id, { priceCents: cents })));
  };
  const detail = `${count} × gekauft` + (mixed ? ', teils anderer Preis' : '');
  return el('li', { className: 'price-row' },
    el('span', { className: 'info' },
      el('span', { className: 'name', textContent: product.name }),
      el('span', { className: 'muted small', textContent: detail })),
    input,
    el('span', { textContent: '€' }),
    el('span', { className: 'price-sum', textContent: L.formatEuro(sum) }));
}

const priceText = cents => (cents === null ? '' : (cents / 100).toFixed(2).replace('.', ','));

function render() {
  const data = L.summarize(state, view, Date.now());
  const focused = document.activeElement?.dataset?.key;
  $('view-month').setAttribute('aria-pressed', view === 'month');
  $('view-all').setAttribute('aria-pressed', view === 'all');
  $('summary').textContent = `${data.count} Mal gekauft ${view === 'month' ? 'in diesem Monat' : 'insgesamt'}`;
  $('total').textContent = $('price-total').textContent = L.formatEuro(data.total);
  $('list').replaceChildren(...data.rows.map(productRow));
  $('price-list').replaceChildren(...data.rows.map(priceRow));
  $('empty').hidden = data.rows.length > 0;
  if (focused) document.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
}

function openProduct(id) {
  editingId = id;
  const p = state.products.find(x => x.id === id);
  draftPhoto = p?.photo ?? '';
  photoJob = Promise.resolve();
  $('product-title').textContent = p ? 'Produkt bearbeiten' : 'Neues Produkt';
  $('name').value = p?.name ?? '';
  $('price').value = p ? priceText(p.priceCents) : '';
  $('photo').value = '';
  $('photo-text').textContent = draftPhoto ? 'Foto ändern' : 'Foto aufnehmen oder wählen';
  $('product-error').textContent = '';
  $('delete').hidden = !p;
  $('product-dialog').showModal();
}

// Quadratisch zuschneiden und auf 256 px verkleinern, damit der Speicher reicht.
async function shrinkPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = el('canvas', { width: 256, height: 256 });
    canvas.getContext('2d').drawImage(img,
      (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 256, 256);
    return canvas.toDataURL('image/jpeg', 0.8);
  } finally {
    URL.revokeObjectURL(url);
  }
}

$('photo').onchange = () => {
  const file = $('photo').files[0];
  if (!file) return;
  photoJob = shrinkPhoto(file).then(
    data => { draftPhoto = data; $('photo-text').textContent = 'Foto ausgewählt, tippen zum Ändern'; },
    () => { $('product-error').textContent = 'Dieses Bild kann nicht gelesen werden.'; });
};

// Ein festes Eingabefeld: es übersteht das Neuzeichnen, wenn man aus der Kamera zurückkommt.
$('row-photo').onchange = async () => {
  const file = $('row-photo').files[0];
  const id = rowPhotoId;
  $('row-photo').value = '';
  if (!file) return;
  try {
    const photo = await shrinkPhoto(file);
    commit(L.updateProduct(state, id, { photo }));
  } catch {
    toast('Dieses Bild kann nicht gelesen werden.');
  }
};

$('product-form').onsubmit = async e => {
  e.preventDefault();
  await photoJob;
  const name = $('name').value.trim();
  const priceCents = L.parsePrice($('price').value);
  if (!name) { $('product-error').textContent = 'Bitte einen Namen eingeben.'; return; }
  if (priceCents === undefined) { $('product-error').textContent = 'Bitte einen Preis wie 1,19 eingeben.'; return; }
  if (!$('product-dialog').open) return;
  const fields = { name, priceCents, photo: draftPhoto };
  const next = editingId ? L.updateProduct(state, editingId, fields) : L.addProduct(state, fields, uid());
  if (commit(next)) {
    $('product-dialog').close();
    navigator.storage?.persist?.();
  }
};

function confirmAction(text, yes, action) {
  $('confirm-text').textContent = text;
  $('confirm-yes').textContent = yes;
  $('confirm-yes').onclick = () => { $('confirm-dialog').close(); action(); };
  $('confirm-dialog').showModal();
}

$('delete').onclick = () => {
  const p = state.products.find(x => x.id === editingId);
  const n = state.purchases.filter(k => k.productId === editingId).length;
  confirmAction(`„${p.name}“ und ${n === 1 ? 'den 1 gespeicherten Kauf' : `alle ${n} gespeicherten Käufe`} dazu löschen? Das lässt sich nicht rückgängig machen.`,
    'Löschen', () => { if (commit(L.deleteProduct(state, p.id))) $('product-dialog').close(); });
};

$('export').onclick = async () => {
  const name = `einkaeufe-${new Date().toLocaleDateString('sv')}.json`;
  const file = new File([JSON.stringify(state)], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ files: [file] }); return; }
    catch (err) { if (err.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(file);
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};

$('import').onchange = async () => {
  const file = $('import').files[0];
  $('import').value = '';
  if (!file) return;
  let next;
  try { next = L.parseBackup(await file.text()); }
  catch (err) { toast(err.message); return; }
  confirmAction(`Alle jetzigen Daten durch die Sicherung ersetzen (${next.products.length} Produkte, ${next.purchases.length} Käufe)?`,
    'Ersetzen', () => { if (commit(next)) { $('backup-dialog').close(); toast('Sicherung wiederhergestellt.'); } });
};

$('view-month').onclick = () => { view = 'month'; render(); };
$('view-all').onclick = () => { view = 'all'; render(); };
$('add').onclick = () => openProduct(null);
$('open-prices').onclick = () => $('prices-dialog').showModal();
$('open-backup').onclick = () => $('backup-dialog').showModal();
for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => b.closest('dialog').close();
// Monatswechsel bei lange geöffneter App und Änderungen aus einem zweiten Fenster.
document.addEventListener('visibilitychange', () => {
  // Nicht neu zeichnen, während ein Preis halb getippt ist.
  if (!document.hidden && !document.activeElement?.closest('#price-list')) render();
});
addEventListener('storage', e => { if (e.key === KEY) { state = load(); render(); } });

render();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js');
