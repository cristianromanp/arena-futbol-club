import React, { useState, useEffect, useMemo } from "react";
import qrBold from "./assets/qrBold.js";
import "./publica.css";
import { SUPABASE_URL, SUPABASE_ANON_KEY, ymd, fmtMoney, horaBonita } from "./lib/api.js";

// Página pública de reservas: el cliente ve todas las canchas y horas del día y toca la que quiere.
// Llama a Supabase siempre como público (sin la sesión del equipo).
async function sb(path, options = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      "Content-Type": "application/json",
      Prefer: options.prefer || "return=representation",
    },
  });
  if (!res.ok) {
    const t = await res.text();
    let m = t;
    try { m = JSON.parse(t).message || t; } catch { /* texto */ }
    throw new Error(m);
  }
  const t = await res.text();
  return t ? JSON.parse(t) : null;
}

const HORAS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22];
const DIAS_VISIBLES = 14;

const LLAVE_BOLD = "@bold3164698391";
const TITULAR_BOLD = "Cristian Roman";
const ABONO_MINIMO = 10000; // el abono más pequeño que se acepta; el cliente puede abonar más
const hhmm = (h) => `${String(h).padStart(2, "0")}:00`;
const min = (t) => { const [a, b] = String(t).split(":").map(Number); return a * 60 + (b || 0); };
const precio = (tarifas, formato, h) => tarifas.find((t) => t.formato === formato && h * 60 >= min(t.hora_inicio) && h * 60 < min(t.hora_fin))?.precio ?? null;
// Celular colombiano: 10 dígitos que empiezan por 3 (se acepta con +57 o espacios)
const celular = (t) => { const d = String(t).replace(/\D/g, "").replace(/^57(?=3\d{9}$)/, ""); return /^3\d{9}$/.test(d) ? d : null; };
const corto = (n) => (n % 1000 === 0 ? `${n / 1000} mil` : fmtMoney(n));
const DIAS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

// Cómo pagar por Bold (QR o llave Bre-B)
function PagoBold({ monto }) {
  const [copiado, setCopiado] = useState(false);
  const copiar = async () => {
    try { await navigator.clipboard.writeText(LLAVE_BOLD); setCopiado(true); setTimeout(() => setCopiado(false), 2500); } catch { /* sin portapapeles */ }
  };
  return (
    <div className="pub-bold">
      <p className="pub-bold-monto">Paga <b>{fmtMoney(monto)}</b></p>
      <img src={qrBold} alt="Código QR de Bold para pagar" width="220" height="220" />
      <p className="muted" style={{ margin: "6px 0 4px" }}>Escanéalo desde la app de tu banco, Nequi o Daviplata.</p>
      <a className="pub-link" href={qrBold} download="QR-Arena-Bold.png">¿Estás en el celular? Descarga el QR y súbelo en tu banco</a>
      <p style={{ margin: "0 0 6px" }}>O transfiere a la llave Bre-B:</p>
      <button type="button" className="pub-llave" onClick={copiar}>
        <b>{LLAVE_BOLD}</b><span>{copiado ? "¡Copiada!" : "Copiar"}</span>
      </button>
      <p className="muted" style={{ marginTop: 10 }}>Sale a nombre de <b>{TITULAR_BOLD}</b>. Guarda el comprobante y envíalo por WhatsApp cuando te llamemos.</p>
    </div>
  );
}

export default function BookingApp() {
  const hoy = useMemo(() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }, []);
  const dias = useMemo(() => Array.from({ length: DIAS_VISIBLES }, (_, i) => { const d = new Date(hoy); d.setDate(d.getDate() + i); return d; }), [hoy]);

  const [canchas, setCanchas] = useState([]);
  const [tarifas, setTarifas] = useState([]);
  const [fijas, setFijas] = useState([]);
  const [nombres, setNombres] = useState({}); // "cancha|HH:MM" -> { quien, pendiente }
  const [delDia, setDelDia] = useState([]);
  const [excepciones, setExcepciones] = useState(new Set());
  const [cargando, setCargando] = useState(true);
  const [cargandoDia, setCargandoDia] = useState(false);
  const [error, setError] = useState("");

  const [fecha, setFecha] = useState(dias[0]);
  const [sel, setSel] = useState(null); // { cancha, h }
  const [paso, setPaso] = useState("elegir"); // elegir | datos | listo

  const [cedula, setCedula] = useState("");
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [nacimiento, setNacimiento] = useState("");
  const [clienteConocido, setClienteConocido] = useState(null); // null | { juegos, tieneCumple }
  const [pago, setPago] = useState("cancha");
  const [abono, setAbono] = useState(ABONO_MINIMO);
  const [guardando, setGuardando] = useState(false);
  const [codigo, setCodigo] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const [cs, ts, fj] = await Promise.all([
          sb("canchas?activa=eq.true&order=orden.asc"),
          sb("tarifas?select=formato,hora_inicio,hora_fin,precio"),
          sb("reservas?es_fija=eq.true&estado=in.(confirmada,pendiente)&select=id,cancha_id,hora,fecha"),
        ]);
        setCanchas(cs || []); setTarifas(ts || []); setFijas(fj || []);
      } catch (e) { setError("No pudimos cargar las canchas. Revisa tu internet e intenta de nuevo."); }
      finally { setCargando(false); }
    })();
  }, []);

  const cargarDia = async (f) => {
    setCargandoDia(true);
    try {
      const [rs, ex, ns] = await Promise.all([
        sb(`reservas?fecha=eq.${ymd(f)}&estado=in.(confirmada,pendiente)&select=cancha_id,hora`),
        sb(`reserva_excepciones?fecha=eq.${ymd(f)}&select=reserva_id`),
        sb("rpc/nombres_del_dia", { method: "POST", body: JSON.stringify({ p_fecha: ymd(f) }) }).catch(() => []),
      ]);
      setDelDia(rs || []); setExcepciones(new Set((ex || []).map((e) => e.reserva_id)));
      setNombres(Object.fromEntries((ns || []).map((n) => [n.cancha_id + "|" + n.hora.slice(0, 5), n])));
    } catch { setError("No pudimos cargar la disponibilidad. Intenta de nuevo."); }
    finally { setCargandoDia(false); }
  };
  useEffect(() => { cargarDia(fecha); setSel(null); }, [fecha]); // eslint-disable-line react-hooks/exhaustive-deps

  const ocupada = (cid, h) => {
    const t = hhmm(h);
    if (delDia.some((r) => r.cancha_id === cid && r.hora.slice(0, 5) === t)) return true;
    const dia = fecha.getDay();
    return fijas.some((r) => {
      if (r.cancha_id !== cid || r.hora.slice(0, 5) !== t || excepciones.has(r.id)) return false;
      const [y, m, d] = r.fecha.split("-").map(Number);
      const o = new Date(y, m - 1, d);
      return o.getDay() === dia && o <= fecha;
    });
  };
  const yaPaso = (h) => ymd(fecha) === ymd(new Date()) && h <= new Date().getHours();
  const libres = useMemo(() => canchas.reduce((a, c) => a + HORAS.filter((h) => precio(tarifas, c.formato, h) && !ocupada(c.id, h) && !yaPaso(h)).length, 0),
    [canchas, tarifas, delDia, fijas, excepciones, fecha]); // eslint-disable-line react-hooks/exhaustive-deps

  const valor = sel ? precio(tarifas, sel.cancha.formato, sel.h) : 0;
  const esCumple = (() => {
    if (!nacimiento) return false;
    const [, mm, dd] = nacimiento.split("-").map(Number);
    return fecha.getMonth() + 1 === mm && fecha.getDate() === dd;
  })();
  const valorFinal = esCumple ? Math.round(valor * 0.9) : valor;
  const seraGratis = !!clienteConocido?.gratis;
  const f0 = fecha.toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long" });
  const fechaTexto = f0.charAt(0).toUpperCase() + f0.slice(1);

  const buscarCliente = async () => {
    const c = cedula.replace(/\D/g, "");
    if (c.length < 5) { setClienteConocido(null); return; }
    try {
      const r = await sb("rpc/buscar_cliente_por_cedula", { method: "POST", body: JSON.stringify({ p_cedula: c }) });
      setClienteConocido(r?.length ? { id: r[0].id, fichas: r[0].fichas, necesarias: r[0].necesarias, gratis: r[0].gratis_disponible, alDia: r[0].al_dia, tieneCumple: r[0].tiene_fecha_nacimiento } : { nuevo: true });
    } catch { setClienteConocido(null); }
  };

  const confirmar = async () => {
    setGuardando(true); setError("");
    try {
      const c = cedula.replace(/\D/g, "");
      const r = await sb("rpc/buscar_cliente_por_cedula", { method: "POST", body: JSON.stringify({ p_cedula: c }) });
      let clienteId = r?.[0]?.id;
      if (clienteId) {
        if (nacimiento) await sb("rpc/guardar_cumpleanos", { method: "POST", prefer: "return=minimal", body: JSON.stringify({ p_cliente: clienteId, p_fecha: nacimiento }) });
      } else {
        clienteId = crypto.randomUUID();
        await sb("clientes", { method: "POST", prefer: "return=minimal",
          body: JSON.stringify({ id: clienteId, nombre: nombre.trim(), cedula: c, telefono: celular(telefono), fecha_nacimiento: nacimiento || null }) });
      }
      // Revisa otra vez que siga libre (por si alguien la tomó mientras llenaba los datos)
      const ya = await sb(`reservas?fecha=eq.${ymd(fecha)}&hora=eq.${hhmm(sel.h)}&cancha_id=eq.${sel.cancha.id}&estado=in.(confirmada,pendiente)&select=cancha_id`);
      if (ya?.length || ocupada(sel.cancha.id, sel.h)) { setError("Uy, alguien acaba de reservar esa cancha a esa hora. Escoge otra, por favor."); setPaso("elegir"); setSel(null); cargarDia(fecha); return; }
      await sb("reservas", { method: "POST", prefer: "return=minimal", body: JSON.stringify({
        // Queda pendiente hasta que el equipo llame a confirmar
        cancha_id: sel.cancha.id, cliente_id: clienteId, fecha: ymd(fecha), hora: hhmm(sel.h), estado: "pendiente", es_fija: false, telefono: celular(telefono),
        // El pago por adelantado es opcional; el equipo lo confirma cuando lo ve en Bold.
        deposito_pagado: false,
        monto_deposito: montoPagar,
        es_gratis: seraGratis, descuento_porcentaje: esCumple ? 10 : 0, motivo_descuento: esCumple ? "cumpleaños" : null,
      }) });
      setCodigo("AFC-" + Math.random().toString(36).slice(2, 7).toUpperCase());
      setPaso("listo");
    } catch (e) {
      if (/ya está reservada/.test(e.message)) { setError("Uy, alguien acaba de reservar esa cancha a esa hora. Escoge otra, por favor."); setPaso("elegir"); setSel(null); cargarDia(fecha); return; }
      setError("No se pudo guardar la reserva. Intenta de nuevo. (" + e.message + ")");
    } finally { setGuardando(false); }
  };

  const reiniciar = () => {
    setSel(null); setPaso("elegir"); setCedula(""); setNombre(""); setTelefono(""); setNacimiento("");
    setClienteConocido(null); setPago("cancha"); setCodigo(""); setError(""); cargarDia(fecha);
  };

  const telOk = !!celular(telefono);
  const abonoOk = pago !== "abono" || (abono >= ABONO_MINIMO && abono < valorFinal);
  const montoPagar = seraGratis ? 0 : pago === "abono" ? abono : pago === "total" ? valorFinal : 0;
  const datosListos = cedula.replace(/\D/g, "").length >= 5 && telOk && (clienteConocido?.id || nombre.trim()) && abonoOk;

  return (
    <div className="pub">
      <header className="pub-top">
        <div className="pub-wrap">
          <div className="pub-marca"><span className="pub-logo" aria-hidden="true">⚽</span>Arena Fútbol Club</div>
          <div className="pub-sub">Reserva tu cancha · Barrio Bellavista, Pasto</div>
        </div>
      </header>

      <main className="pub-wrap pub-main">
        {error && <p className="pub-err">{error}</p>}

        {paso === "elegir" && (
          <>
            <h1>¿Qué día quieres jugar?</h1>
            <div className="pub-dias" role="tablist">
              {dias.map((d, i) => (
                <button key={i} role="tab" aria-selected={ymd(d) === ymd(fecha)} className="pub-dia" onClick={() => setFecha(d)}>
                  <small>{i === 0 ? "Hoy" : i === 1 ? "Mañana" : DIAS[d.getDay()]}</small>
                  <b>{d.getDate()}</b>
                  <small>{d.toLocaleDateString("es-CO", { month: "short" }).replace(".", "")}</small>
                </button>
              ))}
            </div>

            <div className="pub-leyenda">
              <span><i className="lib" /> Libre (toca para reservar)</span>
              <span><i className="ocu" /> Ocupada (con el nombre de quien reservó)</span>
              <span className="muted">{cargando || cargandoDia ? "Cargando…" : `${libres} horas libres el ${f0}`}</span>
            </div>

            <div className="pub-grid" style={{ gridTemplateColumns: `58px repeat(${canchas.length || 5}, minmax(0,1fr))` }}>
              <div />
              {canchas.map((c) => <div key={c.id} className="pub-hd">{c.nombre.replace("Cancha ", "Cancha ")}</div>)}
              {HORAS.map((h) => (
                <React.Fragment key={h}>
                  <div className="pub-hr">{horaBonita(h).replace(":00 ", " ")}</div>
                  {canchas.map((c) => {
                    const p = precio(tarifas, c.formato, h);
                    if (!p) return <div key={c.id} className="pub-cel nada" />;
                    if (yaPaso(h)) return <div key={c.id} className="pub-cel nada">—</div>;
                    if (cargandoDia) return <div key={c.id} className="pub-cel nada">…</div>;
                    if (ocupada(c.id, h)) {
                      const n = nombres[c.id + "|" + hhmm(h)];
                      return <div key={c.id} className={"pub-cel ocu" + (n?.pendiente ? " pend" : "")} title={n ? `${n.quien}${n.pendiente ? " (por confirmar)" : ""}` : "Ocupada"}>
                        {n ? <>{n.pendiente && "⏳ "}{n.quien}</> : "Ocupada"}</div>;
                    }
                    const elegida = sel && sel.cancha.id === c.id && sel.h === h;
                    return (
                      <button key={c.id} className={"pub-cel lib" + (elegida ? " sel" : "")} aria-pressed={elegida}
                        aria-label={`${c.nombre} a las ${horaBonita(h)}, ${fmtMoney(p)}`} onClick={() => setSel({ cancha: c, h })}>
                        {elegida ? "✓" : corto(p)}
                      </button>
                    );
                  })}
                </React.Fragment>
              ))}
            </div>
            <p className="muted" style={{ textAlign: "center", marginTop: 12 }}>Cancha 1 grande · Canchas 2 y 3 medianas · Cancha 4 pequeña</p>

            {sel && (
              <div className="pub-barra">
                <div className="pub-wrap pub-barra-in">
                  <div><b>{sel.cancha.nombre} · {horaBonita(sel.h)}</b><small>{fechaTexto} · {fmtMoney(valor)}</small></div>
                  <button className="pub-btn" onClick={() => { setPaso("datos"); window.scrollTo(0, 0); }}>Reservar</button>
                </div>
              </div>
            )}
          </>
        )}

        {paso === "datos" && sel && (
          <section className="pub-card">
            <button className="pub-volver" onClick={() => setPaso("elegir")}>‹ Cambiar cancha u hora</button>
            <h1>Confirma tu reserva</h1>
            <ul className="pub-resumen">
              <li><span>Día</span><b>{fechaTexto}</b></li>
              <li><span>Cancha</span><b>{sel.cancha.nombre}</b></li>
              <li><span>Hora</span><b>{horaBonita(sel.h)} a {horaBonita(sel.h + 1)}</b></li>
              <li><span>Valor</span><b>{seraGratis ? "GRATIS 🎉" : esCumple ? <><s>{fmtMoney(valor)}</s> {fmtMoney(valorFinal)}</> : fmtMoney(valor)}</b></li>
            </ul>

            <label className="pub-lb" htmlFor="ced">Cédula</label>
            <input id="ced" className="pub-in" inputMode="numeric" value={cedula} onChange={(e) => { setCedula(e.target.value); setClienteConocido(null); }} onBlur={buscarCliente} />
            {clienteConocido?.id && (
              <p className="pub-ok">¡Hola de nuevo! {seraGratis ? `Completaste tus ${clienteConocido.necesarias} fichas: esta hora te sale gratis 🎉`
                : clienteConocido.fichas >= clienteConocido.necesarias ? "Ya completaste tus fichas. Para usar tu hora gratis, ponte al día en la cancha."
                : `Llevas ${clienteConocido.fichas} de ${clienteConocido.necesarias} fichas. La siguiente después de completarlas es gratis.`}</p>
            )}
            {!clienteConocido?.id && (
              <>
                <label className="pub-lb" htmlFor="nom">Nombre</label>
                <input id="nom" className="pub-in" autoComplete="name" value={nombre} onChange={(e) => setNombre(e.target.value)} />
              </>
            )}
            <label className="pub-lb" htmlFor="tel">Celular <span className="muted">(te llamamos para confirmar)</span></label>
            <input id="tel" className="pub-in" inputMode="tel" autoComplete="tel" placeholder="300 123 4567" value={telefono} onChange={(e) => setTelefono(e.target.value)} />
            {telefono && !telOk && <p className="muted" style={{ color: "var(--bad)", marginTop: 6 }}>Escribe un celular de 10 números que empiece por 3.</p>}
            {!clienteConocido?.tieneCumple && (
              <>
                <label className="pub-lb" htmlFor="nac">Fecha de nacimiento <span className="muted">(opcional: 10% de descuento el día de tu cumpleaños)</span></label>
                <input id="nac" className="pub-in" type="date" value={nacimiento} onChange={(e) => setNacimiento(e.target.value)} />
              </>
            )}
            {esCumple && <p className="pub-ok">¡Feliz cumpleaños! Tienes 10% de descuento 🎂</p>}

            {!seraGratis && (
              <>
                <label className="pub-lb">¿Cómo quieres pagar? <span className="muted">(opcional)</span></label>
                <div className="pub-pagos">
                  {[["cancha", "Pago en la cancha", "Pagas el día que juegas"],
                    ["abono", "Abonar una parte", `Tú escoges cuánto (desde ${fmtMoney(ABONO_MINIMO)})`],
                    ["total", `Pagar todo (${fmtMoney(valorFinal)})`, "Llegas y juegas"]].map(([id, t, s]) => (
                    <button key={id} className="pub-pago" aria-pressed={pago === id} onClick={() => setPago(id)}><b>{t}</b><small>{s}</small></button>
                  ))}
                </div>
                {pago === "abono" && (
                  <div className="pub-abono">
                    <label className="pub-lb" htmlFor="abono" style={{ marginTop: 10 }}>¿Cuánto quieres abonar?</label>
                    <div className="pub-montos">
                      {[10000, 20000, 30000, Math.round(valorFinal / 2 / 1000) * 1000].filter((m, i, a) => m >= ABONO_MINIMO && m < valorFinal && a.indexOf(m) === i).map((m) => (
                        <button key={m} type="button" className="pub-monto" aria-pressed={abono === m} onClick={() => setAbono(m)}>{fmtMoney(m)}</button>
                      ))}
                    </div>
                    <input id="abono" className="pub-in" inputMode="numeric" placeholder="Otro valor"
                      value={abono ? fmtMoney(abono) : ""} onChange={(e) => setAbono(parseInt(e.target.value.replace(/\D/g, ""), 10) || 0)} />
                    {!abonoOk && <p className="muted" style={{ color: "var(--bad)", marginTop: 6 }}>
                      {abono < ABONO_MINIMO ? `El abono mínimo es ${fmtMoney(ABONO_MINIMO)}.` : `Eso ya es el valor total: escoge "Pagar todo".`}</p>}
                    {abonoOk && <p className="muted" style={{ marginTop: 6 }}>El día que juegues pagas el resto: {fmtMoney(valorFinal - abono)}.</p>}
                  </div>
                )}
                {pago !== "cancha" && <p className="muted" style={{ marginTop: 8 }}>Al confirmar te mostramos el QR de Bold y la llave para pagar desde cualquier banco, Nequi o Daviplata.</p>}
              </>
            )}
            <button className="pub-btn grande" disabled={!datosListos || guardando} onClick={confirmar}>{guardando ? "Guardando…" : "Confirmar reserva"}</button>
          </section>
        )}

        {paso === "listo" && sel && (
          <section className="pub-card" style={{ textAlign: "center" }}>
            <div className="pub-check">✓</div>
            <h1>¡Reserva recibida!</h1>
            <p><b>{fechaTexto}</b><br />{sel.cancha.nombre} · {horaBonita(sel.h)} a {horaBonita(sel.h + 1)}</p>
            <p className="pub-codigo">{codigo}</p>
            <p className="pub-ok" style={{ textAlign: "left" }}>Te vamos a llamar al {celular(telefono)?.replace(/(\d{3})(\d{3})(\d{4})/, "$1 $2 $3")} para confirmar tu reserva. Mientras tanto, la cancha queda apartada para ti.</p>
            {seraGratis || pago === "cancha"
              ? <p className="muted">Pagas el día que juegas. Si no puedes venir, avísanos para liberarla.</p>
              : <PagoBold monto={montoPagar} />}
            <button className="pub-btn grande" onClick={reiniciar}>Hacer otra reserva</button>
          </section>
        )}
      </main>
    </div>
  );
}
