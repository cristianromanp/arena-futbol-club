import React, { useState } from "react";
import { rest, rpc, funcion } from "../lib/api.js";
import { Modal, useCada } from "./comun.jsx";

const ROLES = {
  admin: ["Administrador", "Todo: informe, precios, inventario, descuentos especiales, anular ventas y el equipo"],
  caja: ["Cafetería y caja", "Vende en la cafetería, cobra canchas, monta reservas, ve el inventario y carga pedidos. No puede modificar el inventario ni anular ventas."],
  vendedor: ["Vendedor de canchas", "Solo ve las canchas y monta reservas. No cobra ni ve la cafetería."],
};

// Usuarios del equipo: entran con usuario (o cédula) y clave, sin correo.
export function Equipo({ perfil, toast }) {
  const [gente, setGente] = useState([]);
  const [nuevo, setNuevo] = useState(null);
  const [clave, setClave] = useState(null);
  const cargar = async () => { try { setGente(await rest("perfiles?order=nombre.asc") || []); } catch { /* reintenta */ } };
  useCada(cargar, 60000, []);
  const [canal, setCanal] = useState("");
  useCada(async () => { try { const r = await rest("ajustes?clave=eq.ntfy_canal&select=valor"); setCanal(r?.[0]?.valor || ""); } catch { /* nada */ } }, 600000, []);
  const [estado, setEstado] = useState(null);
  const [token, setToken] = useState("");
  const verEstado = async () => { try { setEstado(await rpc("estado_avisos", {})); } catch { /* nada */ } };
  useCada(verEstado, 600000, []);
  const probar = async () => {
    try {
      await rpc("probar_aviso", {}); toast("Enviando aviso…");
      setTimeout(async () => {
        const e = await rpc("estado_avisos", {}).catch(() => null); setEstado(e);
        if (e?.ultimo?.codigo === 200) toast("Aviso enviado ✓ Revisa el celular");
        else toast("El aviso no salió: " + (e?.ultimo?.error || "sin respuesta"), true);
      }, 4000);
    } catch (e) { toast(e.message, true); }
  };
  const guardarToken = async () => {
    try { await rpc("guardar_token_avisos", { p_token: token }); setToken(""); toast("Cuenta de avisos guardada ✓"); verEstado(); }
    catch (e) { toast(e.message, true); }
  };

  const accion = async (body, ok) => {
    try { await funcion("equipo", body); toast(ok); await cargar(); return true; }
    catch (e) { toast(e.message, true); return false; }
  };

  return (
    <section style={{ maxWidth: 820, margin: "0 auto" }}>
      <div className="row" style={{ marginBottom: 12 }}>
        <h2 className="grow" style={{ margin: 0 }}>Equipo</h2>
        <button className="btn pri" onClick={() => setNuevo({ nombre: "", usuario: "", clave: "", rol: "caja" })}>+ Agregar persona</button>
      </div>
      <div className="list">
        {gente.map((g) => (
          <div className="li" key={g.id} style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
            <div>
              <b>{g.nombre}</b> {g.activo === false && <span className="chip bad">Desactivado</span>}<br />
              <span className="muted">Usuario: {g.usuario || "—"} · {ROLES[g.rol]?.[0] || g.rol}</span>
            </div>
            <div className="row">
              <button className="btn" onClick={() => setClave({ id: g.id, nombre: g.nombre, clave: "" })}>Cambiar clave</button>
              {g.id !== perfil.id && (
                <button className="btn" onClick={() => accion({ accion: "editar", id: g.id, activo: g.activo === false }, g.activo === false ? "Activado" : "Desactivado")}>
                  {g.activo === false ? "Activar" : "Desactivar"}
                </button>
              )}
            </div>
          </div>
        ))}
        {!gente.length && <p className="empty">Cargando…</p>}
      </div>
      <p className="muted" style={{ marginTop: 10 }}>Si alguien se va, desactívelo: no podrá volver a entrar, pero sus ventas y reservas quedan guardadas.</p>

      <div className="card" style={{ marginTop: 18, padding: 14 }}>
        <h3 style={{ marginTop: 0 }}>📲 Avisos al celular</h3>
        <p className="muted" style={{ marginTop: 0 }}>Cuando un cliente reserva por la página, suena un aviso en el celular aunque esté guardado.</p>
        <ol style={{ paddingLeft: 20, lineHeight: 1.6 }}>
          <li>Instalar la app <b>ntfy</b> (Play Store o App Store).</li>
          <li>Tocar <b>+</b> (Suscribirse) y escribir este canal: <b style={{ userSelect: "all" }}>{canal || "…"}</b></li>
          <li>Permitir notificaciones.</li>
        </ol>
        <p className="muted">No comparta el nombre del canal: quien lo tenga ve los avisos.</p>
        <button className="btn pri" onClick={probar}>Enviar aviso de prueba</button>
        {estado?.ultimo && (
          <p className="muted" style={{ marginTop: 10 }}>
            Último aviso: {estado.ultimo.codigo === 200 ? "salió bien ✓" : `no salió (${estado.ultimo.codigo})`}
          </p>
        )}
        <details style={{ marginTop: 12 }}>
          <summary className="link">Cuenta de ntfy {estado?.con_cuenta ? "· conectada ✓" : "· sin conectar"}</summary>
          <p className="muted">Pegue aquí el token de la cuenta gratis de ntfy.sh (empieza por tk_). Con la cuenta, los avisos no se bloquean por límite diario. Por seguridad no se vuelve a mostrar.</p>
          <div className="row">
            <input className="in grow" autoCapitalize="none" autoComplete="off" placeholder="tk_…" value={token} onChange={(e) => setToken(e.target.value.trim())} />
            <button className="btn" disabled={!/^tk_[A-Za-z0-9]{10,}$/.test(token)} onClick={guardarToken}>Guardar</button>
          </div>
        </details>
      </div>
      {nuevo && (
        <Modal onClose={() => setNuevo(null)}>
          <h3>Agregar persona</h3>
          <label className="lb">Nombre</label>
          <input className="in" value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} />
          <label className="lb">Usuario o cédula (con esto entra)</label>
          <input className="in" autoCapitalize="none" value={nuevo.usuario} onChange={(e) => setNuevo({ ...nuevo, usuario: e.target.value.replace(/\s/g, "") })} />
          <label className="lb">Clave (mínimo 6)</label>
          <input className="in" value={nuevo.clave} onChange={(e) => setNuevo({ ...nuevo, clave: e.target.value })} />
          <label className="lb">Qué puede hacer</label>
          <div className="pills">
            {Object.entries(ROLES).map(([k, [l]]) => <button key={k} className="pill" aria-pressed={nuevo.rol === k} onClick={() => setNuevo({ ...nuevo, rol: k })}>{l}</button>)}
          </div>
          <p className="muted">{ROLES[nuevo.rol][1]}</p>
          <div className="two" style={{ marginTop: 12 }}>
            <button className="btn" onClick={() => setNuevo(null)}>Volver</button>
            <button className="btn pri big" disabled={!nuevo.nombre.trim() || nuevo.usuario.length < 3 || nuevo.clave.length < 6}
              onClick={async () => (await accion({ accion: "crear", ...nuevo }, `${nuevo.nombre} ya puede entrar ✓`)) && setNuevo(null)}>Crear</button>
          </div>
        </Modal>
      )}
      {clave && (
        <Modal onClose={() => setClave(null)}>
          <h3>Nueva clave para {clave.nombre}</h3>
          <input className="in" value={clave.clave} onChange={(e) => setClave({ ...clave, clave: e.target.value })} placeholder="Mínimo 6 caracteres" />
          <div className="two" style={{ marginTop: 12 }}>
            <button className="btn" onClick={() => setClave(null)}>Volver</button>
            <button className="btn pri big" disabled={clave.clave.length < 6}
              onClick={async () => (await accion({ accion: "clave", id: clave.id, clave: clave.clave }, "Clave cambiada ✓")) && setClave(null)}>Guardar</button>
          </div>
        </Modal>
      )}
    </section>
  );
}
