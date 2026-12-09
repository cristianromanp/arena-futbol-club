// Registra una cortesía autorizada por un administrador (Cristian o Daniela).
// Si quien está en la caja no es administrador, el administrador escribe su clave en la tablet;
// se valida aquí, en el servidor, y la cortesía queda a su nombre.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const DOMINIO = "equipo.arenafc.co";

Deno.serve(async (req) => {
  try { return await atender(req); }
  catch (e) { console.error("Error inesperado:", e instanceof Error ? e.name : "desconocido"); return json({ error: "No se pudo registrar la cortesía" }, 500); }
});

async function atender(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const auth = req.headers.get("Authorization") ?? "";
  const llamar = (fn: string, token: string, body: unknown = {}) =>
    fetch(`${url}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: anon, Authorization: token, "Content-Type": "application/json" }, body: JSON.stringify(body) });

  // ¿Quién está en la caja?
  const yo = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anon, Authorization: auth } });
  if (!yo.ok) return json({ error: "Sesión vencida" }, 401);
  const cajero = await yo.json();
  const esCaja = await llamar("es_caja", auth);
  if (!esCaja.ok || (await esCaja.json()) !== true) return json({ error: "Solo la caja puede registrar cortesías" }, 401);

  let b: { items?: unknown[]; motivo?: string; autoriza?: string; clave?: string };
  try { b = await req.json(); } catch { return json({ error: "Datos inválidos" }, 400); }
  const motivo = String(b.motivo ?? "").trim().slice(0, 300);
  if (!motivo) return json({ error: "Escriba para quién o por qué es la cortesía" }, 400);
  if (!Array.isArray(b.items) || !b.items.length) return json({ error: "No hay productos" }, 400);
  const usuario = String(b.autoriza ?? "").trim().toLowerCase();

  // Token del administrador que autoriza
  let tokenAdmin = "";
  const miUsuario = String(cajero.email ?? "").split("@")[0];
  if (usuario === miUsuario) {
    tokenAdmin = auth; // el mismo administrador está en la caja
  } else {
    if (!b.clave) return json({ error: "Falta la clave de quien autoriza" }, 400);
    const r = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: "POST", headers: { apikey: anon, "Content-Type": "application/json" },
      body: JSON.stringify({ email: `${usuario}@${DOMINIO}`, password: b.clave }),
    });
    if (!r.ok) return json({ error: "La clave de quien autoriza no es correcta" }, 401);
    tokenAdmin = `Bearer ${(await r.json()).access_token}`;
  }
  const esAdmin = await llamar("es_admin", tokenAdmin);
  if (!esAdmin.ok || (await esAdmin.json()) !== true) return json({ error: "Solo Cristian o Daniela pueden autorizar cortesías" }, 403);

  const r = await llamar("registrar_cortesia", tokenAdmin, { p: { items: b.items, motivo, vendedor: cajero.id } });
  if (!r.ok) return json({ error: "No se pudo registrar la cortesía" }, 400);
  return json({ ok: true, id: await r.json() });
}
