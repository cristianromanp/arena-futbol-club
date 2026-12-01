// Manejo de usuarios del equipo (solo el administrador): crear, cambiar clave, activar/desactivar.
// Los usuarios entran con un nombre de usuario o cédula; por dentro se guarda como usuario@equipo.arenafc.co.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const DOMINIO = "equipo.arenafc.co";
const limpiarUsuario = (u: string) => String(u || "").trim().toLowerCase().replace(/\s+/g, "");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  // ¿Quien llama es administrador?
  const esAdmin = await fetch(`${url}/rest/v1/rpc/es_admin`, {
    method: "POST",
    headers: { apikey: anon, Authorization: req.headers.get("Authorization") ?? "", "Content-Type": "application/json" },
    body: "{}",
  });
  if (!esAdmin.ok || (await esAdmin.json()) !== true) return json({ error: "Solo el administrador puede manejar usuarios" }, 401);

  const adm = { apikey: service, Authorization: `Bearer ${service}`, "Content-Type": "application/json" };
  let b: { accion?: string; id?: string; nombre?: string; usuario?: string; clave?: string; rol?: string; activo?: boolean };
  try { b = await req.json(); } catch { return json({ error: "Datos inválidos" }, 400); }

  if (b.accion === "crear") {
    const usuario = limpiarUsuario(b.usuario ?? "");
    if (!/^[a-z0-9._-]{3,40}$/.test(usuario)) return json({ error: "El usuario debe tener de 3 a 40 letras o números, sin espacios" }, 400);
    if (!b.nombre?.trim()) return json({ error: "Falta el nombre" }, 400);
    if (!b.clave || b.clave.length < 6) return json({ error: "La clave debe tener al menos 6 caracteres" }, 400);
    if (!["admin", "vendedor", "caja"].includes(b.rol ?? "")) return json({ error: "Rol inválido" }, 400);
    const r = await fetch(`${url}/auth/v1/admin/users`, {
      method: "POST", headers: adm,
      body: JSON.stringify({ email: `${usuario}@${DOMINIO}`, password: b.clave, email_confirm: true, user_metadata: { usuario, nombre: b.nombre.trim() } }),
    });
    const u = await r.json();
    if (!r.ok) return json({ error: /already|registered|exists/i.test(JSON.stringify(u)) ? "Ese usuario ya existe" : "No se pudo crear el usuario" }, 400);
    const p = await fetch(`${url}/rest/v1/perfiles`, {
      method: "POST", headers: { ...adm, Prefer: "return=minimal" },
      body: JSON.stringify({ id: u.id, nombre: b.nombre.trim(), rol: b.rol, usuario }),
    });
    if (!p.ok) {
      await fetch(`${url}/auth/v1/admin/users/${u.id}`, { method: "DELETE", headers: adm });
      return json({ error: "No se pudo guardar el perfil" }, 500);
    }
    return json({ ok: true });
  }

  if (!b.id || !/^[0-9a-f-]{36}$/.test(b.id)) return json({ error: "Usuario inválido" }, 400);

  if (b.accion === "clave") {
    if (!b.clave || b.clave.length < 6) return json({ error: "La clave debe tener al menos 6 caracteres" }, 400);
    const r = await fetch(`${url}/auth/v1/admin/users/${b.id}`, { method: "PUT", headers: adm, body: JSON.stringify({ password: b.clave }) });
    return r.ok ? json({ ok: true }) : json({ error: "No se pudo cambiar la clave" }, 400);
  }

  if (b.accion === "editar") {
    const cambios: Record<string, unknown> = {};
    if (typeof b.activo === "boolean") cambios.activo = b.activo;
    if (b.rol && ["admin", "vendedor", "caja"].includes(b.rol)) cambios.rol = b.rol;
    if (b.nombre?.trim()) cambios.nombre = b.nombre.trim();
    const r = await fetch(`${url}/rest/v1/perfiles?id=eq.${b.id}`, { method: "PATCH", headers: { ...adm, Prefer: "return=minimal" }, body: JSON.stringify(cambios) });
    if (r.ok && b.activo === false) {
      // Cierra sus sesiones abiertas
      await fetch(`${url}/auth/v1/admin/users/${b.id}`, { method: "PUT", headers: adm, body: JSON.stringify({ ban_duration: "876000h" }) });
    } else if (r.ok && b.activo === true) {
      await fetch(`${url}/auth/v1/admin/users/${b.id}`, { method: "PUT", headers: adm, body: JSON.stringify({ ban_duration: "none" }) });
    }
    return r.ok ? json({ ok: true }) : json({ error: "No se pudo actualizar" }, 400);
  }

  return json({ error: "Acción desconocida" }, 400);
});
