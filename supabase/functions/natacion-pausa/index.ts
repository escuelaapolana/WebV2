// ============================================================
// natacion-pausa · PAUSAR la cuota de natación (no cobrar uno o más meses)
//                  y apuntar el motivo (mig 543)
// ------------------------------------------------------------
// Criterio de Mario aprobado por Andrés (26-nov-2026): una baja médica, una
// exención o una ausencia NO se resuelve anulando la cuota, sino pausándola
// con su motivo (y una fecha para revisarla).
//
//   { accion: "pausar", atleta_id, tipo, motivo, desde_mes: "AAAA-MM",
//     hasta_mes: "AAAA-MM" | null (= hasta nuevo aviso), revisar_el?, guarda_plaza? }
//     · Cuota domiciliada (Stripe): pause_collection behavior=void → Stripe
//       genera los recibos de esos meses y los ANULA solo; con hasta_mes,
//       resumes_at = día 1 del mes siguiente y vuelve a cobrar el día 5.
//       Pausar ya anula todos los recibos hasta reanudar, así que la pausa
//       empieza en el PRÓXIMO cobro (desde_mes no puede ser posterior).
//     · «Mes a mes» / transferencia: anula los recibos sin pagar de esos meses
//       y natacion_recibos_generar ya no los crea.
//     · Enlace sin activar: solo se apunta (y no recibe «actívala»).
//   { accion: "reanudar", situacion_id } → quita la pausa de Stripe (si la hay)
//     y cierra la situación.
//
// MIG 554 · PAUSAS CON SEGUIMIENTO (Mario, 2-dic-2026):
//   · Baja médica y ausencia van SIEMPRE «hasta nuevo aviso» (se ignora
//     hasta_mes): el cobro nunca se reanuda solo. revisar_el = vuelta prevista;
//     una semana antes y ese día le llega un aviso a Adriana (natacion-cobro-aviso).
//   · { accion: "pausar", situacion_id } → en vez de crear otra situación,
//     pone la pausa en la que ya existe (p. ej. una ausencia apuntada a mano).
//   · { accion: "baja", situacion_id, nota? } → «No vuelve»: para el cobro
//     (cancela la suscripción de Stripe y anula los recibos sin pagar), quita sus
//     franjas y libera la plaza (natacion_dar_baja) y cierra la situación.
//   · { accion: "baja", atleta_id, nota? } (16-dic-2026) → lo mismo SIN pausa
//     previa (botón «Dar de baja» de la ficha); cierra sus situaciones abiertas.
//   · También acepta la cabecera x-cron-secret (tareas del sistema, con
//     b.quien); por esa vía no hay baja: la da siempre una persona con sesión.
//
// Quién: natacion_cuotas_puede() (Mario, responsables de natación, admin),
// comprobado con el JWT de quien llama.
//
//   supabase functions deploy natacion-pausa --no-verify-jwt --project-ref icaxokjsvhlreuwpyxeb
// ============================================================

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";
const STRIPE_KEY = Deno.env.get("STRIPE_SECRET_KEY_APOLANA") ?? "";
const CRON_SECRET = (Deno.env.get("CRON_SECRET") ?? "").trim();
function iguales(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a), eb = new TextEncoder().encode(b);
  let dif = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) dif |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return dif === 0;
}

const ORIGENES_OK = [
  "https://atletismoapolana.com", "https://www.atletismoapolana.com", "https://escuelaapolana.github.io",
  "http://localhost:8000", "http://127.0.0.1:8000", "http://localhost:8151",
];
const cors = (o: string | null) => ({
  "Access-Control-Allow-Origin": o && ORIGENES_OK.includes(o) ? o : ORIGENES_OK[0],
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin",
});
const responder = (d: unknown, s: number, o: string | null) =>
  new Response(JSON.stringify(d), { status: s, headers: { ...cors(o), "Content-Type": "application/json; charset=utf-8" } });

async function rest(ruta: string, init: RequestInit = {}, jwt?: string) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${ruta}`, {
    ...init,
    headers: { apikey: jwt ? (ANON_KEY || SERVICE_KEY) : SERVICE_KEY, Authorization: `Bearer ${jwt ?? SERVICE_KEY}`,
      "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  const t = await r.text();
  let d: any = null; try { d = t ? JSON.parse(t) : null; } catch { d = t; }
  return { ok: r.ok, estado: r.status, datos: d };
}
async function stripe(metodo: "GET" | "POST" | "DELETE", ruta: string, campos?: Record<string, string>) {
  const r = await fetch(`https://api.stripe.com/v1/${ruta}`, {
    method: metodo,
    headers: { Authorization: `Bearer ${STRIPE_KEY}`, ...(campos ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
    body: campos ? new URLSearchParams(campos).toString() : undefined,
  });
  return { ok: r.ok, estado: r.status, datos: await r.json().catch(() => null) as any };
}
const ymdMadrid = (u: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(u * 1000));
const proximoDe = (s: any): number =>
  s?.status === "trialing" && Number(s.trial_end) > 0 ? Number(s.trial_end) : Number(s?.current_period_end ?? s?.items?.data?.[0]?.current_period_end ?? 0);
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const mesTxt = (m: string) => { const [y, mm] = m.split("-").map(Number); return `${MESES[mm - 1]} de ${y}`; };
const TIPOS = ["baja_medica", "ausencia", "exencion", "rebaja", "transferencia", "otra"];

Deno.serve(async (req: Request) => {
  const o = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(o) });
  if (req.method !== "POST") return responder({ error: "metodo" }, 405, o);
  if (o && !ORIGENES_OK.includes(o)) return responder({ error: "origen" }, 403, o);
  if (!SUPABASE_URL || !SERVICE_KEY || !STRIPE_KEY) return responder({ error: "config", mensaje: "No está configurado." }, 503, o);

  let b: Record<string, any> = {};
  try { b = await req.json(); } catch { /* vacío */ }

  // 1 · Sesión y permiso (lo decide la base con el JWT de quien llama).
  //     554 · O tarea del sistema con x-cron-secret (sin baja).
  const sec = (req.headers.get("x-cron-secret") ?? "").trim();
  const sistema = !!sec && !!CRON_SECRET && iguales(sec, CRON_SECRET);
  let jwt = "", quien = "";
  if (sistema) {
    quien = String(b.quien ?? "").trim() || "Sistema";
  } else {
    const cab = req.headers.get("Authorization") ?? "";
    jwt = cab.toLowerCase().startsWith("bearer ") ? cab.slice(7).trim() : "";
    if (!jwt) return responder({ error: "sesion", mensaje: "Vuelve a entrar en la app." }, 401, o);
    const rU = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: ANON_KEY || SERVICE_KEY, Authorization: `Bearer ${jwt}` } });
    if (!rU.ok) return responder({ error: "sesion", mensaje: "Vuelve a entrar en la app." }, 401, o);
    const correo = String((await rU.json().catch(() => null))?.email ?? "").toLowerCase();
    const rP = await rest("rpc/natacion_cuotas_puede", { method: "POST", body: "{}" }, jwt);
    if (!rP.ok || rP.datos !== true) return responder({ error: "permiso", mensaje: "Solo quien lleva la natación puede pausar cuotas." }, 403, o);
    const rN = await rest(`perfiles?select=nombre&email=eq.${encodeURIComponent(correo)}&limit=1`);
    quien = String(rN.datos?.[0]?.nombre ?? "").trim() || correo;
  }
  const accion = String(b.accion ?? "");
  const hoy = ymdMadrid(Math.floor(Date.now() / 1000));
  const sello = `${hoy.slice(8, 10)}/${hoy.slice(5, 7)}/${hoy.slice(0, 4)}`;

  // ---------------- CAMBIAR IMPORTE (2-dic-2026) ----------------
  // { accion: "importe", cuota_id, importe_cent, motivo? }
  // Cambia lo que se cobra a partir del PRÓXIMO recibo, sin que la persona
  // vuelva a meter la tarjeta: en Stripe se sustituye el precio de la
  // suscripción (sin prorrateo); en «mes a mes» / transferencia basta con la
  // base. Caso: Elvira Gómez, socia, a la que se cobraba la tarifa de no socio.
  if (accion === "importe") {
    const cuotaId = String(b.cuota_id ?? "").trim();
    const cent = Math.round(Number(b.importe_cent));
    if (!cuotaId || !(cent >= 100 && cent <= 100000)) return responder({ error: "datos", mensaje: "Importe no válido." }, 400, o);
    const rQ = await rest(`cuotas_entreno?select=id,importe_cent,stripe_subscription_id,suscripcion_estado,nota,origen,concepto&id=eq.${encodeURIComponent(cuotaId)}&limit=1`);
    const q = rQ.datos?.[0];
    if (!q) return responder({ error: "datos", mensaje: "No encuentro esa cuota." }, 404, o);
    if (q.origen !== "natacion") return responder({ error: "datos", mensaje: "Solo cuotas de natación." }, 400, o);
    const antes = Number(q.importe_cent) || 0;
    if (antes === cent) return responder({ ok: true, detalle: "Ya tenía ese importe." }, 200, o);
    let detalle = "Cambiado en la app.";
    if (q.stripe_subscription_id && q.suscripcion_estado !== "cancelada") {
      const rS = await stripe("GET", `subscriptions/${q.stripe_subscription_id}`);
      const it = rS.datos?.items?.data?.[0];
      if (!rS.ok || !it) return responder({ error: "stripe", mensaje: "No he podido leer su domiciliación en Stripe." }, 502, o);
      const rec = it.price?.recurring ?? {};
      // El producto que creó el pago de entonces queda inactivo y Stripe no
      // deja colgarle precios: se crea un precio nuevo (con su producto) y se
      // pone en la suscripción.
      const rP = await stripe("POST", "prices", {
        currency: String(it.price?.currency ?? "eur"),
        unit_amount: String(cent),
        "recurring[interval]": String(rec.interval ?? "month"),
        "recurring[interval_count]": String(rec.interval_count ?? 1),
        "product_data[name]": String(q.concepto || it.price?.nickname || "Cuota de natación").slice(0, 200),
      });
      if (!rP.ok || !rP.datos?.id) return responder({ error: "stripe", mensaje: "Stripe no ha creado el precio nuevo: " + String(rP.datos?.error?.message ?? rP.estado) }, 502, o);
      const campos: Record<string, string> = {
        "items[0][id]": it.id,
        "items[0][price]": rP.datos.id,
        "proration_behavior": "none",
      };
      const rU = await stripe("POST", `subscriptions/${q.stripe_subscription_id}`, campos);
      if (!rU.ok) return responder({ error: "stripe", mensaje: "Stripe no ha aceptado el cambio: " + String(rU.datos?.error?.message ?? rU.estado) }, 502, o);
      detalle = "Cambiado también en Stripe: el próximo cobro ya sale con el importe nuevo.";
    }
    const motivo = String(b.motivo ?? "").trim().slice(0, 300);
    const nota = `${q.nota ? q.nota + " · " : ""}${sello}: importe ${(antes / 100).toFixed(2).replace(".", ",")} € → ${(cent / 100).toFixed(2).replace(".", ",")} € (${quien}${motivo ? ": " + motivo : ""}).`;
    await rest(`cuotas_entreno?id=eq.${encodeURIComponent(cuotaId)}`, { method: "PATCH", body: JSON.stringify({ importe_cent: cent, nota }) });
    console.log("[natacion-pausa] importe", quien, cuotaId, antes, cent);
    return responder({ ok: true, detalle }, 200, o);
  }

  // ---------------- REBAJA DE UN SOLO MES (4-dic-2026) ----------------
  // { accion: "rebaja_mes", cuota_id, importe_cent, motivo }
  // El PRÓXIMO cobro sale por importe_cent (p. ej. festivos: Bárbara 45 → 18 €
  // en diciembre) y los siguientes vuelven solos a su importe: en Stripe se
  // añade a la suscripción un apunte negativo (invoice item) que entra solo en
  // la próxima factura. La cuota no cambia.
  if (accion === "rebaja_mes") {
    const cuotaId = String(b.cuota_id ?? "").trim();
    const cent = Math.round(Number(b.importe_cent));
    const motivo = String(b.motivo ?? "").trim().slice(0, 200);
    if (!cuotaId || !(cent >= 0) || !motivo) return responder({ error: "datos", mensaje: "Falta la cuota, el importe del mes o el motivo." }, 400, o);
    const rQ = await rest(`cuotas_entreno?select=id,importe_cent,stripe_subscription_id,suscripcion_estado,nota,origen,proximo_cobro&id=eq.${encodeURIComponent(cuotaId)}&limit=1`);
    const q = rQ.datos?.[0];
    if (!q || q.origen !== "natacion") return responder({ error: "datos", mensaje: "No encuentro esa cuota de natación." }, 404, o);
    if (!q.stripe_subscription_id || q.suscripcion_estado === "cancelada") return responder({ error: "datos", mensaje: "Esta cuota no se cobra sola por Stripe: no hay próximo cobro que rebajar." }, 409, o);
    const g = await stripe("GET", `subscriptions/${encodeURIComponent(q.stripe_subscription_id)}`);
    const s = g.datos, it = s?.items?.data?.[0];
    if (!g.ok || !s || !it) return responder({ error: "stripe", mensaje: "No he podido leer su domiciliación en Stripe." }, 502, o);
    if (["canceled", "incomplete_expired"].includes(String(s.status))) return responder({ error: "stripe", mensaje: "Su suscripción de Stripe no está viva." }, 409, o);
    const precio = Number(it.price?.unit_amount ?? 0) * Number(it.quantity ?? 1);
    if (!(cent < precio)) return responder({ error: "datos", mensaje: `El cobro normal es de ${(precio / 100).toFixed(2).replace(".", ",")} €: la rebaja tiene que dejarlo por debajo.` }, 400, o);
    const prox = proximoDe(s), fProx = prox ? ymdMadrid(prox) : "";
    const rI = await stripe("POST", "invoiceitems", {
      customer: String(s.customer),
      subscription: String(s.id),
      currency: String(it.price?.currency ?? "eur"),
      amount: String(cent - precio),
      description: `Rebaja de este mes: ${motivo}`.slice(0, 250),
      "metadata[cuota_id]": String(q.id),
    });
    if (!rI.ok) return responder({ error: "stripe", mensaje: "Stripe no ha aceptado la rebaja: " + String(rI.datos?.error?.message ?? rI.estado) }, 502, o);
    const eur = (c: number) => (c / 100).toFixed(2).replace(".", ",") + " €";
    const nota = `${q.nota ? q.nota + " · " : ""}${sello}: el cobro del ${fProx.split("-").reverse().join("/")} sale por ${eur(cent)} en vez de ${eur(precio)} (${quien}: ${motivo}); los siguientes, normales.`;
    await rest(`cuotas_entreno?id=eq.${encodeURIComponent(cuotaId)}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ nota: nota.slice(0, 1000) }) });
    // Comprobación: lo que Stripe cobrará en la próxima factura de esa suscripción.
    const pv = await stripe("POST", "invoices/create_preview", { subscription: String(s.id) });
    const previsto = pv.ok ? Number(pv.datos?.total ?? pv.datos?.amount_due) : null;
    console.log("[natacion-pausa] rebaja_mes", quien, cuotaId, precio, cent, rI.datos?.id, "previsto", previsto);
    return responder({ ok: true, invoiceitem: rI.datos?.id, proximo_cobro: fProx, cobro_normal_cent: precio, este_mes_cent: cent, stripe_previsto_cent: previsto,
      detalle: `El cobro del ${fProx.split("-").reverse().join("/")} saldrá por ${eur(cent)} (en vez de ${eur(precio)}); después, ${eur(precio)} como siempre.` }, 200, o);
  }

  // ---------------- REANUDAR ----------------
  if (accion === "reanudar") {
    const rS = await rest(`natacion_situaciones?select=*&id=eq.${encodeURIComponent(String(b.situacion_id ?? ""))}&limit=1`);
    const sit = rS.datos?.[0];
    if (!sit || sit.estado !== "abierta") return responder({ error: "no_existe", mensaje: "Esa situación ya está cerrada." }, 404, o);
    if (sit.stripe_pausa && sit.cuota_id) {
      const rQ = await rest(`cuotas_entreno?select=stripe_subscription_id&id=eq.${sit.cuota_id}&limit=1`);
      const subId = rQ.datos?.[0]?.stripe_subscription_id;
      if (subId) {
        const u = await stripe("POST", `subscriptions/${encodeURIComponent(subId)}`, { pause_collection: "" });
        if (!u.ok) return responder({ error: "stripe", mensaje: u.datos?.error?.message ?? "Stripe no ha respondido." }, 502, o);
      }
    }
    const nota = String(b.nota ?? "").trim();
    await rest(`natacion_situaciones?id=eq.${sit.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ estado: "cerrada", cerrada_en: new Date().toISOString(), cierre_nota: `Reanudado el ${sello} por ${quien}${nota ? `: ${nota}` : ""}` }) });
    return responder({ ok: true, reanudada: true }, 200, o);
  }

  // ---------------- 554 · BAJA («No vuelve») ----------------
  if (accion === "baja") {
    if (sistema) return responder({ error: "permiso", mensaje: "La baja la tiene que dar una persona desde la app." }, 403, o);
    // 16-dic-2026 · Baja DIRECTA (sin pausa previa): { accion: "baja", atleta_id, nota? }.
    //   Mismo efecto; cierra además las situaciones abiertas que tuviera.
    let sit: any = null, atletaBaja = "";
    if (b.situacion_id) {
      const rS = await rest(`natacion_situaciones?select=*&id=eq.${encodeURIComponent(String(b.situacion_id))}&limit=1`);
      sit = rS.datos?.[0];
      if (!sit || sit.estado !== "abierta") return responder({ error: "no_existe", mensaje: "Esa situación ya está cerrada." }, 404, o);
      atletaBaja = String(sit.atleta_id);
    } else {
      atletaBaja = String(b.atleta_id ?? "").trim();
      if (!/^[0-9a-f-]{36}$/i.test(atletaBaja)) return responder({ error: "datos", mensaje: "Falta saber a quién dar de baja." }, 400, o);
    }
    const motivoBaja = sit ? "no vuelve tras la pausa" : "no vuelve";
    const hechos: string[] = [];
    const rQ = await rest(`cuotas_entreno?select=id,nota,stripe_subscription_id&origen=eq.natacion` +
      `&atleta_id=eq.${encodeURIComponent(atletaBaja)}&suscripcion_estado=neq.cancelada`);
    for (const q of (Array.isArray(rQ.datos) ? rQ.datos : [])) {
      if (q.stripe_subscription_id) {
        const g = await stripe("GET", `subscriptions/${encodeURIComponent(q.stripe_subscription_id)}`);
        if (g.ok && g.datos && !["canceled", "incomplete_expired"].includes(String(g.datos.status))) {
          const d = await stripe("DELETE", `subscriptions/${encodeURIComponent(q.stripe_subscription_id)}`);
          if (!d.ok) return responder({ error: "stripe", mensaje: d.datos?.error?.message ?? "Stripe no ha respondido: no se ha dado de baja." }, 502, o);
          hechos.push("suscripción de Stripe cancelada");
        }
      }
      const rR = await rest(`pagos?select=id&cuota_entreno_id=eq.${q.id}&anulado=is.false&estado=neq.pagado`);
      let an = 0;
      for (const p of (Array.isArray(rR.datos) ? rR.datos : [])) {
        const a = await rest(`pagos?id=eq.${p.id}&estado=neq.pagado`, { method: "PATCH", headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ anulado: true, anulado_en: new Date().toISOString(), anulado_motivo: `Baja de natación (${motivoBaja})` }) });
        if (a.ok) an++;
      }
      if (an) hechos.push(`${an} recibo${an > 1 ? "s" : ""} sin pagar anulado${an > 1 ? "s" : ""}`);
      const notaQ = [String(q.nota ?? "").trim(), `Baja el ${sello} por ${quien} (${motivoBaja})`].filter(Boolean).join(" · ").slice(0, 1000);
      await rest(`cuotas_entreno?id=eq.${q.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ suscripcion_estado: "cancelada", cobro_abierto: false, nota: notaQ }) });
    }
    const rB = await rest("rpc/natacion_dar_baja", { method: "POST", body: JSON.stringify({ p_atleta: atletaBaja }) }, jwt);
    if (!rB.ok) {
      console.error("[natacion-pausa] baja sin franjas:", JSON.stringify(rB.datos));
      return responder({ error: "base", mensaje: `El cobro está parado${hechos.length ? ` (${hechos.join(", ")})` : ""}, pero no se han podido quitar sus franjas. Avisa a Andrés.` }, 500, o);
    }
    const fr = Number(rB.datos?.franjas ?? 0);
    if (fr) hechos.push(`${fr} franja${fr > 1 ? "s" : ""} liberada${fr > 1 ? "s" : ""}`);
    const nota = String(b.nota ?? "").trim();
    const filtroSit = sit ? `id=eq.${sit.id}` : `atleta_id=eq.${encodeURIComponent(atletaBaja)}&estado=eq.abierta`;
    await rest(`natacion_situaciones?${filtroSit}`, { method: "PATCH", headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ estado: "cerrada", cerrada_en: new Date().toISOString(), seguimiento: null,
        cierre_nota: `No vuelve: baja el ${sello} por ${quien}${nota ? `: ${nota}` : ""}` }) });
    console.log("[natacion-pausa] baja", quien, atletaBaja, hechos.join(" · "));
    return responder({ ok: true, baja: true, detalle: hechos.length ? `Hecho: ${hechos.join(", ")}.` : "Hecho." }, 200, o);
  }

  if (accion !== "pausar") return responder({ error: "accion", mensaje: "Acción no reconocida." }, 400, o);

  // ---------------- PAUSAR ----------------
  const atletaId = String(b.atleta_id ?? "");
  const tipo = String(b.tipo ?? "");
  const motivo = String(b.motivo ?? "").trim();
  const desde = String(b.desde_mes ?? "");
  // 554 · baja médica y ausencia: siempre hasta nuevo aviso (el cobro no se reanuda solo).
  const hasta = b.hasta_mes && !["baja_medica", "ausencia"].includes(tipo) ? String(b.hasta_mes) : null;
  const sitPrevia = b.situacion_id ? String(b.situacion_id) : "";
  if (!atletaId || !TIPOS.includes(tipo) || !motivo) return responder({ error: "datos", mensaje: "Falta el tipo o el motivo." }, 400, o);
  if (!/^\d{4}-\d{2}$/.test(desde) || (hasta && !/^\d{4}-\d{2}$/.test(hasta))) return responder({ error: "datos", mensaje: "Los meses van como AAAA-MM." }, 400, o);
  if (hasta && hasta < desde) return responder({ error: "datos", mensaje: "El último mes sin cobrar no puede ser anterior al primero." }, 400, o);
  let revisar = b.revisar_el && /^\d{4}-\d{2}-\d{2}$/.test(String(b.revisar_el)) ? String(b.revisar_el) : null;
  if (!revisar && tipo === "baja_medica") { const d = new Date(`${hoy}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 28); revisar = d.toISOString().slice(0, 10); }

  const rQ = await rest(`cuotas_entreno?select=id,metodo,suscripcion_estado,stripe_subscription_id,transferencia&origen=eq.natacion` +
    `&atleta_id=eq.${encodeURIComponent(atletaId)}&suscripcion_estado=neq.cancelada&order=created_at.desc&limit=1`);
  const q = rQ.datos?.[0];
  if (!q) return responder({ error: "sin_cuota", mensaje: "No tiene ninguna cuota viva que pausar. Si solo quieres apuntar la situación, usa «Apuntar sin pausar»." }, 409, o);

  let stripePausa = false, resumes: number | null = null, anulados = 0, detalle = "";
  if (q.stripe_subscription_id) {
    const g = await stripe("GET", `subscriptions/${encodeURIComponent(q.stripe_subscription_id)}`);
    const s = g.datos;
    if (!g.ok || !s || ["canceled", "incomplete_expired"].includes(String(s.status))) return responder({ error: "stripe", mensaje: "Su suscripción de Stripe no está viva." }, 409, o);
    if (s.pause_collection) return responder({ error: "ya", mensaje: "Esta cuota ya está en pausa en Stripe." }, 409, o);
    const prox = proximoDe(s);
    const mesProx = prox > 0 ? ymdMadrid(prox).slice(0, 7) : "";
    if (mesProx && desde > mesProx) {
      return responder({ error: "desde", mensaje: `Su próximo cobro es en ${mesTxt(mesProx)}: la pausa tiene que empezar ahí (pausar ya anula todos los cobros hasta reanudar).` }, 409, o);
    }
    const campos: Record<string, string> = { "pause_collection[behavior]": "void" };
    if (hasta) {
      const [hy, hm] = hasta.split("-").map(Number);
      resumes = Math.floor(Date.UTC(hm === 12 ? hy + 1 : hy, hm === 12 ? 0 : hm, 1, 0, 0, 0) / 1000);   // día 1 del mes siguiente
      campos["pause_collection[resumes_at]"] = String(resumes);
    }
    const u = await stripe("POST", `subscriptions/${encodeURIComponent(s.id)}`, campos);
    if (!u.ok) return responder({ error: "stripe", mensaje: u.datos?.error?.message ?? "Stripe no ha respondido." }, 502, o);
    stripePausa = true;
    detalle = hasta ? `Stripe no cobra hasta ${mesTxt(hasta)} incluido; vuelve a cobrar el día 5 del mes siguiente.` : "Stripe no cobra nada hasta que se reanude.";
  } else if (q.metodo === "mes_a_mes") {
    const rR = await rest(`pagos?select=id,periodo&cuota_entreno_id=eq.${q.id}&anulado=is.false&estado=neq.pagado`);
    for (const p of (Array.isArray(rR.datos) ? rR.datos : [])) {
      if (!p.periodo || p.periodo < desde || (hasta && p.periodo > hasta)) continue;
      const a = await rest(`pagos?id=eq.${p.id}&estado=neq.pagado`, { method: "PATCH", headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ anulado: true, anulado_en: new Date().toISOString(), anulado_motivo: `Cuota en pausa (${tipo.replace("_", " ")}): ${motivo}` }) });
      if (a.ok) anulados++;
    }
    detalle = `No se crean los recibos de esos meses${anulados ? ` (anulados ${anulados} sin pagar)` : ""}.`;
  } else {
    detalle = "El enlace no estaba activado: solo queda apuntado (no le llegará «actívala»).";
  }

  const fila = {
    atleta_id: atletaId, cuota_id: q.id, tipo, motivo, revisar_el: revisar, guarda_plaza: b.guarda_plaza !== false,
    sin_cobro: true, cobro_desde: `${desde}-01`, cobro_hasta: hasta ? `${hasta}-01` : null,
    stripe_pausa: stripePausa, stripe_resumes_at: resumes ? new Date(resumes * 1000).toISOString() : null,
  };
  const ins = sitPrevia   // 554 · pausa sobre una situación que ya estaba apuntada
    ? await rest(`natacion_situaciones?id=eq.${encodeURIComponent(sitPrevia)}&estado=eq.abierta`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(fila) })
    : await rest("natacion_situaciones", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ ...fila, creado_por: quien }) });
  if (!ins.ok) {
    console.error("[natacion-pausa] no se pudo apuntar:", JSON.stringify(ins.datos));
    return responder({ error: "base", mensaje: `La pausa ${stripePausa ? "está hecha en Stripe" : "está hecha"}, pero no se ha podido apuntar. Avisa a Andrés.` }, 500, o);
  }
  console.log("[natacion-pausa]", quien, atletaId, tipo, desde, hasta, detalle);
  return responder({ ok: true, situacion_id: ins.datos?.[0]?.id, detalle }, 200, o);
});
