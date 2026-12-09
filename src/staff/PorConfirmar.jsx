import React, { useState } from "react";
import { rest, fmtMoney, horaBonita, fechaLocal } from "../lib/api.js";
import { Confirmar } from "./comun.jsx";
import { Confirmacion, valorReserva } from "./Dia.jsx";

// Reservas hechas por los clientes en la página: quedan pendientes hasta que alguien llame y confirme.
export function PorConfirmar({ pendientes, tarifas, perfil, toast, onCambio, avisos, onActivarAvisos }) {
  const [cancelar, setCancelar] = useState(null);
  const hace = (t) => {
    const m = Math.round((Date.now() - new Date(t).getTime()) / 60000);
    return m < 1 ? "ahora" : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} días`;
  };
  return (
    <section style={{ maxWidth: 760, margin: "0 auto" }}>
      <div className="row" style={{ marginBottom: 10 }}>
        <h2 className="grow" style={{ margin: 0 }}>Reservas por confirmar</h2>
        {avisos !== "granted" && avisos !== "unsupported" && (
          <button className="btn" onClick={onActivarAvisos}>🔔 Activar avisos en este equipo</button>
        )}
      </div>
      <p className="muted">Llegan de la página de reservas. La cancha ya está apartada; llame al cliente y confirme. Mientras el panel esté abierto, suena un aviso cuando llega una nueva.</p>
      {pendientes.length === 0 && <p className="empty">No hay reservas por confirmar. 👍</p>}
      {pendientes.map((r) => {
        const v = valorReserva(r, tarifas);
        const f = fechaLocal(r.fecha).toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long" });
        return (
          <div key={r.id} className="pend">
            <h3>{r.clientes?.nombre || "Cliente"}</h3>
            <p style={{ margin: "0 0 6px" }}>
              <b>{f.charAt(0).toUpperCase() + f.slice(1)}</b> · {r.canchas?.nombre} · {horaBonita(r.hora)} · {fmtMoney(v.cobrar)}
            </p>
            <p className="muted" style={{ margin: "0 0 4px" }}>
              Reservó {hace(r.creado_en)}
              {r.monto_deposito > 0 ? ` · Dijo que va a pagar ${fmtMoney(r.monto_deposito)} por Bold` : " · Paga en la cancha"}
              {r.es_gratis ? " · Hora gratis por fidelidad" : ""}{r.descuento_porcentaje ? " · Cumpleaños −10%" : ""}
            </p>
            <Confirmacion r={r} perfil={perfil} toast={toast} onListo={onCambio} compacto />
            <button className="link" onClick={() => setCancelar(r)}>No se pudo confirmar: cancelar y liberar la cancha</button>
          </div>
        );
      })}
      {cancelar && (
        <Confirmar titulo="¿Cancelar esta reserva?" texto={`${cancelar.clientes?.nombre || "Cliente"} · ${cancelar.canchas?.nombre} · ${horaBonita(cancelar.hora)}. La cancha queda libre otra vez.`} si="Sí, cancelar"
          onNo={() => setCancelar(null)}
          onSi={async () => {
            try {
              await rest(`reservas?id=eq.${cancelar.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ estado: "cancelada", notas: `No se pudo confirmar (${perfil.nombre})` }) });
              toast("Reserva cancelada"); setCancelar(null); onCambio();
            } catch (e) { toast("No se pudo cancelar: " + e.message, true); }
          }} />
      )}
    </section>
  );
}
