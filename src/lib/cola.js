// Ventas hechas sin internet: se guardan en la tablet y se suben solas cuando vuelve la conexión.
import { rpc, esErrorDeRed } from "./api.js";

const K = "arena-cola-ventas";
const KE = "arena-cola-errores";
const leer = (k) => { try { return JSON.parse(localStorage.getItem(k)) || []; } catch { return []; } };
const escribir = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin espacio */ } window.dispatchEvent(new Event("arena-cola")); };

export const leerCola = () => leer(K);
export const leerErrores = () => leer(KE);
export const idLocal = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

// Intenta guardar en el servidor; si no hay internet, la deja en la cola de la tablet.
export async function venderSeguro(p) {
  const venta = { ...p, id_local: p.id_local || idLocal(), hecha_en: p.hecha_en || new Date().toISOString() };
  try {
    await rpc("registrar_venta", { p: venta });
    return { enLinea: true };
  } catch (e) {
    if (!esErrorDeRed(e)) throw e;
    escribir(K, [...leer(K), venta]);
    return { enLinea: false };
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
      try { await rpc("registrar_venta", { p: v }); subidas++; }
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
export const ventasDeLaCola = (fecha) => leer(K)
  .map((v) => ({ ...v, id: v.id_local, fecha: new Date(v.hecha_en).toLocaleDateString("en-CA", { timeZone: "America/Bogota" }), creado_en: v.hecha_en, anulada: false, debe: v.debe || 0, sinSubir: true }))
  .filter((v) => !fecha || v.fecha === fecha);
