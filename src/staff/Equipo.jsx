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
  const [destinos, setDestinos] = useState([]);
  const [tgToken, setTgToken] = useState("");
  const [buscando, setBuscando] = useState(false);
  const cargarDestinos = async () => { try { setDestinos(await rest("avisos_destinos?order=creado_en.asc") || []); } catch { /* nada */ } };
  useCada(cargarDestinos, 600000, []);
  const guardarTg = async () => {
    try { await rpc("guardar_token_telegram", { p_token: tgToken }); setTgToken(""); toast("Bot guardado ✓"); verEstado(); }
    catch (e) { toast(e.message, true); }
  };
  const buscarTg = async () => {
    setBuscando(true);
    try {
      await rpc("telegram_buscar", {});
      let r = null;
      for (let i = 0; i < 8 && !r?.listo; i++) { await new Promise((ok) => setTimeout(ok, 1500)); r = await rpc("telegram_guardar_chats", {}); }
      if (!r?.listo) toast("Telegram no respondió. Intente otra vez.", true);
      else if (r.error) toast("Error de Telegram: " + r.error, true);
      else toast(r.nuevos ? `${r.nuevos} persona(s) agregada(s) ✓` : "No hay nadie nuevo. ¿Ya tocó Iniciar y escribió algo al bot?");
      cargarDestinos();
    } catch (e) { toast(e.message, true); }
    finally { setBuscando(false); }
  };
  const cambiarDestino = async (d) => {
    try { await rest(`avisos_destinos?chat_id=eq.${d.chat_id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ activo: !d.activo }) }); cargarDestinos(); }
    catch (e) { toast(e.message, true); }
  };
  const [estado, setEstado] = useState(null);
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
        <h3 style={{ marginTop: 0 }}>📲 Avisos de reservas por Telegram</h3>
        <p className="muted" style={{ marginTop: 0 }}>Cuando un cliente reserva por la página, llega un mensaje de Telegram con sonido aunque el celular esté guardado.</p>
        {!estado?.con_bot ? (
          <>
            <p><b>1.</b> Pegue aquí el token del bot que le dio BotFather:</p>
            <div className="row">
              <input className="in grow" autoCapitalize="none" autoComplete="off" placeholder="123456789:AA…" value={tgToken} onChange={(e) => setTgToken(e.target.value.trim())} />
              <button className="btn pri" disabled={!/^\d{6,12}:[\w-]{30,}$/.test(tgToken)} onClick={guardarTg}>Guardar</button>
            </div>
          </>
        ) : (
          <>
            <p style={{ marginBottom: 6 }}><b>Para agregar a alguien</b> (Sebastián, la tablet…): en su Telegram abre el bot, toca <b>Iniciar</b> y escribe cualquier cosa. Luego toque:</p>
            <button className="btn" onClick={buscarTg} disabled={buscando}>{buscando ? "Buscando…" : "Buscar quién le escribió al bot"}</button>
            <div className="list" style={{ marginTop: 10 }}>
              {destinos.map((d) => (
                <div className="li" key={d.chat_id} style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
                  <span><b>{d.nombre || "Sin nombre"}</b> {d.activo ? <span className="chip fija">Recibe avisos</span> : <span className="chip bad">Pausado</span>}</span>
                  <button className="btn" onClick={() => cambiarDestino(d)}>{d.activo ? "Pausar" : "Activar"}</button>
                </div>
              ))}
              {!destinos.length && <p className="empty">Todavía nadie recibe avisos.</p>}
            </div>
            <button className="btn pri" style={{ marginTop: 10 }} disabled={!destinos.some((d) => d.activo)} onClick={probar}>Enviar aviso de prueba</button>
            {estado?.ultimo && <p className="muted" style={{ marginTop: 10 }}>Último aviso: {estado.ultimo.codigo === 200 ? "salió bien ✓" : `no salió (${estado.ultimo.codigo})`}</p>}
          </>
        )}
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
