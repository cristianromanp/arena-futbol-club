import React, { useState } from "react";
import { rest, rpc, fmtMoney, fechaLocal } from "../lib/api.js";
import { Modal, Plata, Billetes, useCada } from "./comun.jsx";

const fechaBonita = (f) => fechaLocal(f).toLocaleDateString("es-CO", { weekday: "short", day: "numeric", month: "short" });
const horaYFecha = (t) => new Date(t).toLocaleString("es-CO", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

// Cuentas por cobrar: clientes que no pagaron o quedaron debiendo una parte.
export function PorCobrar({ perfil, toast, onCobrado }) {
  const admin = perfil.rol === "admin";
  const [ver, setVer] = useState("pendiente");
  const [deudas, setDeudas] = useState(null);
  const [abierta, setAbierta] = useState(null);
  const [movs, setMovs] = useState([]);
  const [accion, setAccion] = useState(null); // "pagar" | "nota" | "perdida"

  const cargar = async () => {
    try {
      const filtro = ver === "pendiente" ? "estado=eq.pendiente" : "estado=in.(pagada,perdida)";
      setDeudas(await rest(`deudas?${filtro}&order=creado_en.desc&limit=200`) || []);
    } catch (e) { toast("No se pudieron cargar las cuentas: " + e.message, true); }
  };
  useCada(cargar, 30000, [ver]);
  const cargarMovs = async (d) => {
    try { setMovs(await rest(`deuda_movimientos?deuda_id=eq.${d.id}&order=creado_en.asc`) || []); } catch { setMovs([]); }
  };
  const abrir = (d) => { setAbierta(d); setMovs([]); cargarMovs(d); };
  const refrescar = async () => {
    await cargar();
    if (abierta) {
      const [d] = await rest(`deudas?id=eq.${abierta.id}`);
      setAbierta(d || null); if (d) cargarMovs(d);
    }
  };

  const total = (deudas || []).reduce((a, d) => a + (d.monto - d.pagado), 0);

  return (
    <section>
      <div className="pills" style={{ marginBottom: 12 }}>
        <button className="pill" aria-pressed={ver === "pendiente"} onClick={() => setVer("pendiente")}>Por cobrar</button>
        <button className="pill" aria-pressed={ver !== "pendiente"} onClick={() => setVer("cerradas")}>Pagadas o perdidas</button>
      </div>
      {ver === "pendiente" && (
        <div className="kpis"><div className="kpi main"><small>Nos deben en total</small><b style={{ color: "var(--bad)" }}>{fmtMoney(total)}</b></div>
          <div className="kpi"><small>Cuentas abiertas</small><b>{deudas?.length ?? "…"}</b></div></div>
      )}
      <div className="list">
        {deudas === null ? <p className="empty">Cargando…</p> : deudas.length ? deudas.map((d) => (
          <button className="li" key={d.id} style={{ gridTemplateColumns: "minmax(0,1fr) auto", textAlign: "left" }} onClick={() => abrir(d)}>
            <div><b>{d.cliente_nombre}</b> <span className="muted">· {fechaBonita(d.fecha)}</span><br />
              <span className="muted">{d.detalle || "—"}</span>
              {d.estado !== "pendiente" && <><br /><span className={"chip " + (d.estado === "pagada" ? "fija" : "bad")}>{d.estado === "pagada" ? "Pagada" : "Perdida"}</span></>}
            </div>
            <div className="r"><b style={{ color: d.estado === "pendiente" ? "var(--bad)" : undefined }}>{fmtMoney(d.monto - d.pagado)}</b>
              {d.pagado > 0 && <><br /><small className="muted">de {fmtMoney(d.monto)}</small></>}</div>
          </button>
        )) : <p className="empty">{ver === "pendiente" ? "Nadie nos debe. 🙌" : "Todavía no hay cuentas cerradas."}</p>}
      </div>

      {abierta && !accion && (
        <Modal onClose={() => setAbierta(null)}>
          <h3>{abierta.cliente_nombre}</h3>
          <p className="muted" style={{ marginTop: 0 }}>{fechaBonita(abierta.fecha)} · registró {abierta.creado_por_nombre || "—"}{abierta.telefono ? ` · Cel. ${abierta.telefono}` : ""}</p>
          <p style={{ margin: "0 0 8px" }}>{abierta.detalle}</p>
          <ul className="calc">
            <li><span>Valor que quedó debiendo</span><b>{fmtMoney(abierta.monto)}</b></li>
            {abierta.pagado > 0 && <li><span>Ya pagó</span><b>{fmtMoney(abierta.pagado)}</b></li>}
            <li><span><b>Falta</b></span><b style={{ color: "var(--bad)" }}>{fmtMoney(abierta.monto - abierta.pagado)}</b></li>
          </ul>
          <h4 style={{ margin: "14px 0 6px" }}>Anotaciones y pagos</h4>
          <div className="list">
            {movs.length ? movs.map((m) => (
              <div className="li" key={m.id} style={{ gridTemplateColumns: "minmax(0,1fr)" }}>
                <div>
                  {m.tipo === "abono" && <b>💵 Pagó {fmtMoney(m.monto)} {m.metodo === "bold" ? "por Bold" : m.metodo === "dividido" ? "(efectivo + Bold)" : "en efectivo"}</b>}
                  {m.tipo === "perdida" && <b>Se dio por perdida</b>}
                  {m.texto && <div>{m.tipo === "nota" ? "📝 " : ""}{m.texto}</div>}
                  <div><small className="muted">{m.quien_nombre || "—"} · {horaYFecha(m.creado_en)}</small></div>
                </div>
              </div>
            )) : <p className="empty">Sin anotaciones.</p>}
          </div>
          {abierta.estado === "pendiente" && (<>
            <div className="two" style={{ marginTop: 12 }}>
              <button className="btn" onClick={() => setAccion("nota")}>Agregar anotación</button>
              <button className="btn ok big" onClick={() => setAccion("pagar")}>Registrar pago</button>
            </div>
            {admin && <button className="link" style={{ width: "100%", marginTop: 8 }} onClick={() => setAccion("perdida")}>Dar por perdida (no se va a cobrar)</button>}
          </>)}
          <button className="btn full" style={{ marginTop: 10 }} onClick={() => setAbierta(null)}>Cerrar</button>
        </Modal>
      )}
      {abierta && accion === "pagar" && <Abono deuda={abierta} toast={toast} onClose={() => setAccion(null)}
        onListo={async () => { setAccion(null); await refrescar(); onCobrado?.(); }} />}
      {abierta && accion === "nota" && <Texto titulo="Agregar anotación" placeholder="Ej.: llamé y dice que paga el viernes / dejó la cédula de Juan" boton="Guardar anotación"
        onClose={() => setAccion(null)} onGuardar={async (t) => { await rpc("nota_deuda", { p_id: abierta.id, p_texto: t }); toast("Anotación guardada ✓"); setAccion(null); refrescar(); }} toast={toast} />}
      {abierta && accion === "perdida" && <Texto titulo="Dar por perdida" placeholder="¿Por qué no se va a cobrar?" boton="Sí, dar por perdida" peligro
        onClose={() => setAccion(null)} onGuardar={async (t) => { await rpc("perder_deuda", { p_id: abierta.id, p_motivo: t }); toast("Cuenta cerrada como perdida"); setAccion(null); setAbierta(null); cargar(); }} toast={toast} />}
    </section>
  );
}

function Texto({ titulo, placeholder, boton, peligro, onClose, onGuardar, toast }) {
  const [t, setT] = useState("");
  const [ocupado, setOcupado] = useState(false);
  return (
    <Modal onClose={onClose}>
      <h3>{titulo}</h3>
      <textarea className="in" rows={4} autoFocus value={t} onChange={(e) => setT(e.target.value)} placeholder={placeholder} />
      <div className="two" style={{ marginTop: 12 }}>
        <button className="btn" onClick={onClose}>Volver</button>
        <button className={"btn big " + (peligro ? "bad" : "pri")} disabled={t.trim().length < 3 || ocupado}
          onClick={async () => { setOcupado(true); try { await onGuardar(t.trim()); } catch (e) { toast(e.message, true); setOcupado(false); } }}>{boton}</button>
      </div>
    </Modal>
  );
}

function Abono({ deuda, toast, onClose, onListo }) {
  const falta = deuda.monto - deuda.pagado;
  const [monto, setMonto] = useState(falta);
  const [metodo, setMetodo] = useState("efectivo");
  const [recibido, setRecibido] = useState(0);
  const [okEf, setOkEf] = useState(false);
  const [nota, setNota] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const listo = monto > 0 && monto <= falta && (metodo === "bold" || okEf);
  return (
    <Modal onClose={onClose}>
      <h3>Pago de {deuda.cliente_nombre}</h3>
      <p className="muted" style={{ marginTop: 0 }}>Falta {fmtMoney(falta)}. Puede pagar todo o una parte.</p>
      <label className="lb">¿Cuánto paga?</label>
      <Plata value={monto} onChange={(v) => setMonto(Math.min(v, falta))} />
      <div className="pills" style={{ marginTop: 8 }}>
        <button className="pill" aria-pressed={metodo === "efectivo"} onClick={() => setMetodo("efectivo")}>Efectivo</button>
        <button className="pill" aria-pressed={metodo === "bold"} onClick={() => setMetodo("bold")}>Bold / QR</button>
      </div>
      {metodo === "efectivo" && monto > 0 && (<>
        <div className="muted" style={{ marginTop: 10 }}>¿Con cuánto paga?</div>
        <Billetes debe={monto} onCambio={(r, ok) => { setRecibido(r); setOkEf(ok); }} />
      </>)}
      {metodo === "bold" && <p>Confirme que <b>el pago ya llegó</b> a Bold.</p>}
      <label className="lb">Anotación (opcional)</label>
      <input className="in" value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ej.: se le devolvió la cédula" />
      <div className="two" style={{ marginTop: 12 }}>
        <button className="btn" onClick={onClose}>Volver</button>
        <button className="btn ok big" disabled={!listo || ocupado} onClick={async () => {
          setOcupado(true);
          try {
            await rpc("abonar_deuda", { p: { deuda_id: deuda.id, monto, metodo, recibido: metodo === "efectivo" ? recibido : 0, nota } });
            toast(monto === falta ? "¡Deuda pagada completa! ✓" : `Pago de ${fmtMoney(monto)} guardado ✓`); onListo();
          } catch (e) { toast("No se pudo guardar: " + e.message, true); setOcupado(false); }
        }}>{ocupado ? "Guardando…" : "Guardar pago"}</button>
      </div>
    </Modal>
  );
}
