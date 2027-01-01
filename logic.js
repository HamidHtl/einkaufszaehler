// Reine Datenlogik ohne DOM. Alle Funktionen geben einen neuen Zustand zurück.
export const emptyState = () => ({ version: 1, products: [], purchases: [] });

export function addProduct(state, { name, priceCents, photo }, id) {
  return { ...state, products: [...state.products, { id, name, priceCents, photo }] };
}

export function updateProduct(state, id, patch) {
  const products = state.products.map(p => (p.id === id ? { ...p, ...patch } : p));
  let { purchases } = state;
  // Käufe ohne Preis bekommen den ersten Preis nachträglich.
  if (patch.priceCents != null) {
    purchases = purchases.map(k => (k.productId === id && k.cents === null ? { ...k, cents: patch.priceCents } : k));
  }
  return { ...state, products, purchases };
}

export function deleteProduct(state, id) {
  return {
    ...state,
    products: state.products.filter(p => p.id !== id),
    purchases: state.purchases.filter(k => k.productId !== id),
  };
}

export function addPurchase(state, productId, ts, id) {
  const product = state.products.find(p => p.id === productId);
  if (!product) return state;
  return { ...state, purchases: [...state.purchases, { id, productId, ts, cents: product.priceCents }] };
}

function inView(ts, view, now) {
  if (view === 'all') return true;
  const a = new Date(ts);
  const b = new Date(now);
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
}

export function removeLatest(state, productId, view, now) {
  let latest = null;
  for (const k of state.purchases) {
    if (k.productId === productId && inView(k.ts, view, now) && (!latest || k.ts >= latest.ts)) latest = k;
  }
  return latest ? { ...state, purchases: state.purchases.filter(k => k !== latest) } : state;
}

export function summarize(state, view, now) {
  const rows = state.products.map(product => {
    const list = state.purchases.filter(k => k.productId === product.id && inView(k.ts, view, now));
    return {
      product,
      count: list.length,
      sum: list.reduce((n, k) => n + (k.cents ?? 0), 0),
      mixed: list.some(k => k.cents !== product.priceCents),
    };
  });
  return {
    rows,
    count: rows.reduce((n, r) => n + r.count, 0),
    total: rows.reduce((n, r) => n + r.sum, 0),
  };
}

// Cent-Betrag, null bei leerer Eingabe, undefined bei ungültiger Eingabe.
export function parsePrice(text) {
  const t = String(text).replace('€', '').trim().replace(',', '.');
  if (t === '') return null;
  if (!/^\d{1,6}(\.\d{0,2})?$/.test(t)) return undefined;
  return Math.round(Number(t) * 100);
}

export const formatEuro = cents => (cents / 100).toFixed(2).replace('.', ',') + ' €';

const isCents = v => v === null || (Number.isInteger(v) && v >= 0);
const isText = v => typeof v === 'string' && v.length > 0;

export function parseBackup(text) {
  const fail = () => { throw new Error('Das ist keine gültige Sicherungsdatei.'); };
  let data;
  try { data = JSON.parse(text); } catch { fail(); }
  if (data?.version !== 1 || !Array.isArray(data.products) || !Array.isArray(data.purchases)) fail();
  const ids = new Set();
  const products = data.products.map(p => {
    if (!isText(p?.id) || ids.has(p.id) || !isText(p.name) || !isCents(p.priceCents)) fail();
    if (typeof p.photo !== 'string' || (p.photo !== '' && !p.photo.startsWith('data:image/'))) fail();
    ids.add(p.id);
    return { id: p.id, name: p.name, priceCents: p.priceCents, photo: p.photo };
  });
  const purchases = data.purchases.map(k => {
    if (!isText(k?.id) || !ids.has(k.productId) || !Number.isFinite(k.ts) || !isCents(k.cents)) fail();
    return { id: k.id, productId: k.productId, ts: k.ts, cents: k.cents };
  });
  return { version: 1, products, purchases };
}
