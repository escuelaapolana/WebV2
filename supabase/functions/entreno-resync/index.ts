// ============================================================
// entreno-resync · Re-sincronizar las cuotas de ENTRENO con Stripe
// ------------------------------------------------------------
// Igual que cubo-resync pero para `cuotas_entreno`. El webhook
// (`cubo-webhook`) normalmente escribe el estado de la suscripción y
// las fechas de último/próximo cobro. Si a alguien no le llega un
// evento (fallo de entrega, un corte…), la fila se queda «activa pero
// sin fechas» — el mismo desfase que le pasó a Gloria en el Cubo.
//
// Esta función le PREGUNTA a Stripe la verdad de cada suscripción
// (estado, fin del periodo actual = próximo cobro, y la fecha de la
// última factura pagada = último cobro) y rellena lo que falte. Es
// idempotente: se puede lanzar las veces que haga falta. NO cobra ni
// cancela nada; solo lee Stripe y actualiza fechas/estado.
//
// Solo la puede llamar el club (admin/tesorería/contabilidad; junta ya no, auditoría 1-nov).
//
// Mig 391 · MODO PROGRAMADO: pg_cron la llama cada mañana (7:00 de Madrid) con
// la cabecera `x-cron-secret` = secreto CRON_SECRET (el mismo valor que está en
// Vault como `cron_secret`). En ese modo no hace falta sesión y solo se hace la
// re-sincronización general (se ignoran cuota_id / recolocar).
// Si una cuota PASA a «impago» (adeudo rechazado/devuelto) o un alta de socio
// pasa a «falló», se manda UN correo a CORREO_RESPUESTAS (Andrés) por Brevo.
// Vale para los dos modos: el cambio de estado solo se ve una vez.
//
// CLAVES (secretos de Supabase): STRIPE_SECRET_KEY_APOLANA /
//   SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY /
//   CRON_SECRET / BREVO_API_KEY / CORREO_REMITENTE / CORREO_REMITENTE_NOMBRE /
//   CORREO_RESPUESTAS
//
// DESPLIEGUE:
//   supabase functions deploy entreno-resync --no-verify-jwt --project-ref icaxokjsvhlreuwpyxeb
// ============================================================

import { cancelAtExacto, cobroEnPagos, finUnixDe } from "../_shared/cuota-entreno.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY =
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
  Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
const ANON_KEY =
  Deno.env.get("SUPABASE_ANON_KEY") ??
  Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";
const STRIPE_KEY = Deno.env.get("STRIPE_SECRET_KEY_APOLANA") ?? "";
const CRON_SECRET = (Deno.env.get("CRON_SECRET") ?? "").trim();
const BREVO_API_KEY = (Deno.env.get("BREVO_API_KEY") ?? "").trim();
const REMITENTE_EMAIL = (Deno.env.get("CORREO_REMITENTE") ?? "andres.apolana@gmail.com").trim();
const REMITENTE_NOMBRE = (Deno.env.get("CORREO_REMITENTE_NOMBRE") ?? "Club Atletismo Apolana").trim();
const AVISOS_EMAIL = (Deno.env.get("CORREO_RESPUESTAS") ?? "andres.apolana@gmail.com").trim();

// Comparación de secretos sin atajos (mismo tiempo acierte o no).
function iguales(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let dif = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) dif |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return dif === 0;
}

// ---- Aviso de cobros rechazados (mig 391) ----
type Rechazo = { id?: string; nombre: string; que: string; importe?: number | null; motivo: string };
function escH(s: unknown): string {
  return String(s ?? "").replace(/[&<>"]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m] as string));
}
async function avisarRechazos(lista: Rechazo[], modo: string): Promise<boolean> {
  if (!lista.length || !BREVO_API_KEY) return false;
  const eur = (n?: number | null) => n == null ? "" : (Number(n) || 0).toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
  const filas = lista.map((x) => `
        <tr><td style="padding:10px 14px;border-bottom:1px solid #ececec;font-size:14px;line-height:1.5;color:#18181b">
          <b>${escH(x.nombre)}</b>${x.importe != null ? ` · <b>${escH(eur(x.importe))}</b>` : ""}<br>
          <span style="color:#52525b">${escH(x.que)}</span><br>
          <span style="color:#B3261E;font-size:13px">${escH(x.motivo)}</span>
        </td></tr>`).join("");
  const enlace = "https://atletismoapolana.com/admin/cuotas-entreno/";
  const html = `<!doctype html><html lang="es"><body style="margin:0;background-color:#f4f4f5;padding:24px 0;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#18181b">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5"><tr><td align="center">
    <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background-color:#ffffff;border:1px solid #e4e4e7;border-radius:14px;overflow:hidden">
      <tr><td bgcolor="#26374B" style="background-color:#26374B;color:#ffffff;padding:20px 24px;font-size:18px;font-weight:700">Club Atletismo Apolana · Cobro rechazado</td></tr>
      <tr><td style="padding:22px 24px 8px 24px">
        <p style="margin:0 0 12px;font-size:16px;font-weight:700;color:#26374B">${lista.length === 1 ? "Un cobro domiciliado ha fallado" : `${lista.length} cobros domiciliados han fallado`}</p>
        <p style="margin:0 0 6px;color:#3f3f46;line-height:1.6">Lo ha visto la re-sincronización con Stripe (${escH(modo)}). Hay que hablar con la persona para cobrarlo por otra vía o que cambie la cuenta.</p>
      </td></tr>
      <tr><td style="padding:6px 24px 12px 24px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#F1EADC" style="background-color:#F1EADC;border-radius:10px">${filas}
        </table></td></tr>
      <tr><td align="center" style="padding:6px 24px 24px 24px">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td bgcolor="#2F6FA8" style="background-color:#2F6FA8;border-radius:10px">
            <a href="${enlace}" style="display:inline-block;padding:13px 28px;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px">Abrir Cuotas de entreno →</a>
          </td></tr></table>
      </td></tr>
    </table>
  </td></tr></table></body></html>`;
  const texto = `Cobros domiciliados rechazados (${modo}):\n\n` +
    lista.map((x) => `- ${x.nombre}${x.importe != null ? " · " + eur(x.importe) : ""} · ${x.que} · ${x.motivo}`).join("\n") +
    `\n\n${enlace}`;
  try {
    const r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: { name: REMITENTE_NOMBRE, email: REMITENTE_EMAIL },
        to: [{ email: AVISOS_EMAIL }],
        subject: `Cobro rechazado · ${lista.length === 1 ? lista[0].nombre : lista.length + " cobros"} · Apolana`,
        htmlContent: html,
        textContent: texto,
      }),
    });
    if (!r.ok) console.error("[entreno-resync] aviso Brevo:", r.status, await r.text().catch(() => ""));
    return r.ok;
  } catch (e) {
    console.error("[entreno-resync] aviso:", e);
    return false;
  }
}

const ORIGENES_OK = [
  "https://escuelaapolana.github.io",
  "https://atletismoapolana.com",
  "https://www.atletismoapolana.com",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
];
function cors(o: string | null): Record<string, string> {
  const valor = o && ORIGENES_OK.includes(o) ? o : ORIGENES_OK[0];
  return {
    "Access-Control-Allow-Origin": valor,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
function responder(cuerpo: unknown, estado: number, o: string | null): Response {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { ...cors(o), "Content-Type": "application/json; charset=utf-8" },
  });
}
type Op = Omit<RequestInit, "headers"> & { headers?: Record<string, string> };
async function rest(ruta: string, op: Op = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${ruta}`, {
    ...op,
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json", ...(op.headers ?? {}) },
  });
  const t = await r.text();
  let d: unknown = null; try { d = t ? JSON.parse(t) : null; } catch { d = t; }
  return { ok: r.ok, estado: r.status, datos: d };
}
async function stripeGet(ruta: string) {
  const r = await fetch(`https://api.stripe.com/v1/${ruta}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${STRIPE_KEY}` },
  });
  const d = await r.json().catch(() => null);
  return { ok: r.ok, estado: r.status, datos: d };
}

async function stripePost(ruta: string, cuerpo: string) {
  const r = await fetch(`https://api.stripe.com/v1/${ruta}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${STRIPE_KEY}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: cuerpo,
  });
  const d = await r.json().catch(() => null);
  return { ok: r.ok, estado: r.status, datos: d };
}
// Revisión 380 · pone la parada (cancel_at) en el LÍMITE DE PERIODO que toca
// (_shared/cuota-entreno.ts). Sin prorrateo del último cobro. Devuelve antes /
// después para enseñarlo.
async function recolocarParada(s: any, fin: string | null, aplicar: boolean) {
  const x = cancelAtExacto(s, finUnixDe(fin));
  const antes = Number(s?.cancel_at) > 0 ? Number(s.cancel_at) : null;
  if ("error" in x) return { ok: false, antes: aFecha(antes), error: x.error };
  if (x.cancelAt <= Math.floor(Date.now() / 1000) + 60) return { ok: false, antes: aFecha(antes), error: "el límite calculado ya ha pasado" };
  const cambia = antes !== x.cancelAt;
  if (aplicar && cambia) {
    const r = await stripePost(`subscriptions/${encodeURIComponent(String(s.id))}`, `cancel_at=${x.cancelAt}&proration_behavior=none`);
    if (!r.ok) return { ok: false, antes: aFecha(antes), despues: aFecha(x.cancelAt), cobros: x.cobros, error: r.datos?.error?.message ?? `Stripe ${r.estado}` };
  }
  return { ok: true, antes: aFecha(antes), despues: aFecha(x.cancelAt), cobros: x.cobros, cambia, aplicado: aplicar && cambia };
}

function aFecha(unix?: number | null): string | null {
  if (unix == null || !Number.isFinite(Number(unix))) return null;
  return new Date(Number(unix) * 1000).toISOString();
}
function estadoDe(s: string): "activa" | "impago" | "cancelada" | null {
  if (s === "active" || s === "trialing") return "activa";
  if (s === "past_due" || s === "unpaid" || s === "incomplete") return "impago";
  if (s === "canceled" || s === "incomplete_expired") return "cancelada";
  return null;
}

// ============================================================
// ALTAS DE SOCIO «en camino» (mig 311) — pasada extra
// El webhook viejo daba el alta por pagada al firmar el mandato e ignoraba
// `checkout.session.async_payment_succeeded`, y Stripe no repite ese aviso. Las
// altas que pasaron a «en_camino» podrían quedarse así para siempre. Aquí se
// pregunta a Stripe por su PaymentIntent (stripe_pago_ref):
//   succeeded                       → pagos_confirmar (pagado), con pagado_en =
//                                     fecha REAL del cargo (charge.created), no hoy
//   requires_payment_method/canceled → pagos_marcar 'fallido'
//   processing                       → sigue en camino
// ============================================================
async function revisarAltasSocio(): Promise<Array<Record<string, unknown>>> {
  const salida: Array<Record<string, unknown>> = [];
  const rA = await rest(`altas_socio?select=id,referencia,nombre,apellidos,stripe_pago_ref,mandato_firmado_en&pago_estado=eq.en_camino&stripe_pago_ref=not.is.null`);
  const altas: Array<{ id: string; referencia: string; nombre: string; apellidos: string | null; stripe_pago_ref: string }> =
    Array.isArray(rA.datos) ? rA.datos : [];
  for (const a of altas) {
    const nombre = `${a.nombre} ${a.apellidos ?? ""}`.trim();
    const refPago = `socio-${a.id}`;
    const rPi = await stripeGet(`payment_intents/${encodeURIComponent(a.stripe_pago_ref)}?expand[]=latest_charge`);
    if (!rPi.ok || !rPi.datos || rPi.datos.error) {
      salida.push({ id: a.id, nombre, referencia: a.referencia, error: rPi.datos?.error?.message ?? `Stripe ${rPi.estado}` });
      continue;
    }
    const pi: any = rPi.datos;
    const est = String(pi.status ?? "");
    if (est === "succeeded") {
      const cargo: any = typeof pi.latest_charge === "object" ? pi.latest_charge : null;
      const ts = Number(cargo?.created ?? pi.created ?? 0);
      const fechaCargo = ts > 0 ? new Date(ts * 1000).toISOString() : null;
      // La fecha real va primero en pagos_online (pagos_confirmar respeta la que
      // haya) y de ahí la copia pagos_aplicar_efecto al alta.
      if (fechaCargo) {
        await rest(`pagos_online?referencia=eq.${encodeURIComponent(refPago)}&estado=neq.pagado`, {
          method: "PATCH", headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ pagado_en: fechaCargo, stripe_payment_intent: pi.id }),
        });
      }
      const rC = await rest(`rpc/pagos_confirmar`, {
        method: "POST",
        body: JSON.stringify({ p_referencia: refPago, p_intent: pi.id }),
      });
      salida.push({ id: a.id, nombre, referencia: a.referencia, resultado: rC.ok ? "pagado" : "error al confirmar", cobrado_en: fechaCargo });
    } else if (est === "requires_payment_method" || est === "canceled") {
      const rM = await rest(`rpc/pagos_marcar`, {
        method: "POST",
        body: JSON.stringify({ p_referencia: refPago, p_estado: "fallido" }),
      });
      salida.push({ id: a.id, nombre, referencia: a.referencia, resultado: rM.ok ? "falló" : "error al marcar", stripe: est });
    } else {
      salida.push({ id: a.id, nombre, referencia: a.referencia, resultado: "sigue en camino", stripe: est });
    }
  }
  return salida;
}

Deno.serve(async (req: Request): Promise<Response> => {
  const origen = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origen) });
  if (req.method !== "POST") return responder({ error: "Método no admitido." }, 405, origen);
  if (origen && !ORIGENES_OK.includes(origen)) {
    return responder({ error: "origen", mensaje: "Origen no permitido." }, 403, origen);
  }
  if (!SUPABASE_URL || !SERVICE_KEY || !STRIPE_KEY) {
    return responder({ error: "config", mensaje: "No está configurado." }, 503, origen);
  }

  // 0 · ¿Llamada programada? (pg_cron con x-cron-secret, mig 391). Sin
  //     CRON_SECRET configurado este modo no existe.
  const secretoCron = (req.headers.get("x-cron-secret") ?? "").trim();
  const esCron = CRON_SECRET !== "" && secretoCron !== "" && iguales(secretoCron, CRON_SECRET);
  if (secretoCron && !esCron) return responder({ error: "cron", mensaje: "Secreto no válido." }, 401, origen);

  // 1 · Sesión y que sea ADMIN (mismo criterio que cubo-resync)
  let roles: string[] = [];
  if (!esCron) {
    const cab = req.headers.get("Authorization") ?? "";
    const jwt = cab.toLowerCase().startsWith("bearer ") ? cab.slice(7).trim() : "";
    if (!jwt) return responder({ error: "sesion" }, 401, origen);
    const rU = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: ANON_KEY || SERVICE_KEY, Authorization: `Bearer ${jwt}` } });
    if (!rU.ok) return responder({ error: "sesion" }, 401, origen);
    const correo: string = ((await rU.json().catch(() => null))?.email ?? "").toLowerCase();
    if (!correo) return responder({ error: "sesion" }, 401, origen);
    const rP = await rest(`perfiles?select=rol,rol_activo,roles&email=eq.${encodeURIComponent(correo)}&limit=1`);
    const p = Array.isArray(rP.datos) ? rP.datos[0] : null;
    roles = [p?.rol, p?.rol_activo, ...(Array.isArray(p?.roles) ? p.roles : [])].filter(Boolean);
    // Auditoría 1-nov: fuera junta. Contabilidad puede re-sincronizar (copiar
    // el estado de Stripe), pero no cambiar fechas en Stripe (ver «aplicar»).
    const esAdmin = roles.some((r) => ["admin", "tesoreria", "contabilidad"].includes(r));
    if (!esAdmin) return responder({ error: "no_admin", mensaje: "Solo el club puede re-sincronizar." }, 403, origen);
  }

  // 2 · Qué cuotas: una (cuota_id) o todas las que tienen suscripción
  //     (en modo programado, siempre todas y sin «recolocar»).
  let cuerpo: Record<string, unknown> = {};
  try { cuerpo = await req.json(); } catch { /* vacío */ }
  if (esCron) cuerpo = {};
  const modoAviso = esCron ? "revisión automática de la mañana" : "re-sincronización desde el panel";
  const cuotaId = String((cuerpo.cuota_id ?? "")).trim();

  const filtro = cuotaId
    ? `cuotas_entreno?select=id,nombre,apellidos,stripe_subscription_id,atleta_id,ultimo_cobro,periodicidad,metodo,origen,concepto,inicio,cargo_inicial_cent,cargo_inicial_concepto,fin,cancel_programado,suscripcion_estado,importe_cent,impago_avisado_en&id=eq.${encodeURIComponent(cuotaId)}`
    : `cuotas_entreno?select=id,nombre,apellidos,stripe_subscription_id,atleta_id,ultimo_cobro,periodicidad,metodo,origen,concepto,inicio,cargo_inicial_cent,cargo_inicial_concepto,fin,cancel_programado,suscripcion_estado,importe_cent,impago_avisado_en&stripe_subscription_id=not.is.null&suscripcion_estado=neq.cancelada`;
  const rA = await rest(filtro);
  const cuotas: Array<{ id: string; nombre: string; apellidos: string; stripe_subscription_id: string; atleta_id: string | null; ultimo_cobro: string | null;
    periodicidad: string | null; metodo: string | null; origen: string | null; concepto: string | null; inicio: string | null;
    cargo_inicial_cent: number | null; cargo_inicial_concepto: string | null;
    fin: string | null; cancel_programado: boolean | null; suscripcion_estado: string | null; importe_cent: number | null;
    impago_avisado_en?: string | null }> =
    Array.isArray(rA.datos) ? rA.datos : [];

  // --- Revisión 380 · RECOLOCAR LA PARADA de las suscripciones vivas ---
  // body { recolocar: true }               → solo calcula: antes / después
  // body { recolocar: true, aplicar: true } → además lo cambia en Stripe
  // Regla: cancel_at en el primer límite de periodo en o después del final de
  // `fin` (sin `fin`: tras el cobro de abril). Ningún cobro se acorta.
  if (cuerpo.recolocar === true) {
    const aplicar = cuerpo.aplicar === true;
    // Cambiar fechas en Stripe (decide hasta cuándo se cobra): solo admin y
    // tesorería (auditoría 1-nov: fuera contabilidad; junta ya no entra).
    if (aplicar && !roles.some((r) => ["admin", "tesoreria"].includes(r))) {
      return responder({ error: "no_admin", mensaje: "Solo administración o tesorería pueden cambiar fechas en Stripe." }, 403, origen);
    }
    const lista: Array<Record<string, unknown>> = [];
    for (const a of cuotas) {
      const nombre = `${a.nombre} ${a.apellidos}`.trim();
      if (!a.stripe_subscription_id) continue;
      const rS = await stripeGet(`subscriptions/${encodeURIComponent(a.stripe_subscription_id)}`);
      if (!rS.ok || !rS.datos || rS.datos.error) {
        lista.push({ id: a.id, nombre, error: rS.datos?.error?.message ?? `Stripe ${rS.estado}` });
        continue;
      }
      const s: any = rS.datos;
      if (["canceled", "incomplete_expired"].includes(String(s.status ?? ""))) {
        lista.push({ id: a.id, nombre, estado: s.status, error: "suscripción ya cancelada" });
        continue;
      }
      const r = await recolocarParada(s, a.fin, aplicar);
      if (r.ok && aplicar) {
        await rest(`cuotas_entreno?id=eq.${encodeURIComponent(a.id)}`, {
          method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ cancel_programado: true }),
        });
      }
      lista.push({ id: a.id, nombre, estado: s.status, importe: (Number(a.importe_cent) || 0) / 100, periodicidad: a.periodicidad, fin: a.fin, ...r });
    }
    return responder({ ok: true, recolocar: true, aplicado: aplicar, detalle: lista }, 200, origen);
  }
  // Pasada extra: altas de socio con el adeudo SEPA en camino (solo en la
  // revisión general, no al revisar una cuota suelta).
  let socio: Array<Record<string, unknown>> = [];
  if (!cuotaId) {
    try { socio = await revisarAltasSocio(); }
    catch (e) { socio = [{ error: String((e as Error)?.message ?? e) }]; }
  }
  // Cobros que se acaban de descubrir rechazados → un correo a Andrés (mig 391).
  const rechazos: Rechazo[] = socio
    .filter((x) => x.resultado === "falló")
    .map((x) => ({ nombre: String(x.nombre ?? ""), que: `Alta de socio ${String(x.referencia ?? "")}`, importe: null,
                   motivo: `El adeudo SEPA no ha entrado (Stripe: ${String(x.stripe ?? "")})` }));
  if (!cuotas.length) {
    const avisado = await avisarRechazos(rechazos, modoAviso);
    return responder({ ok: true, revisadas: 0, actualizadas: 0, detalle: [], socio, rechazos: rechazos.length, avisado }, 200, origen);
  }

  const detalle: Array<Record<string, unknown>> = [];
  let actualizadas = 0;

  for (const a of cuotas) {
    const sub = a.stripe_subscription_id;
    if (!sub) continue;
    // Traemos la suscripción con su última factura expandida.
    const rS = await stripeGet(`subscriptions/${encodeURIComponent(sub)}?expand[]=latest_invoice.payment_intent`);
    if (!rS.ok || !rS.datos || rS.datos.error) {
      detalle.push({ id: a.id, nombre: `${a.nombre} ${a.apellidos}`.trim(), error: rS.datos?.error?.message ?? `Stripe ${rS.estado}` });
      continue;
    }
    const s: any = rS.datos;
    // Próximo cobro = fin del periodo actual (o fin de la prueba).
    const proximo =
      aFecha(s.current_period_end) ??
      aFecha(s.items?.data?.[0]?.current_period_end) ??
      aFecha(s.trial_end);
    const inv: any = s.latest_invoice;
    let pi: any = inv?.payment_intent;
    // En las versiones nuevas de la API la factura ya no trae
    // `payment_intent`: los pagos van en `invoice_payments`. Sin esto no se
    // distingue «en proceso (SEPA)» de «pendiente» (todo salía pendiente).
    if ((!pi || typeof pi === "string") && inv?.id && inv.status !== "paid") {
      const rP = await stripeGet(`invoice_payments?invoice=${encodeURIComponent(inv.id)}&limit=5&expand[]=data.payment.payment_intent`);
      const pagos: any[] = Array.isArray(rP.datos?.data) ? rP.datos.data : [];
      const pago = pagos.find((x) => x?.payment?.payment_intent) ?? null;
      const cand = pago?.payment?.payment_intent ?? pi;
      if (cand && typeof cand === "object") pi = cand;
      else if (typeof cand === "string") {
        const rPi = await stripeGet(`payment_intents/${encodeURIComponent(cand)}`);
        if (rPi.ok && rPi.datos && !rPi.datos.error) pi = rPi.datos;
      }
    }
    const facturaEstado = inv ? String(inv.status ?? "") : null;
    const piEstado = pi ? String(pi.status ?? "") : null;
    // Último cobro = fecha de pago de la última factura, si está pagada.
    const ultimo =
      inv && inv.status === "paid" && Number(inv.amount_paid ?? 0) > 0   // 0 € = arranque, no cobro (mig 380)
        ? (aFecha(inv.status_transitions?.paid_at) ?? aFecha(inv.created))
        : null;
    const estado = estadoDe(String(s.status ?? ""));
    // Etiqueta humana del cobro de ESTE periodo (el primero = octubre).
    let cobro = "sin factura";
    if (inv) {
      if (inv.status === "paid") cobro = "cobrado";
      else if (piEstado === "processing") cobro = "en proceso (SEPA)";
      else if (inv.status === "void" || inv.status === "uncollectible") cobro = "anulada/incobrable";
      // Un adeudo devuelto deja la factura «open» con el pago sin método:
      // hay que mirarlo ANTES que «open» o nunca se vería.
      else if (inv.attempted && (piEstado === "requires_payment_method" || piEstado === "canceled")) cobro = "falló / sin método";
      else if (inv.status === "open") cobro = "pendiente de cobro";
      else cobro = inv.status || "desconocido";
    }
    const facturaImporte = inv && Number.isFinite(Number(inv.total)) ? Number(inv.total) / 100 : null;
    const facturaFecha = inv ? aFecha(inv.created) : null;

    // (mig 311) Firmar el mandato no es cobrar: Stripe pone la suscripción
    // «active» (o «incomplete») mientras el PRIMER adeudo SEPA se procesa. Sin
    // ningún cobro confirmado todavía, eso es «en_camino», no «activa».
    let estadoFinal: string | null = estado;
    const yaCobrado = !!(ultimo || a.ultimo_cobro);
    if (cobro === "falló / sin método") estadoFinal = "impago";
    // (mig 380) Con TARJETA no hay «en camino» (el cobro es al momento), y una
    // cuota con mes de inicio futuro («trialing») está configurada, no en camino.
    else if (a.metodo !== "tarjeta" && String(s.status ?? "") !== "trialing" &&
             !yaCobrado && (estado === "activa" || String(s.status ?? "") === "incomplete")) estadoFinal = "en_camino";

    // Si la última factura está pagada y el webhook no dejó su fila en `pagos`,
    // se deja ahora (idempotente por id de factura: no duplica).
    if (inv && inv.status === "paid" && String(inv.id ?? "").startsWith("in_") && Number(inv.amount_paid ?? 0) > 0) {
      const ini = Number(inv.lines?.data?.[0]?.period?.start ?? inv.created ?? 0);
      // Misma regla que cubo-webhook (_shared/cuota-entreno.ts): las cuotas
      // viejas, como siempre; las del asistente, con su concepto y su método.
      const x = cobroEnPagos(a, ini);
      const pagadoEn = new Date(Number(inv.status_transitions?.paid_at ?? inv.created) * 1000);
      const fecha = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).format(pagadoEn);
      await rest(`rpc/dinero_registrar_cobro_stripe`, {
        method: "POST",
        body: JSON.stringify({
          p_factura: String(inv.id), p_atleta: a.atleta_id ?? null,
          p_concepto: x.concepto, p_importe: Number(inv.amount_paid) / 100,
          p_fecha: fecha, p_metodo: x.metodo, p_periodo: x.periodo,
        }),
      });
    }

    const cambios: Record<string, unknown> = {};
    // Revisión 380 · si el webhook no pudo programar la parada, se reintenta aquí.
    let parada: Record<string, unknown> | null = null;
    if (a.cancel_programado !== true && !["canceled", "incomplete_expired"].includes(String(s.status ?? ""))) {
      parada = await recolocarParada(s, a.fin, true);
      if (parada.ok) cambios.cancel_programado = true;
    }
    if (estadoFinal) cambios.suscripcion_estado = estadoFinal;
    if (proximo) cambios.proximo_cobro = proximo;
    if (ultimo) cambios.ultimo_cobro = ultimo;
    if (cobro) cambios.factura_cobro = cobro;
    if (facturaFecha) cambios.factura_fecha = facturaFecha;

    if (Object.keys(cambios).length) {
      const rW = await rest(`cuotas_entreno?id=eq.${encodeURIComponent(a.id)}`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify(cambios),
      });
      if (rW.ok) actualizadas++;
    }
    // (mig 391) Cuota en impago de la que todavía no se ha avisado (la haya
    // marcado este resync o el webhook) → al correo. Se marca como avisada solo
    // si el correo sale; si sale de impago, se limpia la marca para la próxima.
    const estadoAhora = estadoFinal ?? a.suscripcion_estado;
    if (estadoAhora === "impago" && !a.impago_avisado_en) {
      rechazos.push({
        id: a.id,
        nombre: `${a.nombre ?? ""} ${a.apellidos ?? ""}`.trim(),
        que: a.concepto || "Cuota de entreno",
        importe: facturaImporte ?? ((Number(a.importe_cent) || 0) / 100),
        motivo: `Cobro: ${cobro}${facturaFecha ? " · factura del " + new Date(facturaFecha).toLocaleDateString("es-ES", { timeZone: "Europe/Madrid" }) : ""}`,
      });
    } else if (estadoAhora !== "impago" && a.impago_avisado_en) {
      await rest(`cuotas_entreno?id=eq.${encodeURIComponent(a.id)}`, {
        method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ impago_avisado_en: null }),
      });
    }
    detalle.push({
      id: a.id, nombre: `${a.nombre} ${a.apellidos}`.trim(),
      estado: estadoFinal, factura: facturaEstado, cobro, factura_importe: facturaImporte,
      factura_fecha: facturaFecha, ultimo_cobro: ultimo, proximo_cobro: proximo,
      ...(parada ? { parada } : {}),
    });
  }

  const avisado = await avisarRechazos(rechazos, modoAviso);
  const avisadas = rechazos.map((x) => x.id).filter(Boolean) as string[];
  if (avisado && avisadas.length) {
    await rest(`cuotas_entreno?id=in.(${avisadas.map(encodeURIComponent).join(",")})`, {
      method: "PATCH", headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ impago_avisado_en: new Date().toISOString() }),
    });
  }
  return responder({ ok: true, revisadas: cuotas.length, actualizadas, detalle, socio, rechazos: rechazos.length, avisado }, 200, origen);
});
