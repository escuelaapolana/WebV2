// ============================================================
// natacion-dia5 · Pasar al DÍA 5 las cuotas de natación ya domiciliadas
// ------------------------------------------------------------
// Mig 429 (22-oct-2026, Mario/Andrés): desde ahora las cuotas de natación se
// cobran el día 5. Las nuevas ya nacen así (entreno-pagar + planNatacion);
// esta función mueve las que YA estaban domiciliadas con otro día (el del
// alta), sin cobrar de más ni de menos:
//   · su próximo cobro pasa al día 5 DEL MISMO MES en que tocaba
//     (21-nov → 5-nov; 20-ene → 5-ene; 1-nov → 5-nov), con `trial_end` y
//     proration_behavior=none (el hueco hasta el 5 no se cobra ni se devuelve);
//   · la parada (`cancel_at`) se recoloca en el límite de periodo nuevo
//     (_shared cancelAtExacto), para que el último cobro no se prorratee.
// body {}                → solo calcula (antes / después), NO toca nada.
// body { aplicar: true } → lo cambia en Stripe y en `cuotas_entreno`.
// Con { entreno: true } hace lo mismo con las cuotas de ENTRENAMIENTO (Academia
// y Velocidad) en vez de las de natación (13-dic-2026, Andrés: todos el día 5).
// Se llama desde la base: select public.cron_llamar_edge('natacion-dia5', '{...}')
// (cabecera x-cron-secret). Idempotente: si ya cobra el día 5, no la toca.
//
//   supabase functions deploy natacion-dia5 --project-ref icaxokjsvhlreuwpyxeb
// ============================================================

import { cancelAtExacto, diaDeMes, finUnixDe, DIA_COBRO_NATACION } from "../_shared/cuota-entreno.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
const STRIPE_KEY = Deno.env.get("STRIPE_SECRET_KEY_APOLANA") ?? "";
const CRON_SECRET = (Deno.env.get("CRON_SECRET") ?? "").trim();

function iguales(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a), eb = new TextEncoder().encode(b);
  let dif = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) dif |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return dif === 0;
}
const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "Content-Type": "application/json" } });
const ahoraUnix = () => Math.floor(Date.now() / 1000);
const aFecha = (u?: number | null) => (u && u > 0 ? new Date(u * 1000).toISOString() : null);
const ymdMadrid = (u: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(u * 1000));

async function rest(ruta: string, init: RequestInit = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${ruta}`, {
    ...init, headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  const t = await r.text();
  try { return { ok: r.ok, datos: t ? JSON.parse(t) : null }; } catch { return { ok: r.ok, datos: t }; }
}
async function stripe(metodo: "GET" | "POST", ruta: string, cuerpo?: string) {
  const r = await fetch(`https://api.stripe.com/v1/${ruta}`, {
    method: metodo, headers: { Authorization: `Bearer ${STRIPE_KEY}`, ...(cuerpo ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
    body: cuerpo,
  });
  return { ok: r.ok, estado: r.status, datos: await r.json().catch(() => null) };
}
// Próximo cobro de una suscripción: fin de la «prueba» o fin del periodo actual.
function proximoDe(s: any): number {
  if (s?.status === "trialing" && Number(s.trial_end) > 0) return Number(s.trial_end);
  return Number(s?.current_period_end ?? s?.items?.data?.[0]?.current_period_end ?? 0);
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "metodo" }, 405);
  if (!SUPABASE_URL || !SERVICE_KEY || !STRIPE_KEY || !CRON_SECRET) return json({ error: "config" }, 503);
  const sec = (req.headers.get("x-cron-secret") ?? "").trim();
  if (!sec || !iguales(sec, CRON_SECRET)) return json({ error: "secreto" }, 401);
  let cuerpo: Record<string, unknown> = {};
  try { cuerpo = await req.json(); } catch { /* vacío */ }
  const aplicar = cuerpo.aplicar === true;

  // Modo ENLAZAR (26-nov-2026): cuotas de natación «activas» sin
  // stripe_subscription_id. Busca en Stripe las suscripciones de su cliente y
  // casa la que lleva metadata.cuota_id = la cuota. Sin aplicar, solo lista;
  // con aplicar, guarda el id y el próximo cobro (no toca Stripe).
  if (cuerpo.enlazar === true) {
    const rE = await rest("cuotas_entreno?select=id,nombre,apellidos,stripe_customer_id" +
      (cuerpo.entreno === true ? "&concepto=ilike.Cuota%20de%20entrenamiento*&or=(origen.is.null,origen.eq.asistente)" : "&origen=eq.natacion") +
      "&suscripcion_estado=eq.activa&stripe_subscription_id=is.null&stripe_customer_id=not.is.null");
    const filas: any[] = [];
    for (const c of (Array.isArray(rE.datos) ? rE.datos : [])) {
      const quien = `${c.nombre ?? ""} ${c.apellidos ?? ""}`.trim();
      const g = await stripe("GET", `subscriptions?customer=${encodeURIComponent(c.stripe_customer_id)}&status=all&limit=20`);
      const subs: any[] = Array.isArray(g.datos?.data) ? g.datos.data : [];
      const resumen = subs.map((s) => ({
        id: s.id, estado: s.status, cuota_id: s.metadata?.cuota_id ?? null, es_esta: s.metadata?.cuota_id === c.id,
        importe: (s.items?.data?.[0]?.price?.unit_amount ?? 0) / 100, cada: `${s.items?.data?.[0]?.price?.recurring?.interval_count ?? "?"} ${s.items?.data?.[0]?.price?.recurring?.interval ?? "?"}`,
        proximo: aFecha(proximoDe(s)), cancel_at: aFecha(s.cancel_at),
      }));
      const buenas = subs.filter((s) => s.metadata?.cuota_id === c.id && !["canceled", "incomplete_expired"].includes(String(s.status)));
      const fila: Record<string, unknown> = { cuota: c.id, quien, error_stripe: g.ok ? undefined : g.estado, suscripciones: resumen };
      if (buenas.length === 1) {
        fila.enlazar_con = buenas[0].id;
        if (aplicar) {
          const p = await rest(`cuotas_entreno?id=eq.${encodeURIComponent(c.id)}&stripe_subscription_id=is.null`, {
            method: "PATCH", headers: { Prefer: "return=minimal" },
            body: JSON.stringify({ stripe_subscription_id: buenas[0].id, proximo_cobro: aFecha(proximoDe(buenas[0])), cancel_programado: !!buenas[0].cancel_at }),
          });
          fila.aplicado = p.ok;
        }
      } else fila.sin_enlazar = buenas.length ? "más de una viva para esta cuota" : "ninguna viva con esta cuota";
      filas.push(fila);
    }
    console.log("[natacion-dia5] enlazar", aplicar ? "APLICADO" : "simulación", JSON.stringify(filas));
    return json({ ok: true, aplicar, cuotas: filas });
  }

  // Modo UNA cuota (26-nov-2026, caso Enzo): { cuota_id, nuevo: "AAAA-MM-DD"[, importe_cent, fin, meses, nota] }
  // pone su próximo cobro en ese día (08:00 UTC), sin cobrar ni devolver el
  // hueco (trial_end + proration none), y recoloca la parada en su `fin`.
  if (typeof cuerpo.cuota_id === "string" && typeof cuerpo.nuevo === "string") {
    const mm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cuerpo.nuevo);
    if (!mm) return json({ error: "nuevo debe ser AAAA-MM-DD" }, 400);
    // Opcionales: importe_cent (nuevo precio por periodo) y fin (AAAA-MM-DD), p. ej. para alargar una cuota.
    const importeNuevo = cuerpo.importe_cent == null ? null : Math.round(Number(cuerpo.importe_cent));
    if (importeNuevo != null && !(importeNuevo >= 50)) return json({ error: "importe_cent no válido" }, 400);
    const finNuevo = typeof cuerpo.fin === "string" ? cuerpo.fin : null;
    if (finNuevo != null && !/^\d{4}-\d{2}-\d{2}$/.test(finNuevo)) return json({ error: "fin debe ser AAAA-MM-DD" }, 400);
    // (10-dic-2026, caso Kheira) Opcional: meses = cada cuántos meses se cobra (1 mensual, 3 trimestral).
    // Cambia el periodo de la suscripción; va SIEMPRE con importe_cent (el precio del periodo nuevo).
    const mesesNuevo = cuerpo.meses == null ? null : Math.round(Number(cuerpo.meses));
    if (mesesNuevo != null && !(mesesNuevo >= 1 && mesesNuevo <= 12)) return json({ error: "meses debe ser de 1 a 12" }, 400);
    if (mesesNuevo != null && importeNuevo == null) return json({ error: "para cambiar los meses hace falta importe_cent" }, 400);
    const r1 = await rest(`cuotas_entreno?select=id,nombre,apellidos,stripe_subscription_id,fin,origen,importe_cent,nota,concepto&id=eq.${encodeURIComponent(cuerpo.cuota_id)}`);
    const c = Array.isArray(r1.datos) ? r1.datos[0] : null;
    if (!c?.stripe_subscription_id || c.origen !== "natacion") return json({ error: "cuota sin suscripción de natación" }, 404);
    const g = await stripe("GET", `subscriptions/${encodeURIComponent(c.stripe_subscription_id)}`);
    const s = g.datos;
    if (!g.ok || !s || ["canceled", "incomplete_expired"].includes(String(s.status))) return json({ error: `Stripe: ${s?.status ?? g.estado}` }, 409);
    const nuevo = diaDeMes(Number(mm[1]), Number(mm[2]), 0, Number(mm[3]));
    if (nuevo <= ahoraUnix() + 49 * 3600) return json({ error: "fecha demasiado cerca" }, 400);
    const item = s.items?.data?.[0];
    // Para calcular la parada con el periodo NUEVO (si cambia), se simula la suscripción con ese periodo.
    const sCalc = mesesNuevo == null ? s : {
      ...s, items: { data: [{ ...item, price: { ...(item?.price ?? {}), recurring: { interval: "month", interval_count: mesesNuevo } } }] },
    };
    const x = cancelAtExacto({ ...sCalc, billing_cycle_anchor: nuevo }, finUnixDe(finNuevo ?? c.fin));
    if ("error" in x) return json({ error: x.error }, 409);
    const fila: Record<string, unknown> = {
      quien: `${c.nombre ?? ""} ${c.apellidos ?? ""}`.trim(), estado: s.status,
      importe_antes: (item?.price?.unit_amount ?? 0) / 100, importe_despues: (importeNuevo ?? item?.price?.unit_amount ?? 0) / 100,
      fin_antes: c.fin, fin_despues: finNuevo ?? c.fin,
      meses_antes: item?.price?.recurring ? (item.price.recurring.interval === "year" ? 12 : 1) * (item.price.recurring.interval_count ?? 1) : null,
      meses_despues: mesesNuevo ?? undefined,
      antes: aFecha(proximoDe(s)), despues: aFecha(nuevo), cancel_antes: aFecha(s.cancel_at), cancel_despues: aFecha(x.cancelAt), cobros_restantes: x.cobros,
    };
    if (aplicar) {
      const q = new URLSearchParams({ trial_end: String(nuevo), proration_behavior: "none" });
      if (importeNuevo != null) {
        const rec = item?.price?.recurring;
        if (!item?.id || !item?.price?.product || !rec?.interval) return json({ ...fila, error: "suscripción sin precio legible" }, 409);
        q.set("items[0][id]", item.id);
        q.set("items[0][price_data][currency]", String(item.price.currency ?? "eur"));
        q.set("items[0][price_data][product]", String(item.price.product));
        q.set("items[0][price_data][unit_amount]", String(importeNuevo));
        q.set("items[0][price_data][recurring][interval]", mesesNuevo != null ? "month" : String(rec.interval));
        q.set("items[0][price_data][recurring][interval_count]", String(mesesNuevo ?? rec.interval_count ?? 1));
      }
      let u = await stripe("POST", `subscriptions/${encodeURIComponent(s.id)}`, q.toString());
      // Los productos que nacen en la pasarela (product_data) quedan archivados y
      // Stripe no deja colgarles un precio nuevo: se crea un producto con su nombre.
      if (!u.ok && importeNuevo != null && /inactive|archived/i.test(String(u.datos?.error?.message ?? ""))) {
        const pv = await stripe("GET", `products/${encodeURIComponent(String(item.price.product))}`);
        const pn = await stripe("POST", "products", new URLSearchParams({ name: String(pv.datos?.name || c.concepto || "Cuota de natación") }).toString());
        if (pn.ok && pn.datos?.id) {
          q.set("items[0][price_data][product]", pn.datos.id);
          fila.producto_nuevo = pn.datos.id;
          u = await stripe("POST", `subscriptions/${encodeURIComponent(s.id)}`, q.toString());
        }
      }
      if (!u.ok) return json({ ...fila, error: u.datos?.error?.message ?? `Stripe ${u.estado}` }, 502);
      const v = await stripe("POST", `subscriptions/${encodeURIComponent(s.id)}`, `cancel_at=${x.cancelAt}&proration_behavior=none`);
      if (!v.ok) fila.error_parada = v.datos?.error?.message ?? `Stripe ${v.estado}`;
      const fin = await stripe("GET", `subscriptions/${encodeURIComponent(s.id)}`);
      fila.comprobado = { estado: fin.datos?.status, proximo: aFecha(proximoDe(fin.datos)), ancla: aFecha(fin.datos?.billing_cycle_anchor), cancel_at: aFecha(fin.datos?.cancel_at), importe: (fin.datos?.items?.data?.[0]?.price?.unit_amount ?? 0) / 100,
        meses: fin.datos?.items?.data?.[0]?.price?.recurring?.interval_count ?? null };
      const cambios: Record<string, unknown> = { proximo_cobro: aFecha(nuevo), cancel_programado: v.ok };
      if (importeNuevo != null) cambios.importe_cent = importeNuevo;
      if (finNuevo != null) cambios.fin = finNuevo;
      if (mesesNuevo != null) cambios.periodicidad = mesesNuevo === 3 ? "trimestral" : mesesNuevo === 1 ? "mensual" : cambios.periodicidad;
      if (typeof cuerpo.nota === "string" && cuerpo.nota.trim()) cambios.nota = `${c.nota ?? ""} · ${cuerpo.nota.trim()}`.replace(/^ · /, "");
      await rest(`cuotas_entreno?id=eq.${encodeURIComponent(c.id)}`, {
        method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(cambios),
      });
      fila.aplicado = true;
    }
    console.log("[natacion-dia5] una cuota", aplicar ? "APLICADO" : "simulación", JSON.stringify(fila));
    return json({ ok: true, aplicar, cuota: fila });
  }

  const rA = await rest("cuotas_entreno?select=id,nombre,apellidos,stripe_subscription_id,fin,periodicidad,suscripcion_estado" +
    (cuerpo.entreno === true ? "&concepto=ilike.Cuota%20de%20entrenamiento*&periodicidad=eq.trimestral&or=(origen.is.null,origen.eq.asistente)" : "&origen=eq.natacion") +
    "&stripe_subscription_id=not.is.null&suscripcion_estado=in.(activa,en_camino)");
  const cuotas: any[] = Array.isArray(rA.datos) ? rA.datos : [];
  const ahora = Math.floor(Date.now() / 1000);
  const salida: any[] = [];

  for (const c of cuotas) {
    const quien = `${c.nombre ?? ""} ${c.apellidos ?? ""}`.trim();
    const g = await stripe("GET", `subscriptions/${encodeURIComponent(c.stripe_subscription_id)}`);
    const s = g.datos;
    if (!g.ok || !s || ["canceled", "incomplete_expired"].includes(String(s.status))) {
      salida.push({ quien, error: g.ok ? `suscripción ${s?.status}` : `Stripe ${g.estado}` }); continue;
    }
    const prox = proximoDe(s);
    if (!(prox > 0)) { salida.push({ quien, error: "sin próximo cobro" }); continue; }
    const [y, m, d] = ymdMadrid(prox).split("-").map(Number);
    const nuevo = diaDeMes(y, m, 0);
    const fila: Record<string, unknown> = { quien, estado: s.status, antes: aFecha(prox), despues: aFecha(nuevo), cancel_antes: aFecha(s.cancel_at) };
    if (d === DIA_COBRO_NATACION) { fila.nada = "ya cobra el día 5"; salida.push(fila); continue; }
    if (nuevo <= ahora + 49 * 3600) { fila.error = "el día 5 de ese mes ya está demasiado cerca"; salida.push(fila); continue; }
    const x = cancelAtExacto({ ...s, billing_cycle_anchor: nuevo }, finUnixDe(c.fin));
    if ("error" in x) { fila.error = x.error; salida.push(fila); continue; }
    fila.cancel_despues = aFecha(x.cancelAt);
    fila.cobros_restantes = x.cobros;
    if (aplicar) {
      const u = await stripe("POST", `subscriptions/${encodeURIComponent(s.id)}`, `trial_end=${nuevo}&proration_behavior=none`);
      if (!u.ok) { fila.error = u.datos?.error?.message ?? `Stripe ${u.estado}`; salida.push(fila); continue; }
      const v = await stripe("POST", `subscriptions/${encodeURIComponent(s.id)}`, `cancel_at=${x.cancelAt}&proration_behavior=none`);
      if (!v.ok) fila.error_parada = v.datos?.error?.message ?? `Stripe ${v.estado}`;
      const fin = await stripe("GET", `subscriptions/${encodeURIComponent(s.id)}`);
      fila.comprobado = { estado: fin.datos?.status, proximo: aFecha(proximoDe(fin.datos)), ancla: aFecha(fin.datos?.billing_cycle_anchor), cancel_at: aFecha(fin.datos?.cancel_at) };
      await rest(`cuotas_entreno?id=eq.${encodeURIComponent(c.id)}`, {
        method: "PATCH", headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ proximo_cobro: aFecha(nuevo), cancel_programado: !v.ok ? false : true }),
      });
      fila.aplicado = true;
    }
    salida.push(fila);
  }
  console.log("[natacion-dia5]", aplicar ? "APLICADO" : "simulación", JSON.stringify(salida));
  return json({ ok: true, aplicar, cuotas: salida });
});
