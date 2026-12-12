// Ventas hechas sin internet: se guardan en la tablet y se suben solas cuando vuelve la conexión.
import { rpc, esErrorDeRed, modoLento, ESPERA_MAX } from "./api.js";

const K = "arena-cola-ventas";
const KE = "arena-cola-errores";
const KS = "arena-cola-subidas"; // ventas ya subidas: se siguen mostrando un rato por si la lista del servidor viene atrasada
const leer = (k) => { try { return JSON.parse(localStorage.getItem(k)) || []; } catch { return []; } };
const escribir = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin espacio */ } window.dispatchEvent(new Event("arena-cola")); };

export const leerCola = () => leer(K);
export const leerErrores = () => leer(KE);
export const idLocal = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

// Intenta guardar en el servidor; si no hay internet o está lento, la deja en la cola de la tablet
// (se sube sola después; nunca se repite porque cada venta lleva su id_local).
const recordarSubida = (v) => escribir(KS, [...leer(KS).filter((x) => x.id_local !== v.id_local && Date.now() - x.subida_en < 30 * 60000), { ...v, subida_en: Date.now() }]);
export async function venderSeguro(p) {
  const venta = { ...p, id_local: p.id_local || idLocal(), hecha_en: p.hecha_en || new Date().toISOString() };
  const aLaCola = () => { if (!leer(K).some((x) => x.id_local === venta.id_local)) escribir(K, [...leer(K), venta]); return { enLinea: false, lento: navigator.onLine !== false }; };
  if (modoLento()) { aLaCola(); setTimeout(() => subirCola().then((n) => n && window.dispatchEvent(new Event("arena-subidas"))), 50); return { enLinea: false, lento: true }; }
  const pedido = rpc("registrar_venta", { p: venta }).then(() => { recordarSubida(venta); return { enLinea: true }; });
  try {
    const r = await Promise.race([pedido, new Promise((res) => setTimeout(() => res(null), ESPERA_MAX))]);
    if (r) return r;
    pedido.then(() => escribir(K, leer(K).filter((x) => x.id_local !== venta.id_local))).catch(() => {});
    return aLaCola();
  } catch (e) {
    if (!esErrorDeRed(e)) throw e;
    return aLaCola();
  }
}

let subiendo = false;
// Sube en orden lo que quedó guardado. Si el servidor rechaza una (no por falta de internet), la aparta para revisarla.
export async function subirCola() {
  if (subiendo || !leer(K).length) return 0;
  subiendo = true;
  let subidas = 0;
  try {
    for (;;) {
      const cola = leer(K);
      if (!cola.length) break;
      const v = cola[0];
      try { await rpc("registrar_venta", { p: v }); subidas++; recordarSubida(v); }
      catch (e) {
        if (esErrorDeRed(e)) break;
        escribir(KE, [...leer(KE), { ...v, error: e.message }]);
      }
      escribir(K, leer(K).filter((x) => x.id_local !== v.id_local));
    }
  } finally { subiendo = false; }
  return subidas;
}

export const descartarError = (id) => escribir(KE, leer(KE).filter((x) => x.id_local !== id));

// Las ventas de la cola, con la forma de una venta normal, para mostrarlas y sumarlas en la caja
const comoVenta = (sinSubir) => (v) => ({ ...v, id: v.id_local, fecha: new Date(v.hecha_en).toLocaleDateString("en-CA", { timeZone: "America/Bogota" }), creado_en: v.hecha_en, anulada: false, debe: v.debe || 0, sinSubir });
export const ventasDeLaCola = (fecha) => {
  const enCola = leer(K);
  const ids = new Set(enCola.map((v) => v.id_local));
  return [...enCola.map(comoVenta(true)), ...leer(KS).filter((v) => !ids.has(v.id_local) && Date.now() - v.subida_en < 30 * 60000).map(comoVenta(false))]
    .filter((v) => !fecha || v.fecha === fecha);
};
