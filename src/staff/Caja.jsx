import React, { useState, useMemo } from "react";
import { venderSeguro, leerCola, idLocal } from "../lib/cola.js";
import { rest, rpc, funcion, reservasDelDia, fmtMoney, horaBonita, hoyYMD, precioCancha, esErrorDeRed } from "../lib/api.js";
import { Modal, Confirmar, Billetes, Plata, CATS, useCada, useLector, pito, pareceCodigo } from "./comun.jsx";
import { valorReserva } from "./Dia.jsx";

const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const hh = (r) => parseInt(String(r.hora).slice(0, 2), 10);

// ---------- Códigos de barras (compartido) ----------
export function useCodigos() {
  const [codigos, setCodigos] = useState({});
  const cargar = async () => {
    try { const r = await rest("codigos_barra?select=codigo,producto_id"); setCodigos(Object.fromEntries((r || []).map((x) => [x.codigo, x.producto_id]))); } catch { /* reintenta */ }
  };
  useCada(cargar, 60000, []);
  const ensenar = async (codigo, producto_id) => {
    await rest("codigos_barra", { method: "POST", prefer: "return=minimal", body: JSON.stringify({ codigo, producto_id }) });
    setCodigos((c) => ({ ...c, [codigo]: producto_id }));
  };
  return { codigos, ensenar };
}

// Cuando el lector lee un código que no conocemos: elegir una vez qué producto es, o crearlo
function CodigoNuevo({ codigo, productos, onElegir, onCrear, conUnidades, onClose }) {
  const [q, setQ] = useState("");
  const [nuevo, setNuevo] = useState(null);
  const [guardando, setGuardando] = useState(false);
  if (nuevo) return (
    <Modal onClose={onClose}>
      <h3>Crear producto nuevo</h3>
      <p className="muted" style={{ marginTop: 0 }}>Código <b>{codigo}</b>. Lo que no sepa (como el costo) lo puede completar después en Inventario.</p>
      <label className="lb">Nombre</label>
      <input className="in" autoFocus value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} placeholder="Ej: Gatorade mora 500 ml" />
      <div className="two">
        <div><label className="lb">Precio de venta</label><Plata value={nuevo.precio} onChange={(v) => setNuevo({ ...nuevo, precio: v })} /></div>
        <div><label className="lb">Costo (si lo sabe)</label><Plata value={nuevo.costo} onChange={(v) => setNuevo({ ...nuevo, costo: v })} /></div>
      </div>
      <label className="lb">Tipo</label>
      <div className="pills">{CATS.map((c) => <button key={c} className="pill" aria-pressed={nuevo.categoria === c} onClick={() => setNuevo({ ...nuevo, categoria: c })}>{c}</button>)}</div>
      {conUnidades && <>
        <label className="lb">Unidades que hay ahora (si las sabe)</label>
        <input className="in money" inputMode="numeric" value={nuevo.stock || ""} onChange={(e) => setNuevo({ ...nuevo, stock: parseInt(e.target.value.replace(/\D/g, ""), 10) || 0 })} />
      </>}
      <div className="two" style={{ marginTop: 14 }}>
        <button className="btn" onClick={() => setNuevo(null)}>Volver</button>
        <button className="btn ok big" disabled={guardando || !nuevo.nombre.trim() || !nuevo.precio}
          onClick={async () => { setGuardando(true); try { await onCrear(nuevo); } finally { setGuardando(false); } }}>{guardando ? "Guardando…" : "Crear"}</button>
      </div>
    </Modal>
  );
  return (
    <Modal onClose={onClose}>
      <h3>Código nuevo</h3>
      <p className="muted" style={{ marginTop: 0 }}>Este código <b>{codigo}</b> todavía no lo conocemos. Toque qué producto es y queda guardado para siempre.</p>
      <button className="btn pri full" style={{ marginBottom: 10 }} onClick={() => setNuevo({ nombre: q, precio: 0, costo: 0, categoria: "Bebidas", stock: 0 })}>➕ No está en la lista: crear producto nuevo</button>
      <input className="in" type="search" autoFocus placeholder="Buscar producto…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="list" style={{ maxHeight: "45vh", overflow: "auto", marginTop: 10 }}>
        {productos.filter((p) => p.activo !== false && (!q || norm(p.nombre).includes(norm(q)))).map((p) => (
          <button key={p.id} className="li" style={{ gridTemplateColumns: "minmax(0,1fr) auto", textAlign: "left" }} onClick={() => onElegir(p)}>
            <b>{p.nombre}</b><span>{fmtMoney(p.precio)}</span>
          </button>
        ))}
        {q && !productos.some((p) => norm(p.nombre).includes(norm(q))) && <p className="empty">No hay ninguno con ese nombre. Use el botón de arriba para crearlo.</p>}
      </div>
      <button className="btn full" style={{ marginTop: 12 }} onClick={onClose}>Cancelar</button>
    </Modal>
  );
}

// Lector + aprendizaje: onProducto(p) cuando el código es conocido o recién enseñado.
// opciones: { activo, conUnidades (admin: pedir unidades al crear), alCrear (true: también llama onProducto), onCreado (recargar productos) }
function useEscaner(productos, onProducto, toast, { activo = true, conUnidades = false, alCrear = true, onCreado } = {}) {
  const { codigos, ensenar } = useCodigos();
  const [nuevo, setNuevo] = useState(null);
  const [creados, setCreados] = useState([]);
  const todos = creados.length ? [...productos, ...creados.filter((c) => !productos.some((p) => p.id === c.id))] : productos;
  const leer = (codigo) => {
    codigo = String(codigo).trim();
    const p = todos.find((x) => x.id === codigos[codigo]);
    if (p) { pito(true); onProducto(p); } else { pito(false); setNuevo(codigo); }
  };
  useLector(leer, activo && !nuevo);
  const crear = async (d) => {
    try {
      const orden = productos.reduce((a, x) => Math.max(a, x.orden || 0), 0) + 1;
      const p = { id: "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), nombre: d.nombre.trim(), precio: d.precio,
        costo: d.costo || null, categoria: d.categoria, stock: conUnidades ? d.stock || 0 : 0, orden, activo: true };
      await rest("productos", { method: "POST", prefer: "return=minimal", body: JSON.stringify(p) });
      await ensenar(nuevo, p.id);
      setCreados((c) => [...c, p]); pito(true); toast(`Creado ✓ ${p.nombre}${p.costo == null ? " (falta el costo)" : ""}`);
      setNuevo(null); onCreado?.();
      if (alCrear) onProducto(p);
    } catch (e) { toast("No se pudo crear: " + e.message, true); }
  };
  const modal = nuevo && (
    <CodigoNuevo codigo={nuevo} productos={todos} conUnidades={conUnidades} onClose={() => setNuevo(null)} onCrear={crear}
      onElegir={async (p) => {
        try { await ensenar(nuevo, p.id); pito(true); toast(`Aprendido ✓ ${p.nombre}`); setNuevo(null); onProducto(p); }
        catch (e) { toast("No se pudo guardar el código: " + e.message, true); }
      }} />
  );
  return { leer, modal, codigos, todos };
}

// ---------- Vender ----------
export function Vender({ productos, tarifas, canchas = [], cobradas, carrito, setCarrito, cuenta, setCuenta, onVendido, toast, perfil }) {
  const [cuentas, setCuentas] = useState([]);
  const [nombrarCuenta, setNombrarCuenta] = useState(false);
  const [borrarCuenta, setBorrarCuenta] = useState(null);
  const cargarCuentas = async () => { try { setCuentas(await rest("cuentas_abiertas?estado=eq.abierta&order=creado_en.asc") || []); } catch { /* reintenta */ } };
  useCada(cargarCuentas, 20000, []);
  const [valorDe, setValorDe] = useState(null); // línea de cancha a la que se le cambia el valor
  const [extra, setExtra] = useState(false);
  const [cat, setCat] = useState("Canchas");
  const [q, setQ] = useState("");
  const [hoy, setHoy] = useState([]);
  const [pago, setPago] = useState(null);
  useCada(async () => { try { setHoy(await reservasDelDia(hoyYMD())); } catch { /* reintenta */ } }, 30000, []);

  const total = carrito.reduce((a, l) => a + l.precio * l.cantidad, 0);
  const enCarrito = new Set(carrito.map((l) => l.key));
  const enCuentas = new Set(cuentas.filter((c) => c.id !== cuenta?.id).flatMap((c) => (c.items || []).map((i) => i.key)));
  const porCobrar = hoy.filter((r) => !r.clientes?.cobro_mensual && !cobradas.has(r.id + "|" + hoyYMD()) && !enCarrito.has("r" + r.id + hoyYMD()) && !enCuentas.has("r" + r.id + hoyYMD()))
    .sort((a, b) => hh(a) - hh(b));
  const lista = productos.filter((p) => p.activo && p.precio > 0 && (cat === "Todo" || p.categoria === cat) && (!q || norm(p.nombre).includes(norm(q))));

  const agregar = (p) => setCarrito((c) => {
    const l = c.find((x) => x.key === "p" + p.id);
    if (l) return c.map((x) => (x === l ? { ...x, cantidad: x.cantidad + 1 } : x));
    return [...c, { key: "p" + p.id, tipo: "producto", producto_id: p.id, nombre: p.nombre, precio: p.precio, cantidad: 1, costo: p.costo ?? null }];
  });
  const cambiar = (key, d) => setCarrito((c) => c.map((x) => (x.key === key ? { ...x, cantidad: x.cantidad + d } : x)).filter((x) => x.cantidad > 0));

  // Lector de códigos: escanear = poner en el carrito
  const { leer: escaneado, modal: modalCodigo, codigos } = useEscaner(productos, (p) => {
    agregar(p); toast(`+1 ${p.nombre}`);
    if (cat === "Canchas") setCat("Todo");
  }, toast, { activo: !pago, onCreado: onVendido });

  const avisoGuardado = (r, txt) => toast(r.enLinea ? txt : r.lento ? txt + " (se sube por detrás)" : "Sin internet: quedó guardada en la tablet y se sube sola cuando vuelva ✓");
  // Si el pedido es una cuenta abierta, se cobra la cuenta (y se cierra); si no, es una venta normal
  const vender = async (p) => {
    if (!cuenta) return venderSeguro(p);
    try { await rpc("cobrar_cuenta", { p_cuenta: cuenta.id, p: { ...p, id_local: idLocal() } }); }
    catch (e) { if (esErrorDeRed(e)) throw new Error("Sin internet no se puede cobrar una cuenta abierta. Espere a que vuelva o cóbrela como venta normal (toque Soltar cuenta)."); throw e; }
    const n = cuenta.nombre; setCuenta(null); cargarCuentas();
    return { enLinea: true, cuenta: n };
  };
  const registrar = async (metodo, recibido, bold, nota) => {
    const efectivo = total - bold;
    const items = carrito.map(({ key, ex, ...it }) => it);
    const r = await vender({ metodo, total, efectivo, bold, recibido, vueltas: metodo === "bold" || metodo === "gratis" ? 0 : recibido - efectivo, items, nota });
    setCarrito([]); setPago(null); avisoGuardado(r, r.cuenta ? `Cuenta "${r.cuenta}" cobrada ✓` : "Venta guardada ✓"); onVendido();
  };
  // Guardar el pedido en una cuenta abierta (nueva o la que está cargada)
  const sinAbono = (c) => c.filter((l) => l.tipo !== "abono_previo");
  const guardarCuenta = async (nombre) => {
    const items = sinAbono(carrito).map(({ ex, ...it }) => it);
    try {
      if (cuenta) {
        await rest(`cuentas_abiertas?id=eq.${cuenta.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ items, actualizado_en: new Date().toISOString(), actualizado_por_nombre: perfil.nombre }) });
        toast(`Guardado en la cuenta "${cuenta.nombre}" ✓`);
      } else {
        await rest("cuentas_abiertas", { method: "POST", prefer: "return=minimal", body: JSON.stringify({ nombre: nombre.trim(), items, creado_por_nombre: perfil.nombre }) });
        toast(`Cuenta "${nombre.trim()}" abierta ✓`);
      }
      setCarrito([]); setCuenta(null); setNombrarCuenta(false); cargarCuentas();
    } catch (e) { toast(esErrorDeRed(e) ? "Sin internet no se pueden guardar cuentas abiertas. Anote a mano y páselo cuando vuelva." : "No se pudo guardar la cuenta: " + e.message, true); }
  };
  const [abonar, setAbonar] = useState(false);
  // Fichas de los clientes de las canchas que están en el pedido (para "Usar hora gratis")
  const [fichasDe, setFichasDe] = useState({});
  const idsClientes = [...new Set(carrito.filter((l) => l.tipo === "cancha" && l.cliente_id && !l.extra).map((l) => l.cliente_id))].join(",");
  React.useEffect(() => {
    idsClientes.split(",").filter(Boolean).filter((id) => !(id in fichasDe)).forEach((id) =>
      rpc("fichas_cliente", { p_cliente: id }).then((r) => setFichasDe((m) => ({ ...m, [id]: r?.[0] || null }))).catch(() => {}));
  }, [idsClientes]);
  React.useEffect(() => { if (!carrito.length) setFichasDe({}); }, [carrito.length]);
  const puedeGratis = (l) => {
    const f = fichasDe[l.cliente_id];
    if (!f || !f.al_dia || l.bono) return false;
    const usadas = carrito.filter((x) => x.usa_fichas && x.cliente_id === l.cliente_id).length;
    return f.fichas >= f.necesarias * (usadas + 1);
  };
  // Premio alterno a la hora gratis: un cajón de cerveza Poker
  const poker = productos.find((p) => p.activo && norm(p.nombre) === norm(PREMIO_CERVEZA.nombre));
  const premioCerveza = (l) => {
    if (!poker) return toast(`No encuentro el producto "${PREMIO_CERVEZA.nombre}" en el inventario.`, true);
    setCarrito((c) => [...c, {
      key: "premio" + l.cliente_id, tipo: "producto", producto_id: poker.id, nombre: `${poker.nombre} · premio por fichas (${l.cliente})`,
      precio: 0, cantidad: PREMIO_CERVEZA.cantidad, costo: poker.costo ?? null, usa_fichas: true, premio: true, cliente_id: l.cliente_id, cliente: l.cliente, fijo: true,
      ex: `🍺 Cajón de ${PREMIO_CERVEZA.cantidad} en vez de la hora gratis`,
    }]);
  };
  const usarGratis = (l, usar) => setCarrito((c) => c.map((x) => (x.key !== l.key ? x : usar
    ? { ...x, precio_antes_gratis: x.precio, precio: 0, bono: true, usa_fichas: true, ex: [x.ex, "🎟️ Hora gratis por fichas"].filter(Boolean).join(" · ") }
    : { ...x, precio: x.precio_antes_gratis ?? x.precio, bono: false, usa_fichas: undefined, precio_antes_gratis: undefined, ex: (x.ex || "").replace(/ ?·? ?🎟️ Hora gratis por fichas/, "") || undefined })));
  const abonarCuenta = async ({ monto, metodo, recibido }) => {
    const items = sinAbono(carrito).map(({ ex, ...it }) => it);
    try {
      await rpc("abonar_cuenta", { p_cuenta: cuenta.id, p: { monto, metodo, recibido, items, id_local: idLocal() } });
      toast(monto >= total ? `Pago completo de "${cuenta.nombre}" ✓ La cuenta quedó cobrada y cerrada.` : `Abono de ${fmtMoney(monto)} a "${cuenta.nombre}" guardado ✓ Faltan ${fmtMoney(total - monto)}.`);
      setAbonar(false); setCarrito([]); setCuenta(null); cargarCuentas(); onVendido();
    } catch (e) { toast(esErrorDeRed(e) ? "Sin internet no se puede abonar a una cuenta. Intente cuando vuelva." : "No se pudo abonar: " + e.message, true); }
  };
  const abrirCuenta = (c) => {
    if (carrito.length && !cuenta) return toast("Primero cobre o borre el pedido que está en pantalla.", true);
    setCuenta({ id: c.id, nombre: c.nombre, abonado: c.abonado || 0 });
    setCarrito([...(c.items || []).map((i, n) => ({ ...i, key: i.key || "c" + n })),
      ...(c.abonado > 0 ? [{ key: "abono", tipo: "abono_previo", nombre: "Ya abonó a esta cuenta", precio: -c.abonado, cantidad: 1, fijo: true }] : [])]);
  };
  const registrarDebe = async ({ cliente, pagoAhora, metodo, nota, cliente_id }) => {
    const items = carrito.map(({ key, ex, ...it }) => it);
    const met = pagoAhora === 0 ? "debe" : metodo;
    const bold = met === "bold" ? pagoAhora : 0, efectivo = met === "efectivo" ? pagoAhora : 0;
    const r = await vender({ metodo: met, total, efectivo, bold, recibido: efectivo, vueltas: 0, items, nota, debe: total - pagoAhora, cliente, cliente_id });
    setCarrito([]); setPago(null); avisoGuardado(r, `Guardado ✓ ${cliente} queda debiendo ${fmtMoney(total - pagoAhora)}`); onVendido();
  };

  return (
    <div className="sell">
      <div>
        <div className="pills">
          {["Cuentas", "Canchas", "Todo", ...CATS].map((c) => <button key={c} className={"pill" + (c === "Cuentas" && cuentas.length ? " cuentas" : "")} aria-pressed={cat === c} onClick={() => setCat(c)}>
            {c === "Canchas" ? `Canchas de hoy (${porCobrar.length})` : c === "Cuentas" ? `🧾 Cuentas abiertas (${cuentas.length})` : c}</button>)}
        </div>
        {cat === "Cuentas" ? (
          <div className="pgrid">
            {cuentas.length ? cuentas.map((c) => {
              const t = (c.items || []).reduce((a, i) => a + i.precio * i.cantidad, 0) - (c.abonado || 0);
              return <button key={c.id} className={"p cuenta" + (cuenta?.id === c.id ? " hit" : "")} onClick={() => abrirCuenta(c)}>
                <b>{c.nombre}</b><span>{fmtMoney(t)}{c.abonado > 0 && <small style={{ display: "block", fontWeight: 500 }}>ya abonó {fmtMoney(c.abonado)}</small>}</span>
                <small>Desde {new Date(c.creado_en).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" })} · {(c.items || []).reduce((a, i) => a + i.cantidad, 0)} cosas</small></button>;
            }) : <p className="empty">No hay cuentas abiertas. Para abrir una, arme el pedido y toque "Dejar cuenta abierta".</p>}
          </div>
        ) : cat === "Canchas" ? (<>
          <button className="btn full" style={{ marginBottom: 12 }} onClick={() => setExtra(true)}>⏱️ Tiempo extra (media hora, una hora…)</button>
          <div className="pgrid">
            {porCobrar.length ? porCobrar.map((r) => {
              const v = valorReserva(r, tarifas);
              return <button key={r.id} className="p court" onClick={() => setCarrito((c) => [...c, lineaCancha(r, hoyYMD(), tarifas)])}>
                <b>{r.clientes?.nombre}</b><span>{fmtMoney(v.cobrar)}</span><small>{r.canchas?.nombre} · {horaBonita(r.hora)}</small></button>;
            }) : <p className="empty">No hay canchas pendientes por cobrar hoy.</p>}
          </div>
        </>) : (
          <>
            <input className="in" style={{ marginBottom: 12 }} type="search" placeholder="Buscar producto o escanear…" value={q} onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && pareceCodigo(q) && !lista.length) { e.preventDefault(); escaneado(q); setQ(""); } else if (e.key === "Enter" && codigos[q.trim()]) { e.preventDefault(); escaneado(q); setQ(""); } }} />
            <div className="pgrid">
              {lista.length ? lista.map((p) => (
                <button key={p.id} className={"p" + (enCarrito.has("p" + p.id) ? " hit" : "") + (p.stock <= 3 ? " low" : "")} onClick={() => agregar(p)}>
                  <b>{p.nombre}</b><span>{fmtMoney(p.precio)}</span><small>Quedan {p.stock}</small></button>
              )) : <p className="empty">{productos.length ? "No hay productos con ese nombre." : "Cargando productos…"}</p>}
            </div>
          </>
        )}
      </div>
      <aside className={"card ticket" + (cuenta ? " con-cuenta" : "")}>
        {cuenta ? (
          <div className="cuenta-head">
            <h2>🧾 {cuenta.nombre}</h2>
            <button className="link" onClick={() => { setCuenta(null); setCarrito([]); }}>Soltar cuenta</button>
          </div>
        ) : <h2>Pedido</h2>}
        <ul className="lines">
          {carrito.length ? carrito.map((l) => (
            <li key={l.key}>
              <span className="nm">{l.nombre}</span><span className="sub">{fmtMoney(l.precio * l.cantidad)}</span>
              {l.ex && <span className="ex">{l.ex}</span>}
              {l.tipo === "cancha" && (
                <span className="row" style={{ gridColumn: "1 / -1", gap: 14 }}>
                  {!l.usa_fichas && <button className="link" style={{ fontSize: 15 }} onClick={() => setValorDe(l)}>Cambiar valor</button>}
                  {l.usa_fichas
                    ? <button className="link" style={{ fontSize: 15, color: "var(--mut)" }} onClick={() => usarGratis(l, false)}>Quitar hora gratis</button>
                    : puedeGratis(l) && <>
                      <button className="link gratis" style={{ fontSize: 15 }} onClick={() => usarGratis(l, true)}>🎟️ Usar hora gratis ({fichasDe[l.cliente_id].fichas} fichas)</button>
                      <button className="link gratis" style={{ fontSize: 15 }} onClick={() => premioCerveza(l)}>🍺 O un cajón de Poker</button>
                    </>}
                </span>
              )}
              {l.premio && <button className="link" style={{ gridColumn: "1 / -1", justifySelf: "start", fontSize: 15, color: "var(--mut)" }} onClick={() => setCarrito((c) => c.filter((x) => x.key !== l.key))}>Quitar premio</button>}
              {!l.fijo && <div className="qty">
                {l.tipo === "cancha" ? <button onClick={() => cambiar(l.key, -1)} aria-label="Quitar">×</button> : (
                  <><button onClick={() => cambiar(l.key, -1)} aria-label="Quitar uno">−</button><span className="n">{l.cantidad}</span><button onClick={() => cambiar(l.key, 1)} aria-label="Agregar uno">+</button></>
                )}
              </div>}
            </li>
          )) : <li className="empty">Toque una cancha o un producto</li>}
        </ul>
        <div className="total"><span>Total</span><strong>{fmtMoney(total)}</strong></div>
        {carrito.length > 0 && total === 0 ? (
          <button className="btn dark big full" onClick={() => registrar("gratis", 0, 0).catch((e) => toast("No se pudo guardar: " + e.message, true))}>Registrar sin cobro</button>
        ) : (
          <div className="pay">
            <button className="btn ok big" disabled={!carrito.length} onClick={() => setPago("efectivo")}>Efectivo</button>
            <button className="btn pri big" disabled={!carrito.length} onClick={() => setPago("bold")}>Bold / QR</button>
            <button className="btn dark wide" disabled={!carrito.length} onClick={() => setPago("dividido")}>Dividido: efectivo + Bold</button>
          </div>
        )}
        {carrito.length > 0 && (
          <button className="btn full cuenta-btn" style={{ marginTop: 10 }} onClick={() => (cuenta ? guardarCuenta() : setNombrarCuenta(true))}>
            {cuenta ? `Guardar en la cuenta (pagan después)` : "🧾 Dejar cuenta abierta (pagan al final)"}</button>
        )}
        {cuenta && total > 0 && <button className="btn full cuenta-btn" style={{ marginTop: 8 }} onClick={() => setAbonar(true)}>💵 Abonar a la cuenta (sigue abierta)</button>}
        {carrito.length > 0 && total > 0 && (<>
          <button className="btn full" style={{ marginTop: 8, color: "var(--bad)" }} onClick={() => setPago("debe")}>No pagó o pagó una parte</button>
          {!cuenta && <button className="btn full" style={{ marginTop: 8, color: "var(--pur)" }} onClick={() => setPago("cortesia")}>Cortesía (regalo autorizado)</button>}
        </>)}
        {carrito.length > 0 && !cuenta && <button className="link" style={{ color: "var(--mut)", width: "100%", marginTop: 8 }} onClick={() => setCarrito([])}>Borrar pedido</button>}
        {cuenta && (perfil.rol === "admin" || !carrito.length) && <button className="link" style={{ color: "var(--bad)", width: "100%", marginTop: 8 }} onClick={() => setBorrarCuenta(cuenta)}>Borrar esta cuenta</button>}
      </aside>
      {abonar && <AbonoCuenta cuenta={cuenta} falta={total} onClose={() => setAbonar(false)} onListo={abonarCuenta} />}
      {nombrarCuenta && <NombreCuenta usados={cuentas.map((c) => c.nombre)} cancha={carrito.find((l) => l.tipo === "cancha" && !l.extra)?.nombre} onClose={() => setNombrarCuenta(false)} onListo={guardarCuenta} />}
      {borrarCuenta && <Confirmar titulo={`¿Borrar la cuenta "${borrarCuenta.nombre}"?`} texto="Se borra sin cobrar. Solo si se abrió por error." si="Sí, borrar"
        onNo={() => setBorrarCuenta(null)} onSi={async () => {
          try { await rest(`cuentas_abiertas?id=eq.${borrarCuenta.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ estado: "anulada", actualizado_por_nombre: perfil.nombre, actualizado_en: new Date().toISOString() }) });
            toast("Cuenta borrada"); setBorrarCuenta(null); setCuenta(null); setCarrito([]); cargarCuentas(); }
          catch (e) { toast(e.message, true); }
        }} />}
      {valorDe && <CambiarValor linea={valorDe} onClose={() => setValorDe(null)}
        onListo={(nueva) => { setCarrito((c) => c.map((x) => (x.key === nueva.key ? nueva : x))); setValorDe(null); }} />}
      {extra && <TiempoExtra canchas={canchas} tarifas={tarifas} onClose={() => setExtra(false)}
        onListo={(linea) => { setCarrito((c) => [...c, linea]); setExtra(false); toast("Tiempo extra agregado al pedido"); }} />}
      {pago === "debe" && <Debe total={total} carrito={carrito} toast={toast} onClose={() => setPago(null)} onConfirmar={registrarDebe} />}
      {pago && pago !== "cortesia" && pago !== "debe" && <Pago modo={pago} total={total} onClose={() => setPago(null)} onConfirmar={registrar} toast={toast} />}
      {pago === "cortesia" && <Cortesia carrito={carrito} total={total} perfil={perfil} toast={toast} onClose={() => setPago(null)}
        onListo={() => { setCarrito([]); setPago(null); onVendido(); }} />}
      {modalCodigo}
    </div>
  );
}


// ---------- Abono a una cuenta abierta ----------
function AbonoCuenta({ cuenta, falta, onClose, onListo }) {
  const [monto, setMonto] = useState(0);
  const [metodo, setMetodo] = useState("efectivo");
  const [recibido, setRecibido] = useState(0);
  const [okEf, setOkEf] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const listo = monto > 0 && monto <= falta && (metodo === "bold" || okEf);
  return (
    <Modal onClose={onClose}>
      <h3>Abonar a "{cuenta.nombre}"</h3>
      <p className="muted" style={{ marginTop: 0 }}>La cuenta debe {fmtMoney(falta)}. El abono entra a la caja de hoy y <b>la cuenta sigue abierta</b>. Cuando se complete, se cierra sola.</p>
      <label className="lb">¿Cuánto abona?</label>
      <Plata value={monto} onChange={(v) => setMonto(Math.min(v, falta))} />
      <div className="muted" style={{ marginTop: 8 }}>Dividir entre jugadores:</div>
      <div className="pills" style={{ marginTop: 4 }}>
        {[6, 7, 8, 10, 12, 14].map((n) => { const v = Math.min(Math.ceil(falta / n / 500) * 500, falta); return <button key={n} className="pill" aria-pressed={monto === v} onClick={() => setMonto(v)}>{n} jug. · {fmtMoney(v)}</button>; })}
        <button className="pill" aria-pressed={monto === falta} onClick={() => setMonto(falta)}>Todo lo que falta</button>
      </div>
      <div className="pills" style={{ marginTop: 8 }}>
        <button className="pill" aria-pressed={metodo === "efectivo"} onClick={() => setMetodo("efectivo")}>Efectivo</button>
        <button className="pill" aria-pressed={metodo === "bold"} onClick={() => setMetodo("bold")}>Bold / QR</button>
      </div>
      {metodo === "efectivo" && monto > 0 && (<>
        <div className="muted" style={{ marginTop: 10 }}>¿Con cuánto paga?</div>
        <Billetes debe={monto} onCambio={(r, ok) => { setRecibido(r); setOkEf(ok); }} />
      </>)}
      {metodo === "bold" && <p>Confirme que <b>el pago ya llegó</b> a Bold.</p>}
      <div className="two" style={{ marginTop: 12 }}>
        <button className="btn" onClick={onClose}>Volver</button>
        <button className="btn ok big" disabled={!listo || ocupado} onClick={async () => { setOcupado(true); await onListo({ monto, metodo, recibido: metodo === "efectivo" ? recibido : 0 }); setOcupado(false); }}>
          {ocupado ? "Guardando…" : `Abonar ${fmtMoney(monto)}`}</button>
      </div>
    </Modal>
  );
}

// ---------- Nombre de la cuenta abierta ----------
function NombreCuenta({ usados, cancha, onClose, onListo }) {
  const [n, setN] = useState(cancha && !usados.includes(cancha) ? cancha : "");
  const sugeridos = [...(cancha ? [cancha] : []), "Mesa 1", "Mesa 2", "Mesa 3", "Mesa 4", "Mesa 5", "Mesa 6"].filter((m) => !usados.includes(m));
  const repetido = usados.some((u) => u.toLowerCase() === n.trim().toLowerCase());
  return (
    <Modal onClose={onClose}>
      <h3>Dejar cuenta abierta</h3>
      <p className="muted" style={{ marginTop: 0 }}>Póngale un nombre para reconocerla: la mesa, el equipo o el cliente.</p>
      <div className="pills" style={{ marginBottom: 8 }}>{sugeridos.map((m) => <button key={m} className="pill" aria-pressed={n === m} onClick={() => setN(m)}>{m}</button>)}</div>
      <input className="in" autoFocus value={n} onChange={(e) => setN(e.target.value)} placeholder="Ej.: Mesa 3 · equipo de Juan" />
      {repetido && <p className="muted" style={{ color: "var(--bad)" }}>Ya hay una cuenta abierta con ese nombre.</p>}
      <div className="two" style={{ marginTop: 12 }}>
        <button className="btn" onClick={onClose}>Volver</button>
        <button className="btn pri big" disabled={n.trim().length < 2 || repetido} onClick={() => onListo(n)}>Abrir cuenta</button>
      </div>
    </Modal>
  );
}

// ---------- Cambiar el valor de una cancha (media hora, hora y media, valor acordado) ----------
function CambiarValor({ linea, onClose, onListo }) {
  const base = linea.tarifa || linea.precio_original || linea.precio;
  const opciones = [["Media hora", Math.round(base / 2), 0.5], ["Una hora", base, 1], ["Hora y media", Math.round(base * 1.5), 1.5], ["Dos horas", base * 2, 2]];
  const [valor, setValor] = useState(linea.precio);
  const [horas, setHoras] = useState(linea.horas ?? 1);
  const [motivo, setMotivo] = useState(linea.motivo_valor || "");
  return (
    <Modal onClose={onClose}>
      <h3>Cambiar valor</h3>
      <p className="muted" style={{ marginTop: 0 }}>{linea.nombre}<br />Valor normal de la hora: {fmtMoney(base)}</p>
      <div className="pills">
        {opciones.map(([t, v, h]) => <button key={t} className="pill" aria-pressed={valor === v && horas === h} onClick={() => { setValor(v); setHoras(h); }}>{t} · {fmtMoney(v)}</button>)}
      </div>
      <label className="lb">Valor a cobrar</label>
      <Plata value={valor} onChange={(v) => { setValor(v); }} />
      <label className="lb">¿Por qué? (obligatorio)</label>
      <input className="in" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej.: jugaron media hora más / precio acordado con Cristian" />
      <div className="two" style={{ marginTop: 12 }}>
        <button className="btn" onClick={onClose}>Volver</button>
        <button className="btn ok big" disabled={motivo.trim().length < 3} onClick={() => onListo({
          ...linea, precio: valor, horas, precio_original: linea.precio_original ?? linea.precio, motivo_valor: motivo.trim(),
          ex: [linea.ex && !linea.motivo_valor ? linea.ex : null, `Valor cambiado: ${motivo.trim()}`].filter(Boolean).join(" · "),
        })}>Usar {fmtMoney(valor)}</button>
      </div>
    </Modal>
  );
}

// ---------- Tiempo extra en una cancha ----------
function TiempoExtra({ canchas, tarifas, onClose, onListo }) {
  const ahora = new Date().getHours();
  const [cancha, setCancha] = useState(null);
  const [min, setMin] = useState(30);
  const [hora, setHora] = useState(Math.min(Math.max(ahora, 8), 22));
  const tarifa = cancha ? precioCancha(tarifas, cancha.formato, `${String(hora).padStart(2, "0")}:00`) || 0 : 0;
  const sugerido = Math.round((tarifa * min) / 60);
  const [valor, setValor] = useState(null);
  const v = valor ?? sugerido;
  const [cliente, setCliente] = useState("");
  return (
    <Modal onClose={onClose}>
      <h3>Tiempo extra</h3>
      <label className="lb">¿En qué cancha?</label>
      <div className="pills">{canchas.map((c) => <button key={c.id} className="pill" aria-pressed={cancha?.id === c.id} onClick={() => { setCancha(c); setValor(null); }}>{c.nombre}</button>)}</div>
      <label className="lb">¿Cuánto tiempo?</label>
      <div className="pills">{[[30, "Media hora"], [60, "Una hora"], [90, "Hora y media"]].map(([m, t]) => <button key={m} className="pill" aria-pressed={min === m} onClick={() => { setMin(m); setValor(null); }}>{t}</button>)}</div>
      <label className="lb">¿A qué hora? (para saber la tarifa)</label>
      <div className="pills">{HORAS_EXTRA.map((h) => <button key={h} className="pill" aria-pressed={hora === h} onClick={() => { setHora(h); setValor(null); }}>{horaBonita(`${String(h).padStart(2, "0")}:00`)}</button>)}</div>
      <label className="lb">Nombre del cliente (opcional)</label>
      <input className="in" value={cliente} onChange={(e) => setCliente(e.target.value)} placeholder="Ej.: equipo de Juan" />
      <label className="lb">Valor a cobrar {cancha && tarifa ? <span className="muted">(sugerido {fmtMoney(sugerido)})</span> : null}</label>
      <Plata value={v} onChange={setValor} />
      <div className="two" style={{ marginTop: 12 }}>
        <button className="btn" onClick={onClose}>Volver</button>
        <button className="btn ok big" disabled={!cancha || v <= 0} onClick={() => onListo({
          key: "x" + Date.now(), tipo: "cancha", extra: true, cancha: cancha.nombre, hora: `${String(hora).padStart(2, "0")}:00`, reserva_tipo: "extra",
          nombre: `Tiempo extra ${min === 30 ? "media hora" : min === 60 ? "1 hora" : "1 hora y media"} · ${cancha.nombre}${cliente.trim() ? " · " + cliente.trim() : ""}`,
          cliente: cliente.trim() || undefined, precio: v, cantidad: 1, horas: min / 60, tarifa,
          ...(v !== sugerido ? { precio_original: sugerido, motivo_valor: "valor ajustado a mano", ex: `Valor sugerido ${fmtMoney(sugerido)}` } : {}),
        })}>Agregar {fmtMoney(v)}</button>
      </div>
    </Modal>
  );
}
export const PREMIO_CERVEZA = { nombre: "Poker botella", cantidad: 30 }; // premio alterno a la hora gratis
const HORAS_EXTRA = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22];

export function lineaCancha(r, fecha, tarifas) {
  const v = valorReserva(r, tarifas);
  const ex = [r.es_gratis && "Gratis por bono", v.descuento > 0 && `Descuento ${r.descuento_porcentaje}%`, v.policia > 0 && `Policía −${fmtMoney(v.policia)}`, v.deposito > 0 && `Menos depósito ${fmtMoney(v.deposito)}`].filter(Boolean).join(" · ");
  return {
    key: "r" + r.id + fecha, tipo: "cancha", reserva_id: r.id, fecha_juego: fecha, cancha: r.canchas?.nombre, hora: String(r.hora).slice(0, 5),
    reserva_tipo: r.tipo, cliente: r.clientes?.nombre, cliente_id: r.cliente_id, nombre: `${r.canchas?.nombre} · ${horaBonita(r.hora)} · ${r.clientes?.nombre || ""}`,
    precio: v.cobrar, cantidad: 1, tarifa: v.tarifa, descuento: v.descuento + (v.policia || 0), policia: v.policia > 0 || undefined, deposito_descontado: v.deposito, bono: !!r.es_gratis, ex,
  };
}

function Nota({ value, onChange }) {
  return <>
    <label className="lb">Anotación (opcional)</label>
    <input className="in" placeholder="Algo que decir del cliente o de lo que pasó…" value={value} onChange={(e) => onChange(e.target.value)} />
  </>;
}

function Pago({ modo, total, onClose, onConfirmar, toast }) {
  const [nota, setNota] = useState("");
  const [recibido, setRecibido] = useState(0);
  const [okEf, setOkEf] = useState(false);
  const [bold, setBold] = useState(0);
  const [llego, setLlego] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const confirmar = async (metodo, rec, bo) => {
    setOcupado(true);
    try { await onConfirmar(metodo, rec, bo, nota); } catch (e) { toast("No se pudo guardar. Intente otra vez. " + e.message, true); setOcupado(false); }
  };
  return (
    <Modal onClose={onClose}>
      {modo === "efectivo" && (<>
        <h3>Pago en efectivo</h3><div className="muted">Total a cobrar</div><div className="amt">{fmtMoney(total)}</div>
        <div className="muted">¿Con cuánto paga?</div>
        <Billetes debe={total} onCambio={(r, ok) => { setRecibido(r); setOkEf(ok); }} />
        <Nota value={nota} onChange={setNota} />
        <div className="two" style={{ marginTop: 12 }}><button className="btn" onClick={onClose}>Volver</button>
          <button className="btn ok big" disabled={!okEf || ocupado} onClick={() => confirmar("efectivo", recibido, 0)}>Confirmar venta</button></div>
      </>)}
      {modo === "bold" && (<>
        <h3>Pago con Bold / QR</h3><div className="muted">Total a cobrar</div><div className="amt">{fmtMoney(total)}</div>
        <p>Confirme en el celular o el datáfono que <b>el pago ya llegó</b> antes de entregar.</p>
        <Nota value={nota} onChange={setNota} />
        <div className="two" style={{ marginTop: 12 }}><button className="btn" onClick={onClose}>Volver</button>
          <button className="btn pri big" disabled={ocupado} onClick={() => confirmar("bold", total, total)}>Sí, ya llegó</button></div>
      </>)}
      {modo === "dividido" && (<>
        <h3>Pago dividido</h3><div className="muted">Total a cobrar</div><div className="amt">{fmtMoney(total)}</div>
        <label className="lb">¿Cuánto paga por Bold / QR?</label>
        <Plata value={bold} onChange={(v) => setBold(Math.min(v, total))} autoFocus />
        <div className="parts"><div><small>Bold / QR</small><b>{fmtMoney(bold)}</b></div><div><small>Efectivo</small><b>{fmtMoney(total - bold)}</b></div></div>
        <div className="muted" style={{ marginTop: 12 }}>¿Con cuánto paga el efectivo?</div>
        <Billetes debe={total - bold} onCambio={(r, ok) => { setRecibido(r); setOkEf(ok); }} />
        <label className="check warn"><input type="checkbox" checked={llego} onChange={(e) => setLlego(e.target.checked)} /> Ya revisé que llegó el pago de Bold</label>
        <Nota value={nota} onChange={setNota} />
        <div className="two" style={{ marginTop: 12 }}><button className="btn" onClick={onClose}>Volver</button>
          <button className="btn dark big" disabled={!(bold > 0 && bold < total && okEf && llego) || ocupado} onClick={() => confirmar("dividido", recibido, bold)}>Confirmar venta</button></div>
      </>)}
    </Modal>
  );
}


// ---------- No pagó / pagó una parte: queda en cuentas por cobrar ----------
function Debe({ total, carrito, onClose, onConfirmar, toast }) {
  const canchas = carrito.filter((l) => l.tipo === "cancha" && l.cliente);
  const [cliente, setCliente] = useState(canchas[0]?.cliente || "");
  const [pagoAhora, setPagoAhora] = useState(0);
  const [metodo, setMetodo] = useState("efectivo");
  const [nota, setNota] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const debe = total - pagoAhora;
  const listo = cliente.trim().length >= 2 && debe > 0 && pagoAhora >= 0;
  return (
    <Modal onClose={onClose}>
      <h3>No pagó o pagó una parte</h3>
      <p className="muted" style={{ marginTop: 0 }}>Lo que falte queda en <b>Por cobrar</b> con el nombre del cliente.</p>
      <div className="muted">Total del pedido</div><div className="amt">{fmtMoney(total)}</div>
      <label className="lb">¿Quién queda debiendo?</label>
      <input className="in" value={cliente} onChange={(e) => setCliente(e.target.value)} placeholder="Nombre del cliente o del equipo" />
      {canchas.length > 1 && <div className="pills" style={{ marginTop: 6 }}>{canchas.map((l) => <button key={l.key} className="pill" aria-pressed={cliente === l.cliente} onClick={() => setCliente(l.cliente)}>{l.cliente}</button>)}</div>}
      <label className="lb">¿Cuánto pagó ahora?</label>
      <Plata value={pagoAhora} onChange={(v) => setPagoAhora(Math.min(v, total))} />
      <div className="pills" style={{ marginTop: 8 }}>
        <button className="pill" aria-pressed={pagoAhora === 0} onClick={() => setPagoAhora(0)}>No pagó nada</button>
        {pagoAhora > 0 && <>
          <button className="pill" aria-pressed={metodo === "efectivo"} onClick={() => setMetodo("efectivo")}>En efectivo</button>
          <button className="pill" aria-pressed={metodo === "bold"} onClick={() => setMetodo("bold")}>Por Bold / QR</button>
        </>}
      </div>
      <div className="change bad" style={{ marginTop: 12 }}>Queda debiendo<strong>{fmtMoney(Math.max(debe, 0))}</strong></div>
      <label className="lb">Anotación: ¿qué pasó? ¿dejó algo en prenda?</label>
      <textarea className="in" rows={3} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ej.: dejó la cédula / se descuadraron entre ellos / paga el sábado" />
      <div className="two" style={{ marginTop: 12 }}>
        <button className="btn" onClick={onClose}>Volver</button>
        <button className="btn dark big" disabled={!listo || ocupado} onClick={async () => {
          setOcupado(true);
          try { await onConfirmar({ cliente: cliente.trim(), pagoAhora, metodo, nota, cliente_id: canchas.find((l) => l.cliente === cliente)?.cliente_id }); }
          catch (e) { toast("No se pudo guardar. " + e.message, true); setOcupado(false); }
        }}>{ocupado ? "Guardando…" : "Guardar"}</button>
      </div>
    </Modal>
  );
}

// ---------- Cortesía: regalo autorizado por Cristian o Daniela ----------
function Cortesia({ carrito, total, perfil, toast, onClose, onListo }) {
  const [quienes, setQuienes] = useState([]);
  const [autoriza, setAutoriza] = useState(perfil.rol === "admin" ? perfil.usuario : "");
  const [clave, setClave] = useState("");
  const [motivo, setMotivo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  useCada(async () => { try { setQuienes(await rpc("autorizadores") || []); } catch { /* reintenta */ } }, 600000, []);
  const necesitaClave = autoriza && autoriza !== perfil.usuario;
  const listo = autoriza && motivo.trim().length >= 3 && (!necesitaClave || clave.length >= 6);
  const registrar = async () => {
    setOcupado(true);
    try {
      const items = carrito.map(({ key, ex, ...it }) => it);
      await funcion("cortesia", { items, motivo: motivo.trim(), autoriza, clave: necesitaClave ? clave : undefined });
      toast("Cortesía registrada ✓"); onListo();
    } catch (e) { toast(e.message, true); setOcupado(false); }
  };
  return (
    <Modal onClose={onClose}>
      <h3>Cortesía</h3>
      <p className="muted">Sale del inventario pero no entra dinero. Queda registrado quién la autorizó y por qué.</p>
      <ul className="calc">{carrito.map((l) => <li key={l.key}><span>{l.tipo === "cancha" ? l.nombre : `${l.cantidad} × ${l.nombre}`}</span><b>{fmtMoney(l.precio * l.cantidad)}</b></li>)}
        <li><span><b>Valor regalado</b></span><b>{fmtMoney(total)}</b></li></ul>
      <label className="lb">¿Para quién o por qué?</label>
      <input className="in" placeholder="Ej.: hidratación equipo Dep Pasto, premio torneo, cliente molesto…" value={motivo} onChange={(e) => setMotivo(e.target.value)} autoFocus />
      <label className="lb">¿Quién autoriza?</label>
      <div className="pills">
        {quienes.map((q) => <button key={q.usuario} className="pill" aria-pressed={autoriza === q.usuario} onClick={() => { setAutoriza(q.usuario); setClave(""); }}>{q.nombre}</button>)}
        {!quienes.length && <span className="muted">Cargando…</span>}
      </div>
      {necesitaClave && (<>
        <label className="lb">Clave de {quienes.find((q) => q.usuario === autoriza)?.nombre || "quien autoriza"}</label>
        <input className="in" type="password" autoComplete="off" value={clave} onChange={(e) => setClave(e.target.value)} />
        <p className="muted">La escribe la persona que autoriza. No se guarda en la tablet.</p>
      </>)}
      <div className="two" style={{ marginTop: 12 }}>
        <button className="btn" onClick={onClose}>Volver</button>
        <button className="btn big" style={{ background: "var(--pur)", color: "#fff" }} disabled={!listo || ocupado} onClick={registrar}>{ocupado ? "Registrando…" : "Registrar cortesía"}</button>
      </div>
    </Modal>
  );
}

// ---------- Recibir pedido (foto de la factura) ----------
async function comprimir(file) {
  const img = await createImageBitmap(file);
  const s = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.85).split(",")[1];
}
// Nombre de la factura normalizado, para recordar equivalencias ("POWERADE MORA 500ML" = "powerade mora 500ml")
const normTexto = (s) => norm(s).replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const lineaVacia = () => ({ texto: "", producto_id: "", cantidad: 0, costo: 0, duda: "", nuevo: { nombre: "", precio: 0, categoria: "Paquetes" } });

export function Pedido({ productos, onGuardado, toast }) {
  const [fotos, setFotos] = useState([]);
  const [lineas, setLineas] = useState(null);
  const [proveedor, setProveedor] = useState("");
  const [msg, setMsg] = useState("");
  const [leyendo, setLeyendo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const activos = productos.filter((p) => p.activo);
  // Lector: cada producto escaneado suma 1 unidad al pedido
  const sumar = (p) => {
    setLineas((ls) => {
      const base = (ls || []).filter((l) => l.producto_id || l.cantidad || l.texto);
      const i = base.findIndex((l) => l.producto_id === p.id);
      if (i >= 0) return base.map((l, j) => (j === i ? { ...l, cantidad: l.cantidad + 1 } : l));
      return [...base, { ...lineaVacia(), producto_id: p.id, cantidad: 1, costo: p.costo || 0 }];
    });
    toast(`+1 ${p.nombre}`);
  };
  const { modal: modalCodigo } = useEscaner(activos, sumar, toast, { activo: !leyendo && !guardando, onCreado: onGuardado });

  const leer = async () => {
    setLeyendo(true); setMsg("Leyendo la factura… puede tardar un minuto.");
    try {
      const [imagenes, alias] = await Promise.all([Promise.all(fotos.map(comprimir)), rest("factura_alias?select=texto,producto_id&order=veces.desc&limit=1000").catch(() => [])]);
      const aprendido = Object.fromEntries((alias || []).map((a) => [a.texto, a.producto_id]));
      const r = await funcion("leer-factura", { imagenes, productos: activos.map((p) => ({ id: p.id, nombre: p.nombre })),
        aprendidos: (alias || []).slice(0, 300).map((a) => ({ texto: a.texto, producto_id: a.producto_id })) });
      const existe = (id) => productos.some((p) => p.id === id && p.activo);
      const ls = (r.lineas || []).map((l) => {
        const conocido = aprendido[normTexto(l.texto || "")];
        return { ...lineaVacia(), texto: String(l.texto || ""), aprendido: !!(conocido && existe(conocido)),
        producto_id: conocido && existe(conocido) ? conocido : existe(l.producto_id) ? l.producto_id : "",
        cantidad: Math.max(0, Math.round(Number(l.cantidad) || 0)), costo: Math.max(0, Math.round(Number(l.costo) || 0)), duda: l.duda ? String(l.duda) : "",
        nuevo: { nombre: String(l.texto || ""), precio: 0, categoria: "Paquetes" } };
      });
      if (!ls.length) { setMsg("No se encontraron productos en la foto. Tome una foto más clara o escriba el pedido a mano."); return; }
      setProveedor(String(r.proveedor || "")); setLineas(ls); setMsg("");
    } catch (e) {
      setMsg("No se pudo leer la factura (" + e.message + "). Intente otra vez o escríbala a mano.");
    } finally { setLeyendo(false); }
  };

  const cambiar = (i, k, v) => setLineas((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const total = (lineas || []).reduce((a, l) => a + l.cantidad * l.costo, 0);

  const guardar = async () => {
    const ls = lineas.filter((l) => l.cantidad > 0);
    if (!ls.length) return toast("Escriba al menos un producto con unidades", true);
    if (ls.some((l) => !l.producto_id && (!l.nuevo.nombre.trim() || !l.nuevo.precio))) return toast("A los productos nuevos les falta nombre o precio de venta", true);
    setGuardando(true);
    try {
      let orden = productos.reduce((a, p) => Math.max(a, p.orden || 0), 0);
      for (const l of ls) {
        if (!l.producto_id) {
          const id = "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
          await rest("productos", { method: "POST", prefer: "return=minimal", body: JSON.stringify({ id, nombre: l.nuevo.nombre.trim(), precio: l.nuevo.precio, categoria: l.nuevo.categoria, costo: l.costo || null, stock: 0, orden: ++orden }) });
          l.producto_id = id;
        }
      }
      await rpc("registrar_pedido", { p: { proveedor: proveedor.trim(), total, items: ls.map((l) => ({ producto_id: l.producto_id, nombre: productos.find((p) => p.id === l.producto_id)?.nombre || l.nuevo.nombre, cantidad: l.cantidad, costo: l.costo || null,
        texto: l.texto || null, texto_norm: l.texto ? normTexto(l.texto) : null })) } });
      toast("Pedido guardado. El inventario ya se actualizó ✓");
      setFotos([]); setLineas(null); setProveedor(""); onGuardado();
    } catch (e) { toast("No se pudo guardar el pedido: " + e.message, true); }
    finally { setGuardando(false); }
  };

  if (!lineas) return (
    <section className="card" style={{ maxWidth: 820, margin: "0 auto" }}>
      <h2>Recibir un pedido</h2>
      <p className="muted">Tome una foto de la factura. Si tiene varias hojas, tome una foto de cada una.</p>
      <label className="shot">📷 {fotos.length ? "Agregar otra foto" : "Tomar foto de la factura"}
        <input type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => { setFotos((f) => [...f, ...e.target.files].slice(0, 5)); e.target.value = ""; }} />
      </label>
      <div className="thumbs">{fotos.map((f, i) => <img key={i} alt="Factura" src={URL.createObjectURL(f)} />)}</div>
      <div className="two">
        <button className="btn" onClick={() => { setLineas([lineaVacia()]); setProveedor(""); }}>Escribir a mano</button>
        <button className="btn pri big" disabled={!fotos.length || leyendo} onClick={leer}>{leyendo ? "Leyendo…" : "Leer factura"}</button>
      </div>
      {msg && <p className="muted">{msg}</p>}
      <p className="muted">🔫 ¿Tiene el lector? Escanee cada producto que llegó: cada escaneo suma 1 unidad.</p>
      {modalCodigo}
    </section>
  );

  return (
    <section style={{ maxWidth: 900, margin: "0 auto" }}>
      <h2>Revise el pedido</h2>
      <p className="muted">Corrija lo que esté mal. La cantidad es en <b>unidades</b> y el costo es <b>por unidad</b>.
        Lo que asigne aquí <b>se recuerda</b>: la próxima factura ya lo trae asignado.
        Con el lector, cada producto escaneado <b>suma 1 unidad</b>.</p>
      {modalCodigo}
      {lineas.some((l) => l.texto) && (
        <p className="chip fija" style={{ fontSize: 15, padding: "6px 12px" }}>
          {lineas.filter((l) => l.aprendido).length} de {lineas.filter((l) => l.texto).length} productos reconocidos por facturas anteriores
        </p>
      )}
      <label className="lb">Proveedor</label>
      <input className="in" value={proveedor} onChange={(e) => setProveedor(e.target.value)} />
      <div style={{ marginTop: 12 }}>
        {lineas.map((l, i) => (
          <div className="rl" key={i}>
            {l.texto && <div className="muted">En la factura: <b>{l.texto}</b> {l.aprendido ? <span className="chip fija">Reconocido ✓</span> : !l.producto_id ? <span className="chip diaria">Asígnelo una vez</span> : null}</div>}
            <div className="f">
              <div><label>Producto</label>
                <select className="in" value={l.producto_id} onChange={(e) => { cambiar(i, "producto_id", e.target.value); cambiar(i, "aprendido", false); }}>
                  <option value="">➕ Producto nuevo</option>
                  {activos.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                </select></div>
              <div><label>Unidades</label><input className="in" inputMode="numeric" value={l.cantidad || ""} onChange={(e) => cambiar(i, "cantidad", parseInt(e.target.value.replace(/\D/g, ""), 10) || 0)} /></div>
              <div><label>Costo c/u</label><Plata value={l.costo} onChange={(v) => cambiar(i, "costo", v)} /></div>
            </div>
            {!l.producto_id && (
              <div className="f" style={{ marginTop: 8 }}>
                <div><label>Nombre del producto nuevo</label><input className="in" value={l.nuevo.nombre} onChange={(e) => cambiar(i, "nuevo", { ...l.nuevo, nombre: e.target.value })} /></div>
                <div><label>Precio de venta</label><Plata value={l.nuevo.precio} onChange={(v) => cambiar(i, "nuevo", { ...l.nuevo, precio: v })} /></div>
                <div><label>Tipo</label><select className="in" value={l.nuevo.categoria} onChange={(e) => cambiar(i, "nuevo", { ...l.nuevo, categoria: e.target.value })}>{CATS.map((c) => <option key={c}>{c}</option>)}</select></div>
              </div>
            )}
            {l.duda && <div className="doubt">⚠ {l.duda}</div>}
            <button className="link" onClick={() => setLineas((ls) => ls.filter((_, j) => j !== i))}>Quitar esta línea</button>
          </div>
        ))}
      </div>
      <button className="btn full" onClick={() => setLineas((ls) => [...ls, lineaVacia()])}>+ Agregar otro producto</button>
      <div className="total"><span>Total del pedido</span><strong>{fmtMoney(total)}</strong></div>
      <div className="two">
        <button className="btn" onClick={() => { setLineas(null); setFotos([]); }}>Cancelar</button>
        <button className="btn ok big" disabled={guardando} onClick={guardar}>{guardando ? "Guardando…" : "Guardar pedido"}</button>
      </div>
    </section>
  );
}

// ---------- Inventario ----------
const nivel = (st) => (st <= 3 ? "bajo" : st <= 8 ? "medio" : "ok");
export function Inventario({ productos, perfil, onCambio, toast }) {
  const [q, setQ] = useState("");
  const [filtro, setFiltro] = useState("todos");
  const [ed, setEd] = useState(null);
  const [conteo, setConteo] = useState(false);
  const admin = perfil.rol === "admin";
  const activos = productos.filter((p) => p.activo);
  const { modal: modalCodigo } = useEscaner(activos, (p) => {
    if (admin) setEd({ ...p }); else toast(`${p.nombre}: quedan ${p.stock} · ${fmtMoney(p.precio)}`);
  }, toast, { activo: !conteo && !ed, conUnidades: admin, alCrear: false, onCreado: onCambio });
  if (conteo) return <Conteo productos={activos} toast={toast} onSalir={() => { setConteo(false); onCambio(); }} />;
  const bajos = activos.filter((p) => p.stock <= 3).length;
  const sinCosto = activos.filter((p) => p.costo == null).length;
  const valor = activos.reduce((a, p) => a + Math.max(0, p.stock) * (p.costo || 0), 0);
  const lista = activos.filter((p) => (!q || norm(p.nombre).includes(norm(q)))
    && (filtro === "todos" || (filtro === "bajo" ? p.stock <= 3 : p.costo == null)));
  const grupos = CATS.map((c) => [c, lista.filter((p) => p.categoria === c).sort((x, y) => x.stock - y.stock || x.nombre.localeCompare(y.nombre))])
    .concat([["Otros", lista.filter((p) => !CATS.includes(p.categoria))]]).filter(([, ps]) => ps.length);
  return (
    <section>
      <div className="kpis">
        <div className="kpi"><small>Productos</small><b>{activos.length}</b></div>
        <div className="kpi"><small>Por acabarse (3 o menos)</small><b style={{ color: bajos ? "var(--bad)" : undefined }}>{bajos}</b></div>
        <div className="kpi"><small>Sin costo cargado</small><b>{sinCosto}</b></div>
        <div className="kpi"><small>Valor del inventario (a costo)</small><b>{fmtMoney(valor)}</b></div>
      </div>
      <p className="muted">🔫 Con el lector: escanee un producto para {admin ? "abrirlo" : "ver cuántas quedan"}. Si es nuevo, le pregunta qué producto es y lo aprende.</p>
      {!admin && <p className="muted">Para corregir precios o unidades, avísele al administrador. Los pedidos nuevos se cargan en "Recibir pedido".</p>}
      <div className="row" style={{ marginBottom: 10 }}>
        <input className="in grow" type="search" placeholder="Buscar producto…" value={q} onChange={(e) => setQ(e.target.value)} />
        {admin && <button className="btn pri" onClick={() => setConteo(true)}>Hacer conteo</button>}
        {admin && <button className="btn" onClick={() => setEd({ nuevo: true, nombre: "", precio: 0, costo: null, stock: 0, categoria: "Paquetes" })}>+ Producto nuevo</button>}
      </div>
      <div className="pills">
        {[["todos", "Todos"], ["bajo", `Por acabarse (${bajos})`], ["sincosto", `Sin costo (${sinCosto})`]].map(([k, l]) => (
          <button key={k} className="pill" aria-pressed={filtro === k} onClick={() => setFiltro(k)}>{l}</button>
        ))}
      </div>
      {grupos.map(([cat, ps]) => (
        <div key={cat} className="invgrupo">
          <h3>{cat} <span className="muted">· {ps.length}</span></h3>
          <div className="list">
            {ps.map((p) => {
              const gana = p.costo != null ? p.precio - p.costo : null;
              return (
                <button key={p.id} className="invrow" disabled={!admin} onClick={() => setEd({ ...p })}>
                  <span className="nom">
                    <b>{p.nombre}</b>
                    <small>Precio {fmtMoney(p.precio)} · {p.costo != null ? <>Costo {fmtMoney(p.costo)} · Gana {fmtMoney(gana)}{p.precio ? ` (${Math.round((gana / p.precio) * 100)}%)` : ""}</> : <span className="sinc">sin costo</span>}</small>
                  </span>
                  <span className={"stk " + nivel(p.stock)}><b>{p.stock}</b><small>und</small></span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {!grupos.length && <p className="empty">{activos.length ? "No hay productos con ese filtro." : "Cargando productos…"}</p>}
      {modalCodigo}
      {ed && <EditarProducto p={ed} perfil={perfil} productos={productos} onClose={() => setEd(null)} onListo={() => { setEd(null); onCambio(); }} toast={toast} />}
    </section>
  );
}

// Conteo físico: escribir unidades contadas y costo de todos los productos en una sola pantalla
function Conteo({ productos, toast, onSalir }) {
  const [vals, setVals] = useState({}); // id -> { stock, costo }
  const [guardando, setGuardando] = useState(false);
  const [q, setQ] = useState("");
  const poner = (id, k, v) => setVals((o) => ({ ...o, [id]: { ...o[id], [k]: v } }));
  // Lector: cada escaneo suma 1 a lo contado de ese producto (empieza en 0)
  const [ultimo, setUltimo] = useState(null);
  const { modal: modalCodigo, todos } = useEscaner(productos, (p) => {
    const n = (vals[p.id]?.stock ?? 0) + 1;
    poner(p.id, "stock", n); setUltimo(p.id); toast(`${p.nombre}: ${n}`);
    setTimeout(() => document.getElementById("cnt-" + p.id)?.scrollIntoView({ block: "center", behavior: "smooth" }), 50);
  }, toast);
  const cambiados = Object.entries(vals).filter(([id, v]) => {
    const p = todos.find((x) => x.id === id);
    return p && ((v.stock !== undefined && v.stock !== p.stock) || (v.costo !== undefined && v.costo !== (p.costo ?? 0)));
  });
  const guardar = async () => {
    setGuardando(true);
    let ok = 0;
    try {
      for (const [id, v] of cambiados) {
        const body = {};
        if (v.stock !== undefined) body.stock = v.stock;
        if (v.costo !== undefined) body.costo = v.costo || null;
        await rest(`productos?id=eq.${encodeURIComponent(id)}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify(body) });
        ok++;
      }
      toast(`Conteo guardado: ${ok} productos actualizados ✓`); onSalir();
    } catch (e) { toast(`Se guardaron ${ok}. Error: ${e.message}`, true); }
    finally { setGuardando(false); }
  };
  const lista = todos.filter((p) => !q || norm(p.nombre).includes(norm(q)));
  return (
    <section>
      <div className="row" style={{ marginBottom: 10 }}>
        <h2 className="grow" style={{ margin: 0 }}>Conteo de inventario</h2>
        <button className="btn" onClick={() => (cambiados.length ? confirm("¿Salir sin guardar?") : true) && onSalir()}>Salir</button>
        <button className="btn ok" disabled={!cambiados.length || guardando} onClick={guardar}>{guardando ? "Guardando…" : `Guardar (${cambiados.length})`}</button>
      </div>
      <p className="muted">Escriba lo que contó y el costo por unidad. Solo se guardan los productos que cambie. Deje en blanco lo que no quiera cambiar.
        <br />🔫 Con el lector: escanee cada unidad que cuente; cada escaneo suma 1 a ese producto.</p>
      {modalCodigo}
      <input className="in" style={{ marginBottom: 10 }} type="search" placeholder="Buscar producto…" value={q} onChange={(e) => setQ(e.target.value)} />
      {CATS.map((cat) => {
        const ps = lista.filter((p) => p.categoria === cat);
        if (!ps.length) return null;
        return (
          <div key={cat} className="invgrupo">
            <h3>{cat}</h3>
            <div className="list">
              <div className="conteo h"><span>Producto</span><span>Contadas</span><span>Costo c/u</span></div>
              {ps.map((p) => {
                const v = vals[p.id] || {};
                return (
                  <div key={p.id} id={"cnt-" + p.id} className={"conteo" + (v.stock !== undefined || v.costo !== undefined ? " cambiado" : "")}
                    style={ultimo === p.id ? { outline: "3px solid var(--or)", outlineOffset: 2, borderRadius: 10 } : undefined}>
                    <span><b>{p.nombre}</b><small>Sistema: {p.stock} und{p.costo != null ? ` · costo ${fmtMoney(p.costo)}` : ""}</small></span>
                    <input className="in" inputMode="numeric" placeholder={String(p.stock)} value={v.stock ?? ""}
                      onChange={(e) => { const t = e.target.value.replace(/\D/g, ""); poner(p.id, "stock", t === "" ? undefined : parseInt(t, 10)); }} />
                    <Plata value={v.costo ?? 0} placeholder={p.costo != null ? fmtMoney(p.costo) : "$0"}
                      onChange={(c) => poner(p.id, "costo", c || undefined)} />
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
      <button className="btn ok big full" disabled={!cambiados.length || guardando} onClick={guardar}>{guardando ? "Guardando…" : `Guardar conteo (${cambiados.length} productos)`}</button>
    </section>
  );
}

function EditarProducto({ p, perfil, productos, onClose, onListo, toast }) {
  const [d, setD] = useState(p);
  const [compras, setCompras] = useState(null);
  const [cods, setCods] = useState([]);
  const [codNuevo, setCodNuevo] = useState("");
  const admin = perfil.rol === "admin";
  const cargarCods = async () => { if (p.nuevo) return; try { setCods(await rest(`codigos_barra?producto_id=eq.${encodeURIComponent(p.id)}&select=codigo`) || []); } catch { /* nada */ } };
  useCada(cargarCods, 600000, [p.id]);
  const agregarCod = async () => {
    const c = codNuevo.trim(); if (c.length < 4) return;
    try { await rest("codigos_barra", { method: "POST", prefer: "return=minimal", body: JSON.stringify({ codigo: c, producto_id: p.id }) }); setCodNuevo(""); pito(true); cargarCods(); }
    catch (e) { pito(false); toast(/duplicate|23505/.test(e.message) ? "Ese código ya es de otro producto" : e.message, true); }
  };
  const quitarCod = async (c) => { try { await rest(`codigos_barra?codigo=eq.${encodeURIComponent(c)}`, { method: "DELETE", prefer: "return=minimal" }); cargarCods(); } catch (e) { toast(e.message, true); } };
  useCada(async () => {
    if (p.nuevo) return;
    try {
      const filtro = encodeURIComponent(JSON.stringify([{ producto_id: p.id }]));
      const ps = await rest(`pedidos?items=cs.${filtro}&select=fecha,proveedor,items&order=creado_en.desc&limit=8`);
      setCompras((ps || []).map((x) => ({ ...x, it: (x.items || []).find((i) => i.producto_id === p.id) })).filter((x) => x.it));
    } catch { setCompras([]); }
  }, 600000, [p.id]);
  const guardar = async () => {
    if (!d.nombre.trim()) return toast("Escriba el nombre", true);
    try {
      const body = { nombre: d.nombre.trim(), precio: d.precio, costo: d.costo || null, stock: d.stock, categoria: d.categoria, activo: d.activo !== false };
      if (d.nuevo) await rest("productos", { method: "POST", prefer: "return=minimal", body: JSON.stringify({ ...body, id: "p" + Date.now().toString(36), orden: productos.reduce((a, x) => Math.max(a, x.orden || 0), 0) + 1 }) });
      else await rest(`productos?id=eq.${encodeURIComponent(p.id)}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify(admin ? body : { stock: d.stock }) });
      toast("Guardado ✓"); onListo();
    } catch (e) { toast("No se pudo guardar: " + e.message, true); }
  };
  return (
    <Modal onClose={onClose}>
      <h3>{d.nuevo ? "Producto nuevo" : d.nombre}</h3>
      {admin && <><label className="lb">Nombre</label><input className="in" value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} /></>}
      {admin && <div className="two">
        <div><label className="lb">Precio de venta</label><Plata value={d.precio} onChange={(v) => setD({ ...d, precio: v })} /></div>
        <div><label className="lb">Costo</label><Plata value={d.costo} onChange={(v) => setD({ ...d, costo: v })} /></div>
      </div>}
      <label className="lb">Unidades que hay (conteo)</label>
      <input className="in money" inputMode="numeric" value={d.stock} onChange={(e) => setD({ ...d, stock: parseInt(e.target.value.replace(/[^\d-]/g, ""), 10) || 0 })} />
      {admin && <><label className="lb">Tipo</label><select className="in" value={d.categoria} onChange={(e) => setD({ ...d, categoria: e.target.value })}>{CATS.map((c) => <option key={c}>{c}</option>)}</select></>}
      {!d.nuevo && (
        <>
          <label className="lb">Códigos de barras</label>
          {cods.length > 0 && <div className="pills" style={{ marginBottom: 8 }}>{cods.map((c) => (
            <span key={c.codigo} className="chip">{c.codigo}{admin && <button className="link" style={{ marginLeft: 6 }} onClick={() => quitarCod(c.codigo)}>✕</button>}</span>
          ))}</div>}
          <input className="in" placeholder="Toque aquí y escanee el producto" value={codNuevo} onChange={(e) => setCodNuevo(e.target.value.trim())}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); agregarCod(); } }} />
        </>
      )}
      {!d.nuevo && compras && compras.length > 0 && (
        <>
          <label className="lb">Últimas compras</label>
          <ul className="calc" style={{ marginTop: 0 }}>
            {compras.map((c, i) => (
              <li key={i}><span>{c.fecha.slice(8, 10)}/{c.fecha.slice(5, 7)} · {c.proveedor || "Sin proveedor"} · {c.it.cantidad} und</span>
                <b>{c.it.costo != null ? fmtMoney(c.it.costo) : "—"}</b></li>
            ))}
          </ul>
          <p className="muted">El costo del producto es el promedio de lo que hay en la nevera, según lo que costó cada compra.</p>
        </>
      )}
      {admin && !d.nuevo && <label className="check"><input type="checkbox" checked={d.activo === false} onChange={(e) => setD({ ...d, activo: !e.target.checked })} /> Ya no se vende (ocultar)</label>}
      <div className="two" style={{ marginTop: 14 }}><button className="btn" onClick={onClose}>Volver</button><button className="btn dark big" onClick={guardar}>Guardar</button></div>
    </Modal>
  );
}

// ---------- Cuentas de un grupo de ventas ----------
export function resumen(ventas) {
  const r = { total: 0, efectivo: 0, bold: 0, canchas: 0, cafeteria: 0, ganancia: 0, sinCosto: false, bonos: 0, cortesias: 0, costoCortesias: 0, nCortesias: 0, debe: 0, nDebe: 0, abonos: 0 };
  for (const v of ventas) {
    if (v.metodo === "cortesia") {
      // Regalos: no son ingreso; se cuentan aparte (valor a precio de venta y lo que costaron)
      r.cortesias += v.total; r.nCortesias++;
      for (const i of v.items || []) if (i.tipo !== "cancha" && i.costo != null) r.costoCortesias += i.costo * i.cantidad;
      continue;
    }
    r.efectivo += v.efectivo; r.bold += v.bold;
    if (v.deuda_id) { r.abonos += v.total; continue; } // pago de una deuda vieja: entra plata pero no es venta nueva
    r.total += v.total;
    if (v.debe > 0) { r.debe += v.debe; r.nDebe++; }
    for (const i of v.items || []) {
      const sub = (i.precio || 0) * (i.cantidad || 0);
      if (i.tipo === "cancha" || i.tipo === "abono_reserva") { r.canchas += sub; if (i.bono) r.bonos++; }
      else if (i.tipo === "abono_cuenta" || i.tipo === "abono_previo") r.cafeteria += sub; // abono de cuenta abierta: plata adelantada, se descuenta al cobrar
      else { r.cafeteria += sub; if (i.costo == null) r.sinCosto = true; else r.ganancia += sub - i.costo * i.cantidad; }
    }
  }
  return r;
}
const METODO = { efectivo: ["Efectivo", "fija"], bold: ["Bold / QR", "diaria"], dividido: ["Dividido", "blue"], gratis: ["Sin cobro (bono)", "bad"], cortesia: ["Cortesía", "especial"], debe: ["No pagó", "bad"] };

export function VentasDia({ ventas, onAnulada, toast, perfil }) {
  const [conf, setConf] = useState(null);
  const r = resumen(ventas);
  return (
    <section>
      <div className="kpis">
        <div className="kpi main"><small>Vendido hoy</small><b>{fmtMoney(r.total)}</b></div>
        <div className="kpi"><small>Canchas</small><b>{fmtMoney(r.canchas)}</b></div>
        <div className="kpi"><small>Cafetería</small><b>{fmtMoney(r.cafeteria)}</b></div>
        <div className="kpi"><small>Efectivo</small><b>{fmtMoney(r.efectivo)}</b></div>
        <div className="kpi"><small>Bold / QR</small><b>{fmtMoney(r.bold)}</b></div>
        <div className="kpi"><small>Ganancia cafetería{r.sinCosto ? " *" : ""}</small><b>{fmtMoney(r.ganancia)}</b></div>
        {r.nCortesias > 0 && <div className="kpi"><small>Cortesías ({r.nCortesias})</small><b style={{ color: "var(--pur)" }}>{fmtMoney(r.cortesias)}</b></div>}
        {r.nDebe > 0 && <div className="kpi"><small>Quedaron debiendo ({r.nDebe})</small><b style={{ color: "var(--bad)" }}>{fmtMoney(r.debe)}</b></div>}
        {r.abonos > 0 && <div className="kpi"><small>Cobrado de deudas</small><b>{fmtMoney(r.abonos)}</b></div>}
      </div>
      {r.sinCosto && <p className="muted">* Algunos productos todavía no tienen costo, así que no cuentan en la ganancia.</p>}
      <div className="list">
        {ventas.length ? ventas.map((v) => (
          <div className="li" key={v.id}>
            <span className="t">{new Date(v.creado_en).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" })}</span>
            <div>{(v.items || []).map((i) => (i.tipo === "cancha" ? i.nombre : `${i.cantidad} × ${i.nombre}`)).join(", ")}<br />
              <span className={"chip " + METODO[v.metodo][1]}>{METODO[v.metodo][0]}{v.metodo === "dividido" ? `: ${fmtMoney(v.efectivo)} efectivo + ${fmtMoney(v.bold)} Bold` : ""}{v.metodo === "cortesia" ? ` · autorizó ${v.autorizado_nombre}` : ""}</span>
              {v.debe > 0 && <span className="chip bad" style={{ marginLeft: 6 }}>{v.cliente_nombre} quedó debiendo {fmtMoney(v.debe)}</span>}
              {v.motivo && <div className="muted">Motivo: {v.motivo}</div>}
              {v.nota && <div className="muted">📝 {v.nota}</div>}</div>
            <div className="r">{fmtMoney(v.total)}{v.sinSubir ? <><br /><span className="chip bad">Sin subir</span></> : perfil?.rol === "admin" && <><br /><button className="link" onClick={() => setConf(v)}>Anular</button></>}</div>
          </div>
        )) : <p className="empty">Todavía no hay ventas hoy.</p>}
      </div>
      {conf && <Confirmar titulo="¿Anular esta venta?" texto={`${fmtMoney(conf.total)} · ${METODO[conf.metodo][0]}. Solo anule si fue un error. Los productos vuelven al inventario.`} si="Sí, anular"
        onNo={() => setConf(null)} onSi={async () => { try { await rpc("anular_venta", { p_id: conf.id }); toast("Venta anulada"); setConf(null); onAnulada(); } catch (e) { toast("No se pudo anular: " + e.message, true); } }} />}
    </section>
  );
}

// ---------- Cierre de caja ----------
export function Cierre({ ventas, perfil, toast }) {
  const [base, setBase] = useState(0);
  const [contado, setContado] = useState(0);
  const [hayConteo, setHayConteo] = useState(false);
  const [guardado, setGuardado] = useState(null);
  const [notas, setNotas] = useState("");
  const [abiertas, setAbiertas] = useState([]);
  const [confirmarAbiertas, setConfirmarAbiertas] = useState(false);
  useCada(async () => { try { setAbiertas(await rest("cuentas_abiertas?estado=eq.abierta&select=nombre,items") || []); } catch { /* nada */ } }, 30000, []);
  const hoy = hoyYMD();
  useCada(async () => { try { const c = await rest(`cierres?fecha=eq.${hoy}`); setGuardado(c?.[0] || null); if (c?.[0]?.notas) setNotas((n) => n || c[0].notas); } catch { /* reintenta */ } }, 60000, [hoy]);
  const r = resumen(ventas);
  const esperado = base + r.efectivo, dif = contado - esperado;
  const guardar = async () => {
    if (!hayConteo) return toast("Escriba el efectivo que contó", true);
    const sinSubir = leerCola().length;
    if (abiertas.length && !confirmarAbiertas) { setConfirmarAbiertas(true); return toast(`Ojo: hay ${abiertas.length} cuenta(s) abiertas sin cobrar. Si igual quiere cerrar, toque Guardar otra vez.`, true); }
    if (sinSubir) return toast(`Hay ${sinSubir} venta(s) guardadas en la tablet sin subir. Espere a que vuelva el internet para cerrar.`, true);
    try {
      const row = { fecha: hoy, quien: perfil.nombre, base, efectivo_ventas: r.efectivo, bold_ventas: r.bold, canchas: r.canchas, cafeteria: r.cafeteria, total: r.total, contado, esperado, diferencia: dif, ventas: ventas.length, notas: notas.trim() || null, quedo_debiendo: r.debe, cobrado_deudas: r.abonos, creado_en: new Date().toISOString() };
      await rest("cierres?on_conflict=fecha", { method: "POST", prefer: "resolution=merge-duplicates,return=minimal", body: JSON.stringify(row) });
      setGuardado(row); toast("Cierre guardado ✓");
    } catch (e) { toast(e.message === "Sin internet" ? "Sin internet: el cierre se guarda cuando vuelva la conexión." : "No se pudo guardar el cierre: " + e.message, true); }
  };
  return (
    <section className="cols2">
      <div className="card">
        <h2>Cierre de hoy</h2>
        <p className="muted">Hoy {new Date().toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long" })} · cierra {perfil.nombre}</p>
        <label className="lb">Base con la que abrió la caja</label>
        <Plata value={base} onChange={setBase} />
        <label className="lb">Efectivo que contó al cerrar</label>
        <Plata value={contado} onChange={(v) => { setContado(v); setHayConteo(true); }} />
        {hayConteo && <div className={"change " + (dif === 0 ? "ok" : "bad")}>{dif === 0 ? "La caja cuadra" : dif < 0 ? "Falta dinero" : "Sobra dinero"}<strong>{dif === 0 ? "✓" : fmtMoney(Math.abs(dif))}</strong></div>}
        {abiertas.length > 0 && <div className="offline">🧾 Hay <b>{abiertas.length} cuenta(s) abiertas</b> sin cobrar ({abiertas.map((c) => c.nombre).join(", ")}). Cóbrelas o páselas a "No pagó" antes de cerrar.</div>}
        <label className="lb">Anotaciones del día</label>
        <textarea className="in" rows={4} value={notas} onChange={(e) => setNotas(e.target.value)} placeholder="Lo que pasó hoy: un cliente que no pagó, una pelea, algo dañado, por qué falta o sobra plata…" />
        <button className="btn dark big full" style={{ marginTop: 14 }} onClick={guardar}>Guardar cierre</button>
        {guardado && <p className="muted">Cierre guardado por {guardado.quien || "—"}. Diferencia: {fmtMoney(guardado.diferencia)}. Puede guardarlo otra vez si corrige algo.</p>}
      </div>
      <div className="card">
        <h2>Cuentas del día</h2>
        <ul className="calc">
          <li><span>Base de caja</span><b>{fmtMoney(base)}</b></li>
          <li><span>Efectivo recibido{r.abonos > 0 ? " (incluye pagos de deudas)" : ""}</span><b>{fmtMoney(r.efectivo)}</b></li>
          <li><span><b>Debe haber en caja</b></span><b>{fmtMoney(esperado)}</b></li>
          <li><span>Ventas por Bold / QR</span><b>{fmtMoney(r.bold)}</b></li>
          <li><span>Canchas</span><b>{fmtMoney(r.canchas)}</b></li>
          <li><span>Cafetería</span><b>{fmtMoney(r.cafeteria)}</b></li>
          <li><span>Total vendido</span><b>{fmtMoney(r.total)}</b></li>
          {r.debe > 0 && <li><span>Quedaron debiendo hoy ({r.nDebe})</span><b style={{ color: "var(--bad)" }}>{fmtMoney(r.debe)}</b></li>}
          {r.abonos > 0 && <li><span>Cobrado de deudas</span><b>{fmtMoney(r.abonos)}</b></li>}
        </ul>
        <p className="muted">Revise que el total de Bold coincida con lo que muestra la app de Bold.</p>
      </div>
    </section>
  );
}
