import React, { useState, useMemo, useEffect } from "react";
import { rest, rpc, reservasDelDia, precioCancha, fmtMoney, horaBonita, hoyYMD, ymd, fechaLocal, telReserva, telBonito } from "../lib/api.js";
import { Modal, Confirmar, Chip, HORAS, TIPOS, DEP_FIJA, DEP_DIARIA, useCada, Plata } from "./comun.jsx";
import { venderSeguro } from "../lib/cola.js";

const hh = (r) => parseInt(String(r.hora).slice(0, 2), 10);

// Valor a cobrar de una reserva en un día
export const DESC_POLICIA = 5000;
export function valorReserva(r, tarifas) {
  // Algunos clientes tienen precio propio por hora (ej. Deportivo Pasto: $25.000)
  const propio = r.clientes?.precio_hora;
  const tarifa = propio ?? (precioCancha(tarifas, r.canchas?.formato || "Fútbol 6", r.hora) || 0);
  if (propio != null) return { tarifa, descuento: 0, policia: 0, deposito: 0, cobrar: r.es_gratis ? 0 : tarifa, propio: true, cobroMensual: !!r.clientes?.cobro_mensual };
  if (r.es_gratis) return { tarifa, descuento: 0, policia: 0, deposito: 0, cobrar: 0 };
  const descuento = Math.round((tarifa * (r.descuento_porcentaje || 0)) / 100);
  // Policías: $5.000 menos por hora, a cualquier hora
  const policia = r.clientes?.es_policia ? Math.min(DESC_POLICIA, tarifa - descuento) : 0;
  // En las del día el depósito es un abono; en las fijas es una garantía que se queda.
  const deposito = !r.es_fija && r.deposito_pagado ? r.monto_deposito || 0 : 0;
  return { tarifa, descuento, policia, deposito, cobrar: Math.max(0, tarifa - descuento - policia - deposito) };
}

export function Dia({ canchas, tarifas, perfil, cobradas, onCobrar, onNueva, toast }) {
  const [fecha, setFecha] = useState(hoyYMD());
  const [reservas, setReservas] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [err, setErr] = useState("");
  const [sel, setSel] = useState(null);

  const cargar = async () => {
    try { setReservas(await reservasDelDia(fecha)); setErr(""); }
    catch (e) { setErr("No se pudieron cargar las reservas. " + e.message); }
    finally { setCargando(false); }
  };
  useCada(cargar, 20000, [fecha]);

  const mover = (dias) => { const d = fechaLocal(fecha); d.setDate(d.getDate() + dias); setFecha(ymd(d)); setCargando(true); };
  const t0 = fechaLocal(fecha).toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long" });
  const titulo = t0.charAt(0).toUpperCase() + t0.slice(1);
  const sinCancha = reservas.filter((r) => !r.cancha_id);
  const en = (cid, h) => reservas.filter((r) => r.cancha_id === cid && hh(r) === h);
  const actual = sel && reservas.find((r) => r.id === sel);

  return (
    <section>
      <div className="daybar">
        <button className="btn" onClick={() => mover(-1)} aria-label="Día anterior">‹</button>
        <span className="t">{titulo}</span>
        <button className="btn" onClick={() => mover(1)} aria-label="Día siguiente">›</button>
        {fecha !== hoyYMD() && <button className="btn" onClick={() => setFecha(hoyYMD())}>Hoy</button>}
        <input type="date" className="in" style={{ width: "auto" }} value={fecha} onChange={(e) => e.target.value && setFecha(e.target.value)} />
        <span className="muted">{reservas.length} reservas · toque una cancha libre para reservar</span>
      </div>
      {err && <p className="err">{err}</p>}
      {sinCancha.length > 0 && (
        <div className="card" style={{ marginBottom: 12 }}>
          <b>Sin cancha asignada:</b>{" "}
          {sinCancha.map((r) => <button key={r.id} className="pill" style={{ marginLeft: 6 }} onClick={() => setSel(r.id)}>{horaBonita(r.hora)} · {r.clientes?.nombre}</button>)}
        </div>
      )}
      <div className="grid-dia">
        <div />
        {canchas.map((c) => <div key={c.id} className="hd">{c.nombre}</div>)}
        {HORAS.map((h) => (
          <React.Fragment key={h}>
            <div className="hr">{horaBonita(h)}</div>
            {canchas.map((c) => {
              const rs = en(c.id, h);
              if (!rs.length) {
                return <button key={c.id} className="cell libre" onClick={() => onNueva({ fecha, hora: h, cancha_id: c.id })}>{cargando ? "…" : "Libre"}</button>;
              }
              const r = rs[0];
              const pagada = cobradas.has(r.id + "|" + fecha);
              return (
                <button key={c.id} className={"cell oc " + (r.estado === "pendiente" ? "pendiente" : r.tipo) + (pagada ? " cobrada" : "")} onClick={() => setSel(r.id)}>
                  <b>{r.clientes?.nombre || "Cliente"}</b>
                  <small>{pagada ? "✓ Cobrada" : r.estado === "pendiente" ? "⏳ Por confirmar" : TIPOS[r.tipo]}{rs.length > 1 ? ` · +${rs.length - 1} más` : ""}</small>
                </button>
              );
            })}
          </React.Fragment>
        ))}
      </div>
      {actual && (
        <Detalle r={actual} fecha={fecha} canchas={canchas} tarifas={tarifas} perfil={perfil} reservas={reservas}
          pagada={cobradas.has(actual.id + "|" + fecha)} toast={toast}
          onCobrar={() => { onCobrar(actual, fecha); setSel(null); }}
          onClose={() => setSel(null)} onCambio={cargar} />
      )}
    </section>
  );
}

// Fichas para la hora gratis de un cliente
function Fichas({ clienteId, perfil, toast }) {
  const [f, setF] = useState(null);
  const [editar, setEditar] = useState(false);
  const [n, setN] = useState("");
  const cargar = async () => { try { const r = await rpc("fichas_cliente", { p_cliente: clienteId }); setF(r?.[0] || null); } catch { setF(null); } };
  useEffect(() => { cargar(); }, [clienteId]);
  if (!f) return null;
  const puede = perfil.rol !== "vendedor";
  return (
    <div className="fichas">
      <span>🎟️ Fichas: <b>{f.fichas} de {f.necesarias}</b>{f.gratis_disponible ? " · ¡La siguiente es gratis!" : !f.al_dia ? " · tiene deuda pendiente" : ""}</span>
      {puede && !editar && <button className="link" style={{ color: "var(--blue)" }} onClick={() => { setN(String(f.fichas)); setEditar(true); }}>Corregir fichas</button>}
      {editar && (
        <span className="row">
          <input className="in" style={{ width: 90 }} inputMode="numeric" value={n} onChange={(e) => setN(e.target.value.replace(/\D/g, ""))} autoFocus />
          <button className="btn" onClick={async () => {
            try { await rpc("fijar_fichas", { p_cliente: clienteId, p_fichas: parseInt(n || "0", 10) }); toast("Fichas actualizadas ✓"); setEditar(false); cargar(); }
            catch (e) { toast(e.message, true); }
          }}>Guardar</button>
          <button className="link" style={{ color: "var(--mut)" }} onClick={() => setEditar(false)}>Cancelar</button>
        </span>
      )}
    </div>
  );
}


// ---------- Firma de la hora jugada (clientes con cuenta de cobro) ----------
function Firma({ r, fecha, valor, perfil, toast }) {
  const [hecha, setHecha] = useState(undefined);
  const [abierto, setAbierto] = useState(false);
  const cargar = async () => {
    try { const f = await rest(`horas_firmadas?reserva_id=eq.${r.id}&fecha=eq.${fecha}&select=firmado_por,firma,creado_en,registrado_por_nombre`); setHecha(f?.[0] || null); }
    catch { setHecha(null); }
  };
  useEffect(() => { cargar(); }, [r.id, fecha]);
  if (hecha === undefined) return null;
  return (
    <div className="firma-box">
      {hecha ? (<>
        <div><b>✍️ Hora firmada</b> por {hecha.firmado_por} · {new Date(hecha.creado_en).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" })}</div>
        <img src={hecha.firma} alt={`Firma de ${hecha.firmado_por}`} className="firma-img" />
      </>) : (<>
        <div>Esta hora no se cobra aquí: va en la <b>cuenta de cobro</b> ({fmtMoney(valor)} la hora). Cuando terminen de jugar, pídale al encargado que firme.</div>
        <button className="btn pri big full" style={{ marginTop: 10 }} onClick={() => setAbierto(true)}>✍️ Firmar hora jugada</button>
      </>)}
      {abierto && <PadFirma titulo={`${r.clientes?.nombre} · ${r.canchas?.nombre} · ${horaBonita(r.hora)}`} onClose={() => setAbierto(false)}
        onListo={async (nombre, imagen) => {
          try {
            await rest("horas_firmadas", { method: "POST", prefer: "return=minimal", body: JSON.stringify({
              reserva_id: r.id, fecha, cliente_id: r.cliente_id, cancha: r.canchas?.nombre, hora: r.hora, valor, firmado_por: nombre, firma: imagen, registrado_por_nombre: perfil.nombre }) });
            toast("Hora firmada ✓"); setAbierto(false); cargar();
          } catch (e) { toast("No se pudo guardar la firma: " + e.message, true); }
        }} />}
    </div>
  );
}

function PadFirma({ titulo, onClose, onListo }) {
  const ref = React.useRef(null);
  const [nombre, setNombre] = useState("");
  const [trazo, setTrazo] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    const c = ref.current; const ctx = c.getContext("2d");
    const escala = window.devicePixelRatio || 1;
    c.width = c.clientWidth * escala; c.height = c.clientHeight * escala; ctx.scale(escala, escala);
    ctx.lineWidth = 2.6; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#111827";
    let pintando = false;
    const pos = (e) => { const b = c.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    const abajo = (e) => { pintando = true; c.setPointerCapture(e.pointerId); const [x, y] = pos(e); ctx.beginPath(); ctx.moveTo(x, y); e.preventDefault(); };
    const mover = (e) => { if (!pintando) return; const [x, y] = pos(e); ctx.lineTo(x, y); ctx.stroke(); setTrazo(true); e.preventDefault(); };
    const arriba = () => { pintando = false; };
    c.addEventListener("pointerdown", abajo); c.addEventListener("pointermove", mover); c.addEventListener("pointerup", arriba); c.addEventListener("pointercancel", arriba);
    return () => { c.removeEventListener("pointerdown", abajo); c.removeEventListener("pointermove", mover); c.removeEventListener("pointerup", arriba); c.removeEventListener("pointercancel", arriba); };
  }, []);
  const borrar = () => { const c = ref.current; c.getContext("2d").clearRect(0, 0, c.width, c.height); setTrazo(false); };
  return (
    <Modal onClose={onClose}>
      <h3>Firma de hora jugada</h3>
      <p className="muted" style={{ marginTop: 0 }}>{titulo}</p>
      <label className="lb">Nombre de quien firma</label>
      <input className="in" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej.: profesor Carlos" />
      <label className="lb">Firme aquí con el dedo</label>
      <canvas ref={ref} className="pad-firma" />
      <button className="link" style={{ marginTop: 6 }} onClick={borrar}>Borrar y firmar de nuevo</button>
      <div className="two" style={{ marginTop: 12 }}>
        <button className="btn" onClick={onClose}>Volver</button>
        <button className="btn ok big" disabled={!trazo || nombre.trim().length < 3 || ocupado}
          onClick={async () => { setOcupado(true); await onListo(nombre.trim(), ref.current.toDataURL("image/png")); setOcupado(false); }}>{ocupado ? "Guardando…" : "Guardar firma"}</button>
      </div>
    </Modal>
  );
}

function Detalle({ r, fecha, canchas, tarifas, perfil, reservas, pagada, toast, onCobrar, onClose, onCambio }) {
  const [conf, setConf] = useState(null);
  const v = valorReserva(r, tarifas);
  const ocupadas = new Set(reservas.filter((x) => x.id !== r.id && hh(x) === hh(r)).map((x) => x.cancha_id));
  const libres = canchas.filter((c) => c.id !== r.cancha_id && !ocupadas.has(c.id) && c.formato === (r.canchas?.formato || c.formato));
  const hacer = async (fn, ok) => { try { await fn(); toast(ok); await onCambio(); setConf(null); onClose(); } catch (e) { toast("No se pudo: " + e.message, true); } };
  const patch = (body) => rest(`reservas?id=eq.${r.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify(body) });

  if (conf) return <Confirmar {...conf} onNo={() => setConf(null)} />;
  return (
    <Modal onClose={onClose}>
      <h3>{r.clientes?.nombre || "Cliente"}</h3>
      <p className="row" style={{ margin: "4px 0 10px" }}>
        <Chip tipo={r.tipo} />
        <span className="chip">{r.canchas?.nombre || "Sin cancha"} · {horaBonita(r.hora)}</span>
        {r.cancha_flexible && <span className="chip blue">Se puede mover</span>}
        {r.clientes?.de_confianza && <span className="chip fija">De confianza</span>}
        {r.clientes?.es_policia && <span className="chip blue">👮 Policía</span>}
        {pagada && <span className="chip fija">✓ Cobrada</span>}
      </p>
      {r.estado === "pendiente" && <Confirmacion r={r} perfil={perfil} toast={toast} onListo={async () => { await onCambio(); onClose(); }} />}
      {r.estado !== "pendiente" && telReserva(r) && <p className="muted">Cel. <a href={`tel:${telReserva(r)}`}>{telBonito(telReserva(r))}</a></p>}
      <ul className="calc">
        <li><span>Valor de la hora{v.propio ? " (precio especial)" : ""}</span><b>{fmtMoney(v.tarifa)}</b></li>
        {v.descuento > 0 && <li><span>Descuento {r.descuento_porcentaje}% {r.motivo_descuento ? `(${r.motivo_descuento})` : ""}</span><b>-{fmtMoney(v.descuento)}</b></li>}
        {v.policia > 0 && <li><span>Descuento policía</span><b>-{fmtMoney(v.policia)}</b></li>}
        {v.deposito > 0 && <li><span>Ya pagó por adelantado</span><b>-{fmtMoney(v.deposito)}</b></li>}
        {r.es_gratis && <li><span>Hora gratis por bono</span><b>$0</b></li>}
        {v.cobroMensual ? <li><span><b>Se cobra</b></span><b>En la cuenta de cobro</b></li> : <li><span><b>Cobrar hoy</b></span><b>{fmtMoney(v.cobrar)}</b></li>}
        <li><span>{r.es_fija ? "Depósito" : "Pago por adelantado"}</span><b>{r.monto_deposito
          ? (r.deposito_pagado ? `Pagado (${fmtMoney(r.monto_deposito)})` : `Por confirmar en Bold (${fmtMoney(r.monto_deposito)})`)
          : r.es_fija ? "Sin depósito" : "Paga en la cancha"}</b></li>
      </ul>
      {r.notas && <p className="muted">{r.notas}</p>}
      {r.cliente_id && !v.cobroMensual && <Fichas clienteId={r.cliente_id} perfil={perfil} toast={toast} />}

      {v.cobroMensual ? <Firma r={r} fecha={fecha} valor={v.tarifa} perfil={perfil} toast={toast} />
        : !pagada && perfil.rol !== "vendedor" && <button className="btn ok big full" style={{ marginTop: 14 }} onClick={onCobrar}>Cobrar {fmtMoney(v.cobrar)}</button>}

      {libres.length > 0 && (
        <>
          <label className="lb">Mover a otra cancha{r.es_fija ? " (todas las semanas)" : ""}</label>
          <div className="pills">
            {libres.map((c) => <button key={c.id} className="pill free" onClick={() => hacer(() => patch({ cancha_id: c.id }), `Movida a ${c.nombre}`)}>{c.nombre}</button>)}
          </div>
        </>
      )}

      <div className="two" style={{ marginTop: 10 }}>
        {r.monto_deposito > 0 && (
          <button className="btn" onClick={() => hacer(() => patch({ deposito_pagado: !r.deposito_pagado }), "Depósito actualizado")}>
            {r.deposito_pagado ? "Quitar pago" : r.es_fija ? "Marcar depósito pagado" : "Ya vi el pago en Bold"}
          </button>
        )}
        {r.cliente_id && (
          <button className="btn" onClick={() => hacer(() => rest(`clientes?id=eq.${r.cliente_id}`, { method: "PATCH", prefer: "return=minimal",
            body: JSON.stringify({ de_confianza: !r.clientes?.de_confianza, confianza_marcada_por: r.clientes?.de_confianza ? null : perfil.nombre }) }), "Cliente actualizado")}>
            {r.clientes?.de_confianza ? "Quitar confianza" : "Marcar de confianza"}
          </button>
        )}
        {r.cliente_id && (
          <button className="btn" onClick={() => hacer(() => rest(`clientes?id=eq.${r.cliente_id}`, { method: "PATCH", prefer: "return=minimal",
            body: JSON.stringify({ es_policia: !r.clientes?.es_policia, policia_marcado_por: r.clientes?.es_policia ? null : perfil.nombre }) }), r.clientes?.es_policia ? "Ya no es policía" : "Marcado como policía: −$5.000 por hora")}>
            {r.clientes?.es_policia ? "Quitar policía" : "👮 Es policía"}
          </button>
        )}
        {r.es_fija && (
          <button className="btn" onClick={() => setConf({ titulo: "¿Avisó que no viene esta semana?", texto: "Se libera la cancha solo este día. La reserva fija sigue las otras semanas.", si: "Sí, avisó", peligro: false,
            onSi: () => hacer(() => rest("reserva_excepciones", { method: "POST", prefer: "return=minimal", body: JSON.stringify({ reserva_id: r.id, fecha, motivo: "avisó" }) }), "Cancha liberada este día") })}>
            Avisó que no viene
          </button>
        )}
        <button className="btn" onClick={() => setConf(r.es_fija
          ? { titulo: "¿No vino y no avisó?", texto: "Pierde el depósito y la cancha fija queda libre. Para volver a tenerla debe pagar otra vez el depósito.", si: "Sí, no vino",
              onSi: () => hacer(() => patch({ estado: "no_asistio", deposito_pagado: false, notas: [r.notas, `No vino el ${fecha}: perdió el depósito`].filter(Boolean).join("; ") }), "Marcado: no vino") }
          : { titulo: "¿No vino?", texto: "La reserva queda marcada como no asistió" + (r.deposito_pagado ? " y pierde el depósito." : "."), si: "Sí, no vino",
              onSi: () => hacer(() => patch({ estado: "no_asistio" }), "Marcado: no vino") })}>
          No vino
        </button>
        <button className="btn" style={{ color: "var(--bad)" }} onClick={() => setConf({ titulo: "¿Cancelar la reserva?", texto: r.es_fija ? "Se cancela la reserva fija de todas las semanas." : "Se libera la cancha.", si: "Sí, cancelar",
          onSi: () => hacer(() => patch({ estado: "cancelada" }), "Reserva cancelada") })}>
          Cancelar reserva
        </button>
      </div>
      <button className="btn full" style={{ marginTop: 12 }} onClick={onClose}>Cerrar</button>
    </Modal>
  );
}

// Llamar / escribir y marcar como confirmada (reservas hechas por la página)
export function Confirmacion({ r, perfil, toast, onListo, compacto }) {
  const tel = telReserva(r);
  const [ocupado, setOcupado] = useState(false);
  const confirmar = async () => {
    setOcupado(true);
    try {
      await rest(`reservas?id=eq.${r.id}`, { method: "PATCH", prefer: "return=minimal",
        body: JSON.stringify({ estado: "confirmada", confirmada_por: perfil.nombre, confirmada_en: new Date().toISOString() }) });
      toast("Reserva confirmada ✓"); await onListo();
    } catch (e) { toast("No se pudo confirmar: " + e.message, true); setOcupado(false); }
  };
  const msg = encodeURIComponent(`Hola ${r.clientes?.nombre || ""}, te escribimos de Arena Fútbol Club para confirmar tu reserva de la ${r.canchas?.nombre || "cancha"} el ${fechaLocal(r.fecha).toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long" })} a las ${horaBonita(r.hora)}. ¿Nos confirmas?`);
  return (
    <div className="confirma">
      {!compacto && <p style={{ margin: "0 0 8px" }}><b>⏳ Por confirmar.</b> La hizo el cliente por la página. Llámelo y márquela como confirmada.</p>}
      {tel ? (
        <div className="two">
          <a className="btn" href={`tel:${tel}`}>📞 {telBonito(tel)}</a>
          <a className="btn" href={`https://wa.me/57${tel}?text=${msg}`} target="_blank" rel="noreferrer">WhatsApp</a>
        </div>
      ) : <p className="muted">El cliente no dejó celular.</p>}
      <button className="btn ok big full" style={{ marginTop: 8 }} disabled={ocupado} onClick={confirmar}>Ya hablé con el cliente: confirmar</button>
    </div>
  );
}

// ---------- Nueva reserva ----------
export function NuevaReserva({ canchas, tarifas, perfil, previo, onListo, toast }) {
  const [fecha, setFecha] = useState(previo?.fecha || hoyYMD());
  const [hora, setHora] = useState(previo?.hora ?? null);
  const [canchaId, setCanchaId] = useState(previo?.cancha_id || null);
  const [ocupadas, setOcupadas] = useState([]);
  const [q, setQ] = useState("");
  const [encontrados, setEncontrados] = useState([]);
  const [cliente, setCliente] = useState(null);
  const [nuevo, setNuevo] = useState({ nombre: "", telefono: "", cedula: "" });
  const [tipo, setTipo] = useState("diaria");
  const [repite, setRepite] = useState(false);
  const [depPagado, setDepPagado] = useState(false);
  const [abono, setAbono] = useState(0); // lo que abona: lo escribe la caja (0 = el valor de siempre)
  const [metodoAbono, setMetodoAbono] = useState("efectivo");
  const [confianza, setConfianza] = useState(false);
  const [policiaNuevo, setPoliciaNuevo] = useState(false);
  const [fichas, setFichas] = useState(null);
  const [usarGratis, setUsarGratis] = useState(false);
  useEffect(() => {
    setFichas(null); setUsarGratis(false);
    if (!cliente?.id) return;
    rpc("fichas_cliente", { p_cliente: cliente.id }).then((r) => { setFichas(r?.[0] || null); setUsarGratis(!!r?.[0]?.gratis_disponible); }).catch(() => {});
  }, [cliente?.id]);
  const [cumple, setCumple] = useState(false);
  const [descuento, setDescuento] = useState(0);
  const [notas, setNotas] = useState("");
  const [guardando, setGuardando] = useState(false);
  const esAdmin = perfil.rol === "admin";

  useCada(async () => { try { setOcupadas(await reservasDelDia(fecha)); } catch { /* reintenta */ } }, 30000, [fecha]);

  const buscar = async (texto) => {
    setQ(texto);
    const limpio = texto.replace(/[^\p{L}\p{N} ]/gu, "").trim();
    if (limpio.length < 2) { setEncontrados([]); return; }
    try {
      const p = encodeURIComponent(`*${limpio}*`);
      setEncontrados(await rest(`clientes?or=(nombre.ilike.${p},cedula.ilike.${p},telefono.ilike.${p})&order=nombre&limit=8&select=id,nombre,telefono,cedula,de_confianza,es_policia`) || []);
    } catch { setEncontrados([]); }
  };

  const cancha = canchas.find((c) => c.id === canchaId);
  const ocupada = (cid, h) => ocupadas.some((r) => r.cancha_id === cid && hh(r) === h);
  const deConfianza = confianza || cliente?.de_confianza;
  // Fijas: depósito de garantía. Del día: abono opcional.
  const montoBase = tipo === "fija" ? DEP_FIJA : tipo === "diaria" && depPagado ? DEP_DIARIA : 0;
  const monto = deConfianza ? 0 : depPagado && abono > 0 ? abono : montoBase;
  const caja = perfil.rol !== "vendedor";
  const tarifa = cancha && hora != null ? precioCancha(tarifas, cancha.formato, `${hora}:00`) : null;
  const pct = cumple ? 10 : descuento;
  const listo = canchaId && hora != null && (cliente || nuevo.nombre.trim()) && !ocupada(canchaId, hora);

  const elegirTipo = (t) => { setTipo(t); setRepite(t !== "diaria"); };

  const guardar = async () => {
    setGuardando(true);
    try {
      let clienteId = cliente?.id;
      if (!clienteId) {
        const creado = await rest("clientes", { method: "POST", body: JSON.stringify({
          nombre: nuevo.nombre.trim(), telefono: nuevo.telefono.trim() || null, cedula: nuevo.cedula.trim() || null,
          de_confianza: confianza, confianza_marcada_por: confianza ? perfil.nombre : null,
          es_policia: policiaNuevo, policia_marcado_por: policiaNuevo ? perfil.nombre : null }) });
        clienteId = creado[0].id;
      } else if (policiaNuevo && !cliente.es_policia) {
        await rest(`clientes?id=eq.${clienteId}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ es_policia: true, policia_marcado_por: perfil.nombre, ...(confianza && !cliente.de_confianza ? { de_confianza: true, confianza_marcada_por: perfil.nombre } : {}) }) });
      } else if (confianza && !cliente.de_confianza) {
        await rest(`clientes?id=eq.${clienteId}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ de_confianza: true, confianza_marcada_por: perfil.nombre }) });
      }
      const creada = await rest("reservas", { method: "POST", body: JSON.stringify({
        cancha_id: canchaId, cliente_id: clienteId, fecha, hora: `${String(hora).padStart(2, "0")}:00`,
        tipo, es_fija: repite, estado: "confirmada", origen: "caja",
        monto_deposito: monto, deposito_pagado: monto > 0 && depPagado,
        descuento_porcentaje: pct, motivo_descuento: cumple ? "cumpleaños" : pct > 0 ? `especial (${perfil.nombre})` : null,
        es_gratis: usarGratis && !repite,
        notas: notas.trim() || null }) });
      // El abono que entra a la caja queda como venta, para que el cierre cuadre (al cobrar la cancha se descuenta)
      if (caja && depPagado && monto > 0 && creada?.[0]?.id) {
        const nom = cliente?.nombre || nuevo.nombre.trim();
        try {
          await venderSeguro({ metodo: metodoAbono, total: monto, efectivo: metodoAbono === "efectivo" ? monto : 0, bold: metodoAbono === "bold" ? monto : 0,
            recibido: metodoAbono === "efectivo" ? monto : 0, vueltas: 0, nota: `Abono de reserva · ${fecha}`,
            items: [{ tipo: "abono_reserva", nombre: `Abono reserva · ${cancha?.nombre} · ${horaBonita(`${hora}:00`)} · ${nom}`, precio: monto, cantidad: 1,
              reserva_id: creada[0].id, cancha: cancha?.nombre, hora: `${String(hora).padStart(2, "0")}:00`, fecha_juego: fecha, reserva_tipo: tipo, cliente: nom }] });
        } catch (e) { toast("La reserva quedó guardada, pero el abono no entró a la caja: " + e.message, true); }
      }
      toast(usarGratis && !repite ? "Reserva guardada ✓ (hora gratis)" : "Reserva guardada ✓");
      onListo(fecha);
    } catch (e) {
      toast(e.message.includes("clientes_cedula_key") ? "Ya existe un cliente con esa cédula: búsquelo arriba." : "No se pudo guardar: " + e.message, true);
    } finally { setGuardando(false); }
  };

  return (
    <section className="card" style={{ maxWidth: 820, margin: "0 auto" }}>
      <h2>Nueva reserva</h2>
      <div className="row">
        <div className="grow"><label className="lb">Día</label><input type="date" className="in" value={fecha} onChange={(e) => e.target.value && setFecha(e.target.value)} /></div>
      </div>
      <label className="lb">Hora</label>
      <div className="pills">
        {HORAS.map((h) => (
          <button key={h} className="pill" aria-pressed={hora === h} onClick={() => setHora(h)}>{horaBonita(h)}</button>
        ))}
      </div>
      <label className="lb">Cancha</label>
      <div className="pills">
        {canchas.map((c) => {
          const oc = hora != null && ocupada(c.id, hora);
          return <button key={c.id} className={"pill" + (oc ? "" : " free")} disabled={oc} aria-pressed={canchaId === c.id} onClick={() => setCanchaId(c.id)}>
            {c.nombre}{oc ? " (ocupada)" : ""}</button>;
        })}
      </div>
      {tarifa != null && <p className="muted">Valor de la hora: <b>{fmtMoney(tarifa)}</b></p>}

      <label className="lb">Cliente</label>
      {cliente ? (
        <div className="row card" style={{ padding: 10 }}>
          <b className="grow">{cliente.nombre}{cliente.telefono ? ` · ${cliente.telefono}` : ""}</b>
          {cliente.de_confianza && <span className="chip fija">De confianza</span>}
          {cliente.es_policia && <span className="chip blue">👮 Policía · −$5.000 por hora</span>}
          <button className="link" onClick={() => setCliente(null)}>Cambiar</button>
        </div>
      ) : (
        <>
          <input className="in" placeholder="Buscar por nombre, cédula o celular…" value={q} onChange={(e) => buscar(e.target.value)} />
          {encontrados.length > 0 && (
            <div className="found">
              {encontrados.map((c) => <button key={c.id} onClick={() => { setCliente(c); setEncontrados([]); }}>
                <b>{c.nombre}</b> <span className="muted">{[c.telefono, c.cedula && `CC ${c.cedula}`].filter(Boolean).join(" · ")}</span>
                {c.de_confianza ? " · De confianza" : ""}</button>)}
            </div>
          )}
          <p className="muted" style={{ margin: "10px 0 0" }}>¿Cliente nuevo? Escriba sus datos:</p>
          <div className="row">
            <input className="in grow" placeholder="Nombre" value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} />
            <input className="in grow" placeholder="Celular" inputMode="tel" value={nuevo.telefono} onChange={(e) => setNuevo({ ...nuevo, telefono: e.target.value })} />
            <input className="in grow" placeholder="Cédula (opcional)" inputMode="numeric" value={nuevo.cedula} onChange={(e) => setNuevo({ ...nuevo, cedula: e.target.value })} />
          </div>
        </>
      )}

      <label className="lb">Tipo de reserva</label>
      <div className="pills">
        {["diaria", "fija", ...(esAdmin ? ["academia", "especial"] : [])].map((t) => (
          <button key={t} className="pill" aria-pressed={tipo === t} onClick={() => elegirTipo(t)}>{TIPOS[t]}</button>
        ))}
      </div>
      <label className="check"><input type="checkbox" checked={repite} onChange={(e) => setRepite(e.target.checked)} /> Se repite todas las semanas a esta hora</label>
      {!cliente?.de_confianza && (
        <label className="check"><input type="checkbox" checked={confianza} onChange={(e) => setConfianza(e.target.checked)} /> Cliente de confianza (no deja depósito)</label>
      )}
      {!cliente?.es_policia && (
        <label className="check"><input type="checkbox" checked={policiaNuevo} onChange={(e) => setPoliciaNuevo(e.target.checked)} /> 👮 Es policía ($5.000 menos por hora, siempre)</label>
      )}
      {deConfianza ? (
        <p className="muted">Cliente de confianza: no necesita depósito.</p>
      ) : tipo === "fija" || tipo === "diaria" ? (<>
        <label className={"check" + (tipo === "fija" ? " warn" : "")}><input type="checkbox" checked={depPagado} onChange={(e) => { setDepPagado(e.target.checked); if (e.target.checked && !abono) setAbono(tipo === "fija" ? DEP_FIJA : DEP_DIARIA); }} />
          {tipo === "fija" ? " Ya pagó el depósito" : " Dejó un abono (opcional)"}</label>
        {depPagado && (
          <div className="card" style={{ margin: "6px 0 4px", padding: 12 }}>
            <label className="lb" style={{ marginTop: 0 }}>¿Cuánto abonó?</label>
            <Plata value={abono} onChange={setAbono} />
            {tarifa != null && abono > tarifa && tipo === "diaria" && <p className="muted" style={{ color: "var(--bad)" }}>Es más que el valor de la hora ({fmtMoney(tarifa)}).</p>}
            {caja && (<>
              <div className="muted" style={{ marginTop: 8 }}>¿Cómo lo pagó? (entra a la caja de hoy)</div>
              <div className="pills" style={{ marginTop: 4 }}>
                <button className="pill" aria-pressed={metodoAbono === "efectivo"} onClick={() => setMetodoAbono("efectivo")}>Efectivo</button>
                <button className="pill" aria-pressed={metodoAbono === "bold"} onClick={() => setMetodoAbono("bold")}>Bold / QR</button>
              </div>
            </>)}
          </div>
        )}
      </>) : null}
      {fichas && <p className="muted" style={{ margin: "8px 0 0" }}>🎟️ {cliente.nombre} lleva {fichas.fichas} de {fichas.necesarias} fichas{!fichas.al_dia ? " · tiene deuda pendiente, no puede usar la gratis" : ""}.</p>}
      {fichas?.gratis_disponible && !repite && (
        <label className="check warn"><input type="checkbox" checked={usarGratis} onChange={(e) => setUsarGratis(e.target.checked)} /> Esta hora le sale gratis (completó sus fichas)</label>
      )}
      <label className="check"><input type="checkbox" checked={cumple} onChange={(e) => setCumple(e.target.checked)} /> Cumpleaños: 10% de descuento</label>
      {esAdmin && !cumple && (
        <><label className="lb">Descuento especial (%)</label>
          <input className="in" style={{ maxWidth: 160 }} inputMode="numeric" value={descuento || ""} placeholder="0"
            onChange={(e) => setDescuento(Math.min(100, parseInt(e.target.value.replace(/\D/g, ""), 10) || 0))} /></>
      )}
      <label className="lb">Notas (opcional)</label>
      <input className="in" value={notas} onChange={(e) => setNotas(e.target.value)} />
      {canchaId && hora != null && ocupada(canchaId, hora) && <p className="err" style={{ marginTop: 12 }}>Esa cancha ya está ocupada a esa hora.</p>}
      <button className="btn pri big full" style={{ marginTop: 16 }} disabled={!listo || guardando} onClick={guardar}>
        {guardando ? "Guardando…" : "Guardar reserva"}
      </button>
    </section>
  );
}
