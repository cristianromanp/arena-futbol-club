import React, { useState, useEffect, useMemo, useRef } from "react";
import "./staff.css";
import { entrar, salir, sesionActual, rest, hoyYMD, fmtMoney, modoLento, ponerModoLento } from "../lib/api.js";
import { useToast, useCada } from "./comun.jsx";
import { Dia, NuevaReserva } from "./Dia.jsx";
import { Vender, Pedido, Inventario, VentasDia, Cierre, lineaCancha } from "./Caja.jsx";
import { Informe } from "./Informe.jsx";
import { Equipo } from "./Equipo.jsx";
import { PorConfirmar } from "./PorConfirmar.jsx";
import { PorCobrar } from "./PorCobrar.jsx";
import { CuentaCobro } from "./CuentaCobro.jsx";
import { leerCola, leerErrores, subirCola, ventasDeLaCola, descartarError } from "../lib/cola.js";

function Login({ onEntrar }) {
  const [usuario, setUsuario] = useState("");
  const [clave, setClave] = useState("");
  const [err, setErr] = useState("");
  const [cargando, setCargando] = useState(false);
  const go = async (e) => {
    e.preventDefault(); setCargando(true); setErr("");
    try { onEntrar(await entrar(usuario, clave)); } catch (x) { setErr(x.message); } finally { setCargando(false); }
  };
  return (
    <div className="st" style={{ display: "grid", placeItems: "center", padding: 16 }}>
      <form className="card" style={{ width: "min(420px,100%)" }} onSubmit={go}>
        <h2>Arena Fútbol Club</h2>
        <p className="muted">Entre con su usuario (o cédula) y su clave</p>
        <label className="lb" htmlFor="em">Usuario o cédula</label>
        <input id="em" className="in" autoCapitalize="none" autoCorrect="off" autoComplete="username" value={usuario} onChange={(e) => setUsuario(e.target.value)} />
        <label className="lb" htmlFor="pw">Clave</label>
        <input id="pw" className="in" type="password" autoComplete="current-password" value={clave} onChange={(e) => setClave(e.target.value)} />
        {err && <p className="err" style={{ marginTop: 12 }}>{err}</p>}
        <button className="btn pri big full" style={{ marginTop: 16 }} disabled={cargando || !usuario || !clave}>{cargando ? "Entrando…" : "Entrar"}</button>
      </form>
    </div>
  );
}

export default function StaffApp() {
  const [sesion, setSesion] = useState(sesionActual());
  useEffect(() => {
    const f = () => setSesion(null);
    window.addEventListener("arena-sesion-vencida", f);
    return () => window.removeEventListener("arena-sesion-vencida", f);
  }, []);
  if (!sesion?.perfil) return <Login onEntrar={setSesion} />;
  return <Panel perfil={sesion.perfil} onSalir={() => { salir(); setSesion(null); }} />;
}

function Panel({ perfil, onSalir }) {
  const [tab, setTab] = useState("dia");
  const [canchas, setCanchas] = useState([]);
  const [tarifas, setTarifas] = useState([]);
  const [productosServidor, setProductos] = useState([]);
  const [cuenta, setCuenta] = useState(null); // cuenta abierta cargada en el pedido
  const [ventasServidor, setVentas] = useState([]);
  const [cola, setCola] = useState(leerCola());
  const [errores, setErrores] = useState(leerErrores());
  const [enLinea, setEnLinea] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  const [lento, setLento] = useState(modoLento());
  useEffect(() => { const f = () => setLento(modoLento()); window.addEventListener("arena-modo-lento", f); return () => window.removeEventListener("arena-modo-lento", f); }, []);
  const [carrito, setCarrito] = useState([]);
  const [previo, setPrevio] = useState(null);
  const [err, setErr] = useState("");
  const [visto, setVisto] = useState(null);
  const [toastVista, toast] = useToast();
  const admin = perfil.rol === "admin";
  // Lo vendido sin internet todavía no está descontado en el servidor: se descuenta aquí
  const productos = useMemo(() => {
    const menos = {};
    for (const v of leerCola()) for (const i of v.items || []) if (i.tipo === "producto") menos[i.producto_id] = (menos[i.producto_id] || 0) + i.cantidad;
    return Object.keys(menos).length ? productosServidor.map((p) => (menos[p.id] ? { ...p, stock: p.stock - menos[p.id] } : p)) : productosServidor;
  }, [productosServidor, cola]);
  const caja = admin || perfil.rol === "caja"; // vendedor: solo reservas de canchas

  useEffect(() => {
    Promise.all([rest("canchas?activa=eq.true&order=orden.asc"), rest("tarifas?select=*")])
      .then(([c, t]) => { setCanchas(c || []); setTarifas(t || []); })
      .catch((e) => setErr("No se pudo conectar. Revise el internet. " + e.message));
  }, []);
  // Sin internet: las ventas quedan en la tablet; se suben solas cuando vuelve
  useEffect(() => {
    const cambio = () => { setCola(leerCola()); setErrores(leerErrores()); };
    const online = () => { setEnLinea(true); subir(); };
    const offline = () => setEnLinea(false);
    const recargar = () => { cargarVentas(); cargarProductos(); };
    window.addEventListener("arena-subidas", recargar);
    window.addEventListener("arena-cola", cambio); window.addEventListener("online", online); window.addEventListener("offline", offline);
    return () => { window.removeEventListener("arena-subidas", recargar); window.removeEventListener("arena-cola", cambio); window.removeEventListener("online", online); window.removeEventListener("offline", offline); };
  }, []);
  const subir = async () => {
    const n = await subirCola();
    if (n) { if (!modoLento()) toast(`Volvió el internet: ${n} venta(s) subidas ✓`); cargarVentas(); cargarProductos(); }
  };
  useCada(subir, 15000, []);
  const ventas = useMemo(() => {
    const ids = new Set(ventasServidor.map((v) => v.id_local).filter(Boolean));
    return [...ventasDeLaCola(hoyYMD()).filter((v) => !ids.has(v.id_local)), ...ventasServidor];
  }, [ventasServidor, cola]);
  const cargarProductos = async () => { try { setProductos(await rest("productos?order=orden.asc") || []); } catch { /* reintenta */ } };
  const cargarVentas = async () => {
    try { setVentas(await rest(`ventas?fecha=eq.${hoyYMD()}&anulada=is.false&order=creado_en.desc`) || []); setVisto(new Date()); setErr(""); }
    catch (e) { setErr("No se pudieron cargar las ventas. " + e.message); }
  };
  useCada(cargarProductos, 20000, []);

  // Reservas de la página pendientes de confirmar + aviso cuando llega una nueva
  const [pendientes, setPendientes] = useState([]);
  const [nuevas, setNuevas] = useState(false);
  const [avisos, setAvisos] = useState(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
  const vistas = useRef(null);
  const audio = useRef(null);
  useEffect(() => {
    // El navegador solo deja sonar después de que alguien toca la pantalla
    const prender = () => { try { audio.current ||= new (window.AudioContext || window.webkitAudioContext)(); audio.current.resume(); } catch { /* sin sonido */ } };
    document.addEventListener("pointerdown", prender);
    return () => document.removeEventListener("pointerdown", prender);
  }, []);
  const sonar = () => {
    try {
      const ctx = audio.current; if (!ctx) return;
      [0, 0.25].forEach((t) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = 880; g.gain.setValueAtTime(0.25, ctx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.2);
        o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.2);
      });
    } catch { /* sin sonido */ }
  };
  const cargarPendientes = async () => {
    try {
      const ps = await rest(`reservas?estado=eq.pendiente&fecha=gte.${hoyYMD()}&order=creado_en.asc&select=*,clientes(id,nombre,telefono,cedula,de_confianza,es_policia,cobro_mensual,precio_hora),canchas(id,nombre,formato)`) || [];
      setPendientes(ps);
      const ids = new Set(ps.map((p) => p.id));
      if (vistas.current) {
        const llegaron = ps.filter((p) => !vistas.current.has(p.id));
        if (llegaron.length) {
          setNuevas(true); sonar();
          toast(`Nueva reserva por confirmar: ${llegaron[0].clientes?.nombre || "cliente"}`);
          if (typeof Notification !== "undefined" && Notification.permission === "granted") {
            try { new Notification("Arena: nueva reserva por confirmar", { body: `${llegaron[0].clientes?.nombre || "Cliente"} · ${llegaron[0].canchas?.nombre} · ${String(llegaron[0].hora).slice(0, 5)}` }); } catch { /* sin aviso */ }
          }
        }
      }
      vistas.current = ids;
    } catch { /* reintenta */ }
  };
  useCada(cargarPendientes, 20000, []);
  useCada(() => caja && cargarVentas(), 15000, []);

  // Reservas ya cobradas (para no cobrarlas dos veces)
  const cobradas = useMemo(() => {
    const s = new Set();
    for (const v of ventas) for (const i of v.items || []) if (i.tipo === "cancha" && i.reserva_id) s.add(i.reserva_id + "|" + i.fecha_juego);
    return s;
  }, [ventas]);

  const tabs = [
    ["dia", "Canchas"], ["pendientes", "Por confirmar"], ...(caja ? [["vender", "Vender"]] : []), ["nueva", "Nueva reserva"],
    ...(caja ? [["cobrar", "Por cobrar"], ["pedido", "Recibir pedido"], ["inventario", "Inventario"], ["ventas", "Ventas de hoy"], ["cierre", "Cerrar caja"]] : []),
    ...(admin ? [["informe", "Informe"], ["equipo", "Equipo"]] : []),
  ];

  return (
    <div className="st">
      <header className="st-top">
        <div className="st-brand">Arena<small>{perfil.nombre} · {!caja ? "reservas" : visto ? "actualizado " + visto.toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" }) : "conectando…"}</small></div>
        <nav className="st-tabs" role="tablist">
          {tabs.map(([id, l]) => (
            <button key={id} role="tab" className="st-tab" aria-selected={tab === id} onClick={() => { setTab(id); if (id === "nueva") setPrevio(null); if (id === "pendientes") setNuevas(false); }}>
              {l}{id === "vender" && carrito.length > 0 && <span className="n">{cuenta ? "🧾" : carrito.length}</span>}
              {id === "pendientes" && pendientes.length > 0 && <span className={"n" + (nuevas ? " alerta" : "")} key={pendientes.length}>{pendientes.length}</span>}
            </button>
          ))}
        </nav>
        {caja && <button className="st-out" aria-pressed={lento} style={lento ? { background: "#f59e0b", color: "#111", borderRadius: 8, textDecoration: "none", fontWeight: 700 } : { textDecoration: "none", border: "1px solid #cfd8e6", borderRadius: 8, padding: "0 10px" }}
          onClick={() => { ponerModoLento(!lento); toast(!lento ? "🐢 Modo internet lento: las ventas se guardan al instante en la tablet y se suben por detrás" : "Modo normal ✓"); }}>
          {lento ? "🐢 Lento: ON" : "🐢 Internet lento"}</button>}
        <button className="st-out" onClick={onSalir}>Salir</button>
      </header>
      <main className="st-main">
        {lento && enLinea && caja && <div className="offline subiendo"><b>🐢 Modo internet lento.</b> Las ventas se guardan al instante en la tablet y se suben solas por detrás. Las cuentas abiertas y las reservas sí esperan al internet. Cuando el internet mejore, toque "Lento: ON" para apagarlo.</div>}
        {(!enLinea || cola.length > 0) && (
          <div className={"offline" + (enLinea ? " subiendo" : "")}>
            {!enLinea ? <b>⚠️ Sin internet.</b> : <b>⏳ Subiendo ventas…</b>}{" "}
            {caja ? `Pueden seguir vendiendo: las ventas se guardan en la tablet${cola.length ? ` (${cola.length} por subir)` : ""} y se suben solas cuando vuelva.` : "Las reservas se pueden ver, pero para crear o cambiar se necesita internet."}
          </div>
        )}
        {errores.length > 0 && caja && (
          <div className="err">
            <b>{errores.length} venta(s) hechas sin internet no se pudieron subir.</b> Avísele a Cristian o Daniela.
            {admin && errores.map((v) => <div key={v.id_local} className="row" style={{ marginTop: 6 }}>
              <span className="grow">{new Date(v.hecha_en).toLocaleString("es-CO")} · {fmtMoney(v.total)} · {(v.items || []).map((i) => i.nombre).join(", ")} — {v.error}</span>
              <button className="btn" onClick={() => descartarError(v.id_local)}>Quitar</button>
            </div>)}
          </div>
        )}
        {err && enLinea && <p className="err">{err}</p>}
        {tab === "pendientes" && <PorConfirmar pendientes={pendientes} tarifas={tarifas} perfil={perfil} toast={toast} onCambio={cargarPendientes}
          avisos={avisos} onActivarAvisos={async () => { try { setAvisos(await Notification.requestPermission()); } catch { setAvisos("unsupported"); } }} />}
        {tab === "dia" && <Dia canchas={canchas} tarifas={tarifas} perfil={perfil} cobradas={cobradas} toast={toast}
          onCobrar={(r, fecha) => { setCarrito((c) => (c.some((l) => l.key === "r" + r.id + fecha) ? c : [...c, lineaCancha(r, fecha, tarifas)])); setTab("vender"); }}
          onNueva={(p) => { setPrevio(p); setTab("nueva"); }} />}
        {tab === "vender" && caja && <Vender perfil={perfil} productos={productos} tarifas={tarifas} canchas={canchas} cobradas={cobradas} carrito={carrito} setCarrito={setCarrito} cuenta={cuenta} setCuenta={setCuenta} toast={toast}
          onVendido={() => { cargarVentas(); cargarProductos(); }} />}
        {tab === "nueva" && <NuevaReserva key={JSON.stringify(previo)} canchas={canchas} tarifas={tarifas} perfil={perfil} previo={previo} toast={toast}
          onListo={() => setTab("dia")} />}
        {tab === "cobrar" && caja && <PorCobrar perfil={perfil} toast={toast} onCobrado={cargarVentas} />}
        {tab === "pedido" && caja && <Pedido productos={productos} toast={toast} onGuardado={cargarProductos} />}
        {tab === "inventario" && caja && <Inventario productos={productos} perfil={perfil} toast={toast} onCambio={cargarProductos} />}
        {tab === "ventas" && caja && <VentasDia ventas={ventas} toast={toast} perfil={perfil} onAnulada={() => { cargarVentas(); cargarProductos(); }} />}
        {tab === "cierre" && caja && <Cierre ventas={ventas} perfil={perfil} toast={toast} />}
        {tab === "informe" && admin && <><Informe /><CuentaCobro toast={toast} /></>}
        {tab === "equipo" && admin && <Equipo perfil={perfil} toast={toast} />}
      </main>
      {toastVista}
    </div>
  );
}
