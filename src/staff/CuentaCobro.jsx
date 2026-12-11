import React, { useState, useEffect } from "react";
import { rest, fmtMoney, horaBonita, hoyYMD, ymd, fechaLocal } from "../lib/api.js";

// Cuentas de cobro: horas jugadas por clientes que pagan después (ej. Deportivo Pasto)
export function CuentaCobro({ toast }) {
  const hoy = hoyYMD();
  const [clientes, setClientes] = useState([]);
  const [cli, setCli] = useState(null);
  const [desde, setDesde] = useState(hoy.slice(0, 8) + "01");
  const [hasta, setHasta] = useState(hoy);
  const [filas, setFilas] = useState(null);

  useEffect(() => {
    rest("clientes?cobro_mensual=eq.true&select=id,nombre,precio_hora&order=nombre").then((c) => { setClientes(c || []); if (c?.length) setCli(c[0]); }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!cli) return;
    (async () => {
      try {
        setFilas(null);
        const [rs, firmas] = await Promise.all([
          rest(`reservas?cliente_id=eq.${cli.id}&estado=eq.confirmada&select=id,fecha,hora,es_fija,canchas(nombre)`),
          rest(`horas_firmadas?cliente_id=eq.${cli.id}&fecha=gte.${desde}&fecha=lte.${hasta}&select=reserva_id,fecha,firmado_por,valor`),
        ]);
        const ids = (rs || []).map((r) => r.id);
        const ex = ids.length ? await rest(`reserva_excepciones?reserva_id=in.(${ids.join(",")})&fecha=gte.${desde}&fecha=lte.${hasta}&select=reserva_id,fecha`) : [];
        const saltada = new Set((ex || []).map((e) => e.reserva_id + "|" + e.fecha));
        const firmada = Object.fromEntries((firmas || []).map((f) => [f.reserva_id + "|" + f.fecha, f]));
        const out = [];
        for (let d = fechaLocal(desde); ymd(d) <= hasta; d.setDate(d.getDate() + 1)) {
          const f = ymd(d);
          for (const r of rs || []) {
            const toca = r.es_fija ? r.fecha <= f && fechaLocal(r.fecha).getDay() === d.getDay() : r.fecha === f;
            if (!toca || saltada.has(r.id + "|" + f)) continue;
            const fi = firmada[r.id + "|" + f];
            out.push({ fecha: f, hora: r.hora, cancha: r.canchas?.nombre, valor: fi?.valor ?? cli.precio_hora ?? 0, firmado: fi?.firmado_por || null, futura: f > hoy });
          }
        }
        out.sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora));
        setFilas(out);
      } catch (e) { toast("No se pudo armar la cuenta: " + e.message, true); setFilas([]); }
    })();
  }, [cli?.id, desde, hasta]);

  if (!clientes.length) return null;
  const jugadas = (filas || []).filter((f) => !f.futura);
  const total = jugadas.reduce((a, f) => a + f.valor, 0);
  const firmadas = jugadas.filter((f) => f.firmado);
  const fechaBonita = (f) => { const t = fechaLocal(f).toLocaleDateString("es-CO", { weekday: "short", day: "numeric", month: "short" }); return t.charAt(0).toUpperCase() + t.slice(1); };

  const descargar = () => {
    const filasCsv = [["Cuenta de cobro", cli.nombre], ["Periodo", `${desde} a ${hasta}`], [],
      ["Fecha", "Hora", "Cancha", "Valor", "Firmó"], ...jugadas.map((f) => [f.fecha, horaBonita(f.hora), f.cancha, f.valor, f.firmado || "Sin firma"]), [],
      ["Horas jugadas", jugadas.length], ["Horas firmadas", firmadas.length], ["Total", total]];
    const csv = "﻿" + filasCsv.map((r) => r.map((x) => `"${String(x ?? "").replace(/"/g, '""')}"`).join(";")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `Cuenta de cobro ${cli.nombre} ${desde} a ${hasta}.csv`; a.click();
  };

  return (
    <section className="card" style={{ marginTop: 24, padding: 16 }}>
      <h2 style={{ marginTop: 0 }}>Cuentas de cobro</h2>
      <div className="row" style={{ flexWrap: "wrap", gap: 10 }}>
        <div className="pills">{clientes.map((c) => <button key={c.id} className="pill" aria-pressed={cli?.id === c.id} onClick={() => setCli(c)}>{c.nombre}</button>)}</div>
        <label>Desde <input className="in" type="date" value={desde} onChange={(e) => setDesde(e.target.value)} style={{ width: "auto" }} /></label>
        <label>Hasta <input className="in" type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} style={{ width: "auto" }} /></label>
      </div>
      <div className="kpis" style={{ marginTop: 12 }}>
        <div className="kpi main"><small>Total a cobrar</small><b>{fmtMoney(total)}</b></div>
        <div className="kpi"><small>Horas jugadas</small><b>{jugadas.length}</b></div>
        <div className="kpi"><small>Firmadas</small><b style={{ color: firmadas.length < jugadas.length ? "var(--bad)" : undefined }}>{firmadas.length} de {jugadas.length}</b></div>
        <div className="kpi"><small>Valor por hora</small><b>{fmtMoney(cli?.precio_hora || 0)}</b></div>
      </div>
      {filas === null ? <p className="empty">Calculando…</p> : (
        <table className="tabla" style={{ marginTop: 10 }}>
          <thead><tr><th>Fecha</th><th>Hora</th><th>Cancha</th><th>Valor</th><th>Firma</th></tr></thead>
          <tbody>{filas.map((f, i) => (
            <tr key={i} style={f.futura ? { opacity: 0.45 } : undefined}>
              <td>{fechaBonita(f.fecha)}</td><td>{horaBonita(f.hora)}</td><td>{f.cancha}</td><td>{fmtMoney(f.valor)}</td>
              <td>{f.futura ? "Por jugar" : f.firmado ? `✍️ ${f.firmado}` : <span style={{ color: "var(--bad)" }}>Sin firma</span>}</td>
            </tr>))}</tbody>
        </table>
      )}
      <button className="btn" style={{ marginTop: 12 }} disabled={!jugadas.length} onClick={descargar}>Descargar en Excel</button>
    </section>
  );
}
