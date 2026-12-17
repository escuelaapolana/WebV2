// ============================================================
// natacion-cobro-aviso · Correo a la familia ANTES de cada cobro de natación
// ------------------------------------------------------------
// Mig 429 (22-oct-2026). Mario: «les debería llegar un aviso al mail de lo que
// les pasarán el día 5, como en SportMember».
//   · Cada mañana (pg_cron, 9:00 Madrid) mira las cuotas de natación
//     domiciliadas y le PREGUNTA A STRIPE cuándo es el próximo cobro y de
//     cuánto (no se fía de fechas guardadas). Si cae dentro de 1-3 días y aún no
//     se avisó de ESE cobro (cuotas_entreno.aviso_cobro_para), manda el correo.
//     Para el cobro del día 5 sale normalmente el día 2.
//   · No avisa si la cuota se para antes de ese cobro (cancel_at).
// body {}                                   → la pasada normal (cron).
// body { prueba: true, a: "correo@…" }      → manda UN ejemplo (la primera
//                                              cuota con cobro futuro) a ese
//                                              correo y no marca nada.
// Cabecera x-cron-secret obligatoria (cron_llamar_edge).
//
// MIG 431 · «MES A MES» (sin tarjeta guardada): cada mañana además
//   1) crea el recibo del periodo que empieza (natacion_recibos_generar);
//   2) manda el correo «ya puedes pagar» con el botón /pagar/?t=… a los
//      recibos pendientes que vencen en ≤ 4 días y aún no se avisaron
//      (pagos.aviso_pago_en): sale el día 1 para pagar antes del 5;
//   3) si a los 3 días de vencer sigue sin pagar, UN recordatorio
//      (pagos.recordatorio_pago_en).
// body { prueba_mes: true, a: "correo@…" } → un ejemplo de ese correo.
//
// MIG 537 · DÍA 21 ({ aviso21: true }, cron del 21 a las 9:00): correo a TODAS las familias
//   que pagan por la app. Activadas que cobran el día 5 que viene → aviso de cobro; enlaces sin
//   activar (con plaza) → «actívala antes del día 5». No repite (cuotas_entreno.aviso21_mes).
//   (580: el «cómo se paga» de ese correo sigue el método de la cuota: sepa → solo IBAN.)
//   { aviso21: true, simular: true } solo lista; con prueba + a, un ejemplo de cada a ese correo.
//
// MIG 542 · TRANSFERENCIA: si la cuota «mes a mes» tiene transferencia=true, el correo del recibo
//   lleva el IBAN del club, el concepto «APELLIDOS NOMBRE - MES» y «contesta con el justificante»
//
// MIG 544 · { semanal: true } (lunes 9:00) → resumen a Mario y Adriana; { pre21: true } (día 19, 9:00) →
//   a Andrés, a quién le llegará el correo del 21 y con qué importe + un ejemplo de cada. Ambos admiten
//   { a: "correo" } para mandarlo solo ahí y { simular: true } (semanal) para contar sin enviar.
//   (y, de reserva, el enlace para pagar con tarjeta). { prueba_transf: true, a } manda un ejemplo.
//
// MIG 554 · { pausas: true } (cada día, 9:00) → a Adriana, los nadadores en pausa cuya vuelta
//   prevista (revisar_el) es dentro de 7 días o ya ha llegado, con el mensaje para la familia.
//
//   supabase functions deploy natacion-cobro-aviso --no-verify-jwt --project-ref icaxokjsvhlreuwpyxeb
// ============================================================

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
const STRIPE_KEY = Deno.env.get("STRIPE_SECRET_KEY_APOLANA") ?? "";
const CRON_SECRET = (Deno.env.get("CRON_SECRET") ?? "").trim();
const BREVO_API_KEY = (Deno.env.get("BREVO_API_KEY") ?? "").trim();
const REMITENTE_EMAIL = (Deno.env.get("CORREO_REMITENTE") ?? "andres.apolana@gmail.com").trim();
const REMITENTE_NOMBRE = (Deno.env.get("CORREO_REMITENTE_NOMBRE") ?? "Club Atletismo Apolana").trim();
const RESPUESTAS = (Deno.env.get("CORREO_RESPUESTAS") ?? "andres.apolana@gmail.com").trim();

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const MES3 = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

function iguales(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a), eb = new TextEncoder().encode(b);
  let dif = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) dif |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return dif === 0;
}
const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "Content-Type": "application/json" } });
const escH = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const ymdMadrid = (u: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(u * 1000));
const eur = (cent: number) => (cent / 100).toLocaleString("es-ES", { minimumFractionDigits: cent % 100 ? 2 : 0, maximumFractionDigits: 2 }) + " €";
const capital = (s: string) => String(s || "").toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
const diasEntre = (a: string, b: string) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);

async function rest(ruta: string, init: RequestInit = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${ruta}`, {
    ...init, headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  const t = await r.text();
  try { return { ok: r.ok, datos: t ? JSON.parse(t) : null }; } catch { return { ok: r.ok, datos: t }; }
}
async function sub(id: string) {
  const r = await fetch(`https://api.stripe.com/v1/subscriptions/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${STRIPE_KEY}` } });
  return r.ok ? await r.json().catch(() => null) : null;
}
// 543 · ¿El cobro de esa fecha cae en una pausa de Stripe (pause_collection)?
function enPausa(s: any, prox: number): boolean {
  const pc = s?.pause_collection;
  if (!pc) return false;
  const r = Number(pc.resumes_at ?? 0);
  return !(r > 0) || r > prox;
}
function proximoDe(s: any): number {
  if (s?.status === "trialing" && Number(s.trial_end) > 0) return Number(s.trial_end);
  return Number(s?.current_period_end ?? s?.items?.data?.[0]?.current_period_end ?? 0);
}

// Qué periodo paga el cobro de esa fecha (mensual: «noviembre de 2026»; trimestral: «ene-mar 2027»).
function periodo(fecha: string, per: string | null): string {
  const [y, m] = fecha.split("-").map(Number);
  if (per === "mensual") return `${MESES[m - 1]} de ${y}`;
  const n = per === "anual" ? 12 : 3;
  const mf = ((m - 1 + n - 1) % 12) + 1, yf = y + Math.floor((m - 1 + n - 1) / 12);
  return yf === y ? `${MES3[m - 1]}-${MES3[mf - 1]} ${y}` : `${MES3[m - 1]} ${y}-${MES3[mf - 1]} ${yf}`;
}

function correo(x: { nadador: string; fecha: string; importe: number; periodo: string; concepto: string; tarjeta: boolean; fin: string | null }) {
  const [y, m, d] = x.fecha.split("-").map(Number);
  const dia = `${d} de ${MESES[m - 1]}`;
  const como = x.tarjeta ? "con la tarjeta que guardaste" : "por domiciliación en tu cuenta";
  const fila = (k: string, v: string) => `<tr><td style="padding:7px 12px;color:#71717a;white-space:nowrap;font-size:14px">${escH(k)}</td><td style="padding:7px 12px;color:#18181b;font-size:15px"><b>${escH(v)}</b></td></tr>`;
  const html = `<!doctype html><html lang="es"><body style="margin:0;background-color:#f4f4f5;padding:24px 0;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#18181b">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5"><tr><td align="center">
    <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background-color:#ffffff;border:1px solid #e4e4e7;border-radius:14px;overflow:hidden">
      <tr><td bgcolor="#26374B" style="background-color:#26374B;color:#ffffff;padding:20px 24px;font-size:18px;font-weight:700">Club Atletismo Apolana · Natación</td></tr>
      <tr><td style="padding:22px 24px 6px 24px">
        <p style="margin:0 0 10px;font-size:17px;font-weight:700;color:#26374B">Aviso de cobro: el ${escH(dia)}</p>
        <p style="margin:0 0 6px;color:#3f3f46;line-height:1.6">Hola. Te avisamos de que el <b>${escH(dia)}</b> se cobrará ${escH(como)} la cuota de natación de <b>${escH(x.nadador)}</b>:</p>
      </td></tr>
      <tr><td style="padding:6px 24px 6px 24px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#F1EADC" style="background-color:#F1EADC;border-radius:10px">
          ${fila("Nadador/a", x.nadador)}${fila("Importe", eur(x.importe))}${fila("Corresponde a", x.periodo)}${fila("Fecha del cobro", `${dia} de ${y}`)}
        </table></td></tr>
      <tr><td style="padding:12px 24px 22px 24px">
        <p style="margin:0 0 8px;color:#3f3f46;line-height:1.6"><b>No tienes que hacer nada:</b> se cobra solo.${x.fin ? ` La cuota se para sola el ${escH(x.fin)}.` : ""}</p>
        <p style="margin:0;color:#71717a;font-size:13px;line-height:1.5">Si algo no cuadra o quieres cambiar algo, contesta a este correo y lo miramos.</p>
      </td></tr>
    </table>
  </td></tr></table></body></html>`;
  const texto = `Aviso de cobro: el ${dia} se cobrará ${como} la cuota de natación de ${x.nadador}: ${eur(x.importe)} (${x.periodo}). No tienes que hacer nada: se cobra solo. Si algo no cuadra, contesta a este correo.`;
  return { html, texto, asunto: `Aviso de cobro · natación ${x.periodo} · ${eur(x.importe)}` };
}

// Correo de un recibo «mes a mes»: botón para pagar ese mes.
function correoMes(x: { nadador: string; concepto: string; importe: number; vence: string; enlace: string; recordatorio: boolean }) {
  const [, m, d] = x.vence.split("-").map(Number);
  const dia = `${d} de ${MESES[m - 1]}`;
  const fila = (k: string, v: string) => `<tr><td style="padding:7px 12px;color:#71717a;white-space:nowrap;font-size:14px">${escH(k)}</td><td style="padding:7px 12px;color:#18181b;font-size:15px"><b>${escH(v)}</b></td></tr>`;
  const titulo = x.recordatorio ? "Recordatorio: cuota de natación pendiente" : "Ya puedes pagar la cuota de natación";
  const intro = x.recordatorio
    ? `Te recordamos que la cuota de natación de <b>${escH(x.nadador)}</b> sigue pendiente (vencía el ${escH(dia)}).`
    : `Ya puedes pagar la cuota de natación de <b>${escH(x.nadador)}</b>. Es un momento: pulsa el botón y paga con tarjeta, <b>antes del ${escH(dia)}</b>.`;
  const html = `<!doctype html><html lang="es"><body style="margin:0;background-color:#f4f4f5;padding:24px 0;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#18181b">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5"><tr><td align="center">
    <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background-color:#ffffff;border:1px solid #e4e4e7;border-radius:14px;overflow:hidden">
      <tr><td bgcolor="#26374B" style="background-color:#26374B;color:#ffffff;padding:20px 24px;font-size:18px;font-weight:700">Club Atletismo Apolana · Natación</td></tr>
      <tr><td style="padding:22px 24px 6px 24px">
        <p style="margin:0 0 10px;font-size:17px;font-weight:700;color:#26374B">${escH(titulo)}</p>
        <p style="margin:0 0 6px;color:#3f3f46;line-height:1.6">Hola. ${intro}</p>
      </td></tr>
      <tr><td style="padding:6px 24px 6px 24px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#F1EADC" style="background-color:#F1EADC;border-radius:10px">
          ${fila("Nadador/a", x.nadador)}${fila("Concepto", x.concepto)}${fila("Importe", eur(x.importe))}${fila("Pagar antes del", dia)}
        </table></td></tr>
      <tr><td align="center" style="padding:18px 24px 6px 24px">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td bgcolor="#2F6FA8" style="background-color:#2F6FA8;border-radius:10px">
            <a href="${escH(x.enlace)}" style="display:inline-block;padding:14px 30px;color:#ffffff;text-decoration:none;font-weight:700;font-size:16px">Pagar ${escH(eur(x.importe))} →</a>
          </td></tr></table>
      </td></tr>
      <tr><td style="padding:12px 24px 22px 24px">
        <p style="margin:0;color:#71717a;font-size:13px;line-height:1.5">Se paga en la pantalla segura de Stripe y la tarjeta no se guarda. Si ya lo has pagado, ignora este correo. ¿Dudas? Contesta a este correo.</p>
      </td></tr>
    </table>
  </td></tr></table></body></html>`;
  const texto = `${titulo}. ${intro.replace(/<\/?b>/g, "")} Importe: ${eur(x.importe)} (${x.concepto}). Pagar: ${x.enlace}`;
  return { html, texto, asunto: `${x.recordatorio ? "Recordatorio · " : ""}Cuota de natación · ${x.concepto.split(" · ").slice(-1)[0]} · ${eur(x.importe)}` };
}

// MIG 542 · Recibo de una cuota que se paga POR TRANSFERENCIA: IBAN + concepto + justificante.
const IBAN_CLUB = "ES32 0081 1057 5300 0110 4916";
function correoTransf(x: { nadador: string; conceptoBanco: string; concepto: string; importe: number; vence: string; enlace: string; recordatorio: boolean }) {
  const [, m, d] = x.vence.split("-").map(Number);
  const dia = `${d} de ${MESES[m - 1]}`;
  const fila = (k: string, v: string) => `<tr><td style="padding:7px 12px;color:#71717a;white-space:nowrap;font-size:14px">${escH(k)}</td><td style="padding:7px 12px;color:#18181b;font-size:15px"><b>${escH(v)}</b></td></tr>`;
  const titulo = x.recordatorio ? "Recordatorio: cuota de natación pendiente" : "Cuota de natación de este mes";
  const intro = x.recordatorio
    ? `Te recordamos que la cuota de natación de <b>${escH(x.nadador)}</b> sigue pendiente (vencía el ${escH(dia)}). Si ya hiciste la transferencia, mándanos el justificante y lo marcamos.`
    : `Te pasamos la cuota de natación de <b>${escH(x.nadador)}</b>. Haz la transferencia <b>antes del ${escH(dia)}</b> con estos datos:`;
  const html = `<!doctype html><html lang="es"><body style="margin:0;background-color:#f4f4f5;padding:24px 0;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#18181b">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5"><tr><td align="center">
    <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background-color:#ffffff;border:1px solid #e4e4e7;border-radius:14px;overflow:hidden">
      <tr><td bgcolor="#26374B" style="background-color:#26374B;color:#ffffff;padding:20px 24px;font-size:18px;font-weight:700">Club Atletismo Apolana · Natación</td></tr>
      <tr><td style="padding:22px 24px 6px 24px">
        <p style="margin:0 0 10px;font-size:17px;font-weight:700;color:#26374B">${escH(titulo)}</p>
        <p style="margin:0 0 6px;color:#3f3f46;line-height:1.6">Hola. ${intro}</p>
      </td></tr>
      <tr><td style="padding:6px 24px 6px 24px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#F1EADC" style="background-color:#F1EADC;border-radius:10px">
          ${fila("Importe", eur(x.importe))}${fila("Cuenta (Banco Sabadell)", IBAN_CLUB)}${fila("Concepto", x.conceptoBanco)}${fila("Antes del", dia)}
        </table></td></tr>
      <tr><td style="padding:14px 24px 4px 24px">
        <p style="margin:0;color:#3f3f46;line-height:1.6"><b>Después, contesta a este correo con el justificante</b> (o mándalo por WhatsApp) y lo damos por pagado.</p>
      </td></tr>
      <tr><td style="padding:12px 24px 22px 24px">
        <p style="margin:0;color:#71717a;font-size:13px;line-height:1.5">${escH(x.concepto)}. Si lo prefieres, también puedes pagarlo con tarjeta aquí: <a href="${escH(x.enlace)}" style="color:#2F6FA8">pagar con tarjeta</a>. Si ya lo has pagado, ignora este correo.</p>
      </td></tr>
    </table>
  </td></tr></table></body></html>`;
  const texto = `${titulo}. ${intro.replace(/<\/?b>/g, "")} Importe: ${eur(x.importe)}. Cuenta (Banco Sabadell): ${IBAN_CLUB}. Concepto: ${x.conceptoBanco}. Contesta a este correo con el justificante (o mándalo por WhatsApp). Con tarjeta: ${x.enlace}`;
  return { html, texto, asunto: `${x.recordatorio ? "Recordatorio · " : ""}Cuota de natación · ${x.concepto.split(" · ").slice(-1)[0]} · ${eur(x.importe)} (transferencia)` };
}

// MIG 537 · Correo del día 21 a quien tiene el enlace SIN ACTIVAR: «actívala antes del día 5».
function correo21Pendiente(x: { nadador: string; importe: number; periodicidad: string | null; cargo: number | null; cargoConcepto: string | null; dia5: string; enlace: string; metodo?: string | null }) {
  const [, m, d] = x.dia5.split("-").map(Number);
  // Mig 580 (17-dic-2026) · cómo se paga, según la cuota: las que vienen de SportMember van
  // SOLO con IBAN (la tarjeta es una excepción interna y no se ofrece).
  const sepa = x.metodo === "sepa", tarjeta = x.metodo === "tarjeta";
  const comoHtml = sepa ? "Se paga por domiciliación bancaria: pones tu cuenta (IBAN) <b>una sola vez</b> y después se cobra sola."
    : tarjeta ? "Se paga con tarjeta: se pone <b>una sola vez</b> y después se cobra sola."
    : "Se paga con tarjeta o con cuenta bancaria (IBAN): se pone <b>una sola vez</b> y después se cobra sola.";
  const comoTxt = sepa ? "con tu IBAN, una sola vez" : tarjeta ? "con tarjeta, una sola vez" : "tarjeta o IBAN, una sola vez";
  const dia = `${d} de ${MESES[m - 1]}`;
  const cada = x.periodicidad === "trimestral" ? "al trimestre" : x.periodicidad === "anual" ? "al año" : "al mes";
  const fila = (k: string, v: string) => `<tr><td style="padding:7px 12px;color:#71717a;white-space:nowrap;font-size:14px">${escH(k)}</td><td style="padding:7px 12px;color:#18181b;font-size:15px"><b>${escH(v)}</b></td></tr>`;
  const html = `<!doctype html><html lang="es"><body style="margin:0;background-color:#f4f4f5;padding:24px 0;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#18181b">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5"><tr><td align="center">
    <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background-color:#ffffff;border:1px solid #e4e4e7;border-radius:14px;overflow:hidden">
      <tr><td bgcolor="#26374B" style="background-color:#26374B;color:#ffffff;padding:20px 24px;font-size:18px;font-weight:700">Club Atletismo Apolana · Natación</td></tr>
      <tr><td style="padding:22px 24px 6px 24px">
        <p style="margin:0 0 10px;font-size:17px;font-weight:700;color:#26374B">Falta activar la cuota de natación</p>
        <p style="margin:0 0 6px;color:#3f3f46;line-height:1.6">Hola. Las cuotas de natación ya se pagan desde la web del club y se cobran el <b>día 5 de cada mes</b>. La de <b>${escH(x.nadador)}</b> todavía está sin activar: <b>actívala antes del ${escH(dia)}</b>, por favor.</p>
      </td></tr>
      <tr><td style="padding:6px 24px 6px 24px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#F1EADC" style="background-color:#F1EADC;border-radius:10px">
          ${fila("Nadador/a", x.nadador)}${fila("Cuota", `${eur(x.importe)} ${cada}`)}${x.cargo ? fila("Al activarla", `${eur(x.cargo)}${x.cargoConcepto ? " · " + x.cargoConcepto : ""}`) : ""}${fila("Activar antes del", dia)}
        </table></td></tr>
      <tr><td align="center" style="padding:18px 24px 6px 24px">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td bgcolor="#2F6FA8" style="background-color:#2F6FA8;border-radius:10px">
            <a href="${escH(x.enlace)}" style="display:inline-block;padding:14px 30px;color:#ffffff;text-decoration:none;font-weight:700;font-size:16px">Activar mi cuota →</a>
          </td></tr></table>
      </td></tr>
      <tr><td style="padding:12px 24px 22px 24px">
        <p style="margin:0 0 8px;color:#3f3f46;line-height:1.6">${comoHtml}</p>
        <p style="margin:0;color:#71717a;font-size:13px;line-height:1.5">Si ya la has activado, ignora este correo. ¿Alguna dificultad? Contesta a este correo y te ayudamos.</p>
      </td></tr>
    </table>
  </td></tr></table></body></html>`;
  const texto = `Falta activar la cuota de natación de ${x.nadador} (${eur(x.importe)} ${cada}). Las cuotas se cobran el día 5 de cada mes: actívala antes del ${dia} en ${x.enlace} (${comoTxt}). Si ya lo has hecho, ignora este correo.`;
  return { html, texto, asunto: `Falta activar la cuota de natación de ${x.nadador} · antes del ${dia}` };
}

// MIG 537 · Día 21: aviso a TODAS las familias que pagan natación por la app.
//   · activadas cuyo próximo cobro (según Stripe) es el día 5 que viene → aviso de cobro;
//   · enlaces sin activar (con plaza) → «actívala antes del día 5».
// body { aviso21: true }                          → la pasada de verdad (cron del día 21).
// body { aviso21: true, simular: true }           → solo dice a quién le llegaría (no manda).
// body { aviso21: true, prueba: true, a: "…" }    → un ejemplo de cada correo a ese correo.
async function aviso21(cuerpo: Record<string, unknown>) {
  const simular = cuerpo.simular === true;
  const prueba = cuerpo.prueba === true;
  const a = String(cuerpo.a ?? "").trim().toLowerCase();
  if (prueba && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a)) return json({ error: "falta 'a' (correo de prueba)" }, 400);
  const hoy = ymdMadrid(Math.floor(Date.now() / 1000));
  const [hy, hm, hd] = hoy.split("-").map(Number);
  const my = hd > 5 ? (hm === 12 ? hy + 1 : hy) : hy, mm = hd > 5 ? (hm % 12) + 1 : hm;
  const dia5 = `${my}-${String(mm).padStart(2, "0")}-05`;
  const mesClave = dia5.slice(0, 7);
  const marcar = (id: string) => rest(`cuotas_entreno?id=eq.${encodeURIComponent(id)}`, {
    method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ aviso21_mes: mesClave }) });
  const activas: any[] = [], pendientes: any[] = [];
  let ejemploActiva = false, ejemploPend = false;

  // 1 · Activadas: el aviso de cobro si su próximo cobro es ese día 5.
  const rA = await rest("cuotas_entreno?select=id,nombre,apellidos,email,periodicidad,metodo,fin,stripe_subscription_id,aviso21_mes" +
    "&origen=eq.natacion&stripe_subscription_id=not.is.null&suscripcion_estado=in.(activa,en_camino)");
  for (const q of (Array.isArray(rA.datos) ? rA.datos : [])) {
    if (prueba && ejemploActiva) break;
    const nadador = capital(`${q.nombre ?? ""} ${q.apellidos ?? ""}`.trim());
    const s = await sub(q.stripe_subscription_id);
    if (!s || ["canceled", "incomplete_expired"].includes(String(s.status))) { activas.push({ nadador, nada: "sin suscripción viva" }); continue; }
    const prox = proximoDe(s);
    const fecha = prox > 0 ? ymdMadrid(prox) : "";
    if (fecha !== dia5) { activas.push({ nadador, fecha, nada: "no cobra ese día 5" }); continue; }
    if (enPausa(s, prox)) { activas.push({ nadador, fecha, nada: "cuota en pausa" }); continue; }
    if (Number(s.cancel_at) > 0 && Number(s.cancel_at) <= prox) { activas.push({ nadador, nada: "se para antes" }); continue; }
    const importe = Number(s.items?.data?.[0]?.price?.unit_amount ?? 0);
    if (!q.email || !(importe > 0)) { activas.push({ nadador, error: !q.email ? "sin correo" : "sin importe" }); continue; }
    if (!prueba && q.aviso21_mes === mesClave) { activas.push({ nadador, nada: "ya avisado" }); continue; }
    const datos = { nadador, fecha, importe, periodo: periodo(fecha, q.periodicidad), concepto: "", tarjeta: q.metodo === "tarjeta",
      fin: q.fin ? (() => { const [fy, fm, fd] = String(q.fin).split("-").map(Number); return `${fd} de ${MESES[fm - 1]} de ${fy}`; })() : null };
    if (simular) { activas.push({ nadador, fecha, importe, se_enviaria: true }); continue; }
    const ok = await enviar(prueba ? a : String(q.email), correo(datos));
    if (prueba) { ejemploActiva = true; activas.push({ nadador, ejemplo: ok }); continue; }
    if (ok) await marcar(q.id);
    activas.push({ nadador, fecha, enviado: ok });
  }

  // 2 · Enlaces sin activar (con plaza): «actívala antes del día 5».
  const rP = await rest("rpc/natacion_aviso21_pendientes", { method: "POST", body: "{}" });
  for (const q of (Array.isArray(rP.datos) ? rP.datos : [])) {
    if (prueba && ejemploPend) break;
    const nadador = capital(`${q.nombre ?? ""} ${q.apellidos ?? ""}`.trim());
    if (!prueba && q.aviso21_mes === mesClave) { pendientes.push({ nadador, nada: "ya avisado" }); continue; }
    if (simular) { pendientes.push({ nadador, se_enviaria: true }); continue; }
    const c = correo21Pendiente({ nadador, importe: Number(q.importe_cent) || 0, periodicidad: q.periodicidad,
      cargo: Number(q.cargo_inicial_cent) || null, cargoConcepto: q.cargo_inicial_concepto ?? null, dia5,
      enlace: `https://atletismoapolana.com/entreno/cuota/?t=${q.token}&m=1`, metodo: q.metodo ?? null });
    const ok = await enviar(prueba ? a : String(q.email), c);
    if (prueba) { ejemploPend = true; pendientes.push({ nadador, ejemplo: ok }); continue; }
    if (ok) await marcar(q.id);
    pendientes.push({ nadador, enviado: ok });
  }
  console.log("[natacion-cobro-aviso] aviso21", hoy, dia5, JSON.stringify({ activas, pendientes }));
  return json({ ok: true, aviso21: true, hoy, dia5, simular, prueba, activas, pendientes });
}

// ============================================================
// MIG 544 · RESUMEN DE LOS LUNES (Mario y Adriana) y AVISO PREVIO AL DÍA 21 (Andrés)
// ============================================================
const DESTINOS_RESUMEN = ["mario.apolana@gmail.com", "garsaladri@gmail.com"];
const IBAN_TXT = "ES32 0081 1057 5300 0110 4916";
const mesLargo = (per: string) => { const [y, m] = String(per).split("-").map(Number); return m ? `${MESES[m - 1]}` : per; };
const listaMeses = (csv: string) => { const L = String(csv || "").split(",").filter(Boolean).map(mesLargo); return L.length > 1 ? L.slice(0, -1).join(", ") + " y " + L[L.length - 1] : (L[0] ?? ""); };
const telWa = (t: string | null) => { const d = String(t || "").replace(/\D/g, ""); return d ? (d.length === 9 ? "34" + d : d) : ""; };
const pila = (n: string) => capital(String(n || "").split(" ")[0] || "");

// Mensajes (criterio de Mario aprobado el 26-nov: sin fechas fijas, enlace al final).
function msgActivar(x: any) {
  return `Buenos días.\n\nTe escribo porque estamos revisando la activación de las cuotas de natación en la nueva web de Apolana y vemos que todavía tienes pendiente completar este trámite para ${pila(x.nombre)}.\n\nComo sabes, estamos trasladando toda la gestión desde SportMember a nuestra propia plataforma y necesitamos que todos los nadadores tengan su cuota activada para poder gestionar los pagos.\n\nTe agradecería que, cuando puedas, entres en el enlace y completes la activación. Es un trámite sencillo que solo tendrás que hacer una vez.\n\nSi tienes cualquier dificultad, me lo dices y te ayudo encantado.\n\nMuchas gracias.\nUn saludo.\n\n${x.enlace}`;
}
function msgImpago(x: any, nivel: number, meses: string, transf: boolean) {
  const pago = transf ? `\n\nPuedes hacer la transferencia a Banco Sabadell ${IBAN_TXT} (concepto: ${String(x.nombre).toUpperCase()} - ${meses.toUpperCase()}) y mandarme el justificante, o pagar con tarjeta aquí:` : "\n\nPuedes pagarlo aquí:";
  if (nivel === 1) return `Buenos días.\n\nTe escribo porque la cuota de natación de ${meses} de ${pila(x.nombre)} todavía aparece pendiente. Puede que sea un despiste o que el cobro no se haya podido completar.${pago}\n${x.enlace}\n\nSi ya lo has hecho o tienes cualquier dificultad, dímelo y lo miramos.\n\nMuchas gracias.\nUn saludo.`;
  if (nivel === 2) return `Buenos días.\n\nTe escribo de nuevo porque, según nuestros registros, sigue pendiente la cuota de natación de ${meses} de ${pila(x.nombre)}.\n\nYa te habíamos enviado un aviso, pero de momento no tenemos constancia del pago ni hemos recibido respuesta.\n\nTe agradecería que pudieras regularizarlo en los próximos 7 días o, si hay alguna dificultad, que te pusieras en contacto conmigo para buscar una solución.\n\nComo estamos organizando los grupos y las plazas de natación, necesitamos mantener las cuotas al día.\n\nSi ya lo has pagado, házmelo saber para comprobarlo con Administración.${pago}\n${x.enlace}\n\nMuchas gracias.\nUn saludo.`;
  return `Buenos días.\n\nTe escribo de nuevo porque, según nuestros registros, siguen pendientes las cuotas de natación de ${meses} de ${pila(x.nombre)}.\n\nComo ya te hemos enviado avisos y todavía no hemos recibido respuesta, necesitamos regularizar esta situación.\n\nEntendemos que puede haber circunstancias particulares que lo hayan impedido. En ese caso, te agradecería que me lo contaras para valorar cómo solucionarlo.\n\nTe agradeceríamos que regularizaras los pagos pendientes, o contactaras conmigo, en los próximos 7 días. De no recibir respuesta, tendremos que revisar la continuidad de la plaza, ya que no podemos mantener indefinidamente plazas reservadas con mensualidades pendientes.\n\nSi ya has hecho algún pago, comunícamelo para que podamos comprobarlo.${pago}\n${x.enlace}\n\nGracias por tu comprensión.\nUn saludo.`;
}
const NIVEL_TXT = ["", "Mensaje 1 · recordatorio amistoso", "Mensaje 2 · con plazo de 7 días", "Mensaje 3 · último aviso antes de revisar la plaza"];
const TIPO_TXT: Record<string, string> = { baja_medica: "Baja médica", ausencia: "Ausencia temporal", exencion: "Exención", rebaja: "Rebaja", transferencia: "Transferencia", otra: "Otra" };

function bloque(titulo: string, sub: string, items: string[]) {
  if (!items.length) return "";
  return `<tr><td style="padding:18px 24px 4px 24px"><p style="margin:0;font-size:16px;font-weight:700;color:#26374B">${escH(titulo)} · ${items.length}</p>${sub ? `<p style="margin:2px 0 0;color:#71717a;font-size:13px">${escH(sub)}</p>` : ""}</td></tr>` + items.join("");
}
function persona(nombre: string, linea: string, msg: string | null, tel: string | null, extra = "") {
  const wa = msg && telWa(tel) ? `https://wa.me/${telWa(tel)}?text=${encodeURIComponent(msg)}` : "";
  return `<tr><td style="padding:8px 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e4e4e7;border-radius:10px"><tr><td style="padding:10px 12px">
    <p style="margin:0;font-size:15px;color:#18181b"><b>${escH(nombre)}</b>${tel ? ` · <span style="color:#71717a">${escH(tel)}</span>` : ""}</p>
    <p style="margin:3px 0 0;font-size:13.5px;color:#3f3f46;line-height:1.5">${linea}</p>${extra}
    ${msg ? `<details style="margin-top:6px"><summary style="cursor:pointer;color:#2F6FA8;font-size:13px">Ver el mensaje</summary><pre style="white-space:pre-wrap;font-family:inherit;font-size:13px;color:#3f3f46;background:#F1EADC;border-radius:8px;padding:10px;margin:6px 0 0">${escH(msg)}</pre></details>` : ""}
    ${wa ? `<p style="margin:8px 0 0"><a href="${escH(wa)}" style="display:inline-block;background:#25D366;color:#fff;text-decoration:none;font-weight:700;font-size:13px;padding:7px 12px;border-radius:8px">Mandar por WhatsApp</a></p>` : ""}
  </td></tr></table></td></tr>`;
}
function marco(titulo: string, intro: string, cuerpo: string) {
  return `<!doctype html><html lang="es"><body style="margin:0;background-color:#f4f4f5;padding:24px 0;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#18181b">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5"><tr><td align="center">
    <table role="presentation" width="640" cellpadding="0" cellspacing="0" style="max-width:640px;width:100%;background-color:#ffffff;border:1px solid #e4e4e7;border-radius:14px;overflow:hidden">
      <tr><td bgcolor="#26374B" style="background-color:#26374B;color:#ffffff;padding:20px 24px;font-size:18px;font-weight:700">${escH(titulo)}</td></tr>
      <tr><td style="padding:18px 24px 0 24px"><p style="margin:0;color:#3f3f46;line-height:1.6">${intro}</p></td></tr>
      ${cuerpo}
      <tr><td style="padding:18px 24px 22px 24px"><p style="margin:0;color:#71717a;font-size:12.5px;line-height:1.5">Todo esto se ve también en el portal: Natación → Cuotas y cobros. Para pausar una cuota o apuntar una baja, abre la fila del nadador.</p></td></tr>
    </table></td></tr></table></body></html>`;
}

async function resumenSemanal(cuerpo: Record<string, unknown>) {
  const r = await rest("rpc/natacion_resumen_semanal", { method: "POST", body: "{}" });
  if (!r.ok) return json({ error: "base", detalle: r.datos }, 500);
  const d = r.datos ?? {};
  const rev = (d.revisar ?? []).map((v: any) => persona(v.nombre,
    `${escH(TIPO_TXT[v.tipo] ?? v.tipo)}: ${escH(v.motivo)}<br>${v.sin_cobro ? `Sin cobrar${v.cobro_hasta ? ` hasta ${escH(mesLargo(String(v.cobro_hasta).slice(0, 7)))}` : " hasta nuevo aviso"}. ` : ""}` +
    `${v.revisar_el ? `<b>Revisar el ${escH(String(v.revisar_el).split("-").reverse().join("/"))}</b>. ` : ""}${v.mas_de_2_meses ? "<b style=\"color:#B23B3B\">Lleva más de 2 meses de baja: decidir si se mantiene la plaza.</b> " : ""}${v.guarda_plaza ? "Plaza guardada." : "Plaza libre."}`, null, null));
  const imp = (d.impagos ?? []).map((x: any) => { const m = msgImpago(x, x.nivel, "este mes", false);
    return persona(x.nombre, `Cobro rechazado en Stripe (${escH(eur(Math.round(Number(x.importe) * 100)))} ${x.periodicidad === "trimestral" ? "al trimestre" : "al mes"}). Toca: <b>${escH(NIVEL_TXT[x.nivel])}</b>.`, m, x.tel); });
  const rec = (d.recibos ?? []).filter((x: any) => !x.transferencia).map((x: any) => { const meses = listaMeses(x.meses), m = msgImpago(x, x.nivel, meses, false);
    return persona(x.nombre, `Debe ${escH(meses)} (${escH(eur(Math.round(Number(x.total) * 100)))}). Toca: <b>${escH(NIVEL_TXT[x.nivel])}</b>.`, m, x.tel); });
  const tra = (d.recibos ?? []).filter((x: any) => x.transferencia).map((x: any) => { const meses = listaMeses(x.meses), m = msgImpago(x, x.nivel, meses, true);
    return persona(x.nombre, `Paga por transferencia: sin justificante de ${escH(meses)} (${escH(eur(Math.round(Number(x.total) * 100)))}). Si ya lo mandó, márcalo con «Ha pagado».`, m, x.tel); });
  const sin = (d.sin_activar ?? []).map((x: any) => persona(x.nombre,
    `Enlace sin activar desde el ${escH(String(x.creado).split("-").reverse().join("/"))} (${escH(eur(Math.round(Number(x.importe) * 100)))} ${x.periodicidad === "trimestral" ? "al trimestre" : "al mes"}).`, msgActivar(x), x.tel));
  // 546 · Han dejado de venir (plaza activa, 0 clases en 3 semanas, o plaza sin listas nunca).
  const dej = (d.dejaron ?? []).map((x: any) => persona(x.nombre,
    `Plaza: ${escH(x.horario)}. ` + (x.sin_listas ? "En ese horario <b>nunca se le ha pasado lista</b> (¿ficha duplicada o plaza olvidada?)."
      : `${x.ultima ? `Último día que vino: <b>${escH(String(x.ultima).split("-").reverse().join("/"))}</b>` : "<b>No ha venido ningún día con lista</b>"}; en las últimas 3 semanas, 0 de ${escH(x.listas21)} clases.`) +
    ` ${x.cuota ? "Tiene cuota." : "Sin cuota."} ¿Sigue o se le da de baja y se libera la plaza?`, null, x.tel));
  // 549 · Con plaza y sin cobro (cuota en la ficha, pero nadie creó el enlace).
  const sco = (d.sin_cobro ?? []).map((x: any) => persona(x.nombre,
    `${escH(x.tipo ?? "")} · ${escH(x.horario)}. Con plaza desde el ${escH(String(x.alta).split("-").reverse().join("/"))} y cuota de ${escH(eur(Math.round(Number(x.cuota_ficha) * 100)))} en la ficha, pero <b>sin enlace de pago</b>: no se le está cobrando.`,
    null, x.tel, `<p style="margin:8px 0 0"><a href="${escH(x.enlace)}" style="display:inline-block;background:#26374B;color:#fff;text-decoration:none;font-weight:700;font-size:13px;padding:7px 12px;border-radius:8px">Crear su enlace de pago</a></p>`));
  const total = rev.length + imp.length + rec.length + tra.length + sin.length + dej.length + sco.length;
  const hoy = String(d.hoy ?? "");
  const intro = total
    ? `Buenos días. Esto es lo que hay que revisar esta semana en natación (${total}). Cada caso lleva el mensaje que toca según el criterio acordado (día 8, 15 y 25) y un botón para mandarlo por WhatsApp.`
    : "Buenos días. Esta semana no hay nada pendiente en natación: ni bajas que revisar, ni impagos, ni enlaces sin activar, ni plazas de gente que ya no viene. 🎉";
  const html = marco("Natación · lo que hay que revisar esta semana", intro,
    bloque("Bajas y situaciones que revisar", "Baja médica: revisar cada 4 semanas; si pasa de 2 meses y hay lista de espera, decidir la plaza.", rev) +
    bloque("Cobros rechazados", "", imp) + bloque("Recibos sin pagar", "", rec) + bloque("Transferencias sin justificante", "", tra) +
    bloque("Con plaza y sin cobro", "Tienen plaza y cuota en la ficha, pero nadie les ha creado el enlace de pago.", sco) +
    bloque("Enlaces sin activar", "Aquí no se habla de impagos: solo hay que terminar el trámite.", sin) +
    bloque("Han dejado de venir", "Tienen plaza pero no vienen. Si no siguen, darles de baja libera la plaza.", dej));
  const texto = `Natación · lo que hay que revisar esta semana (${hoy}): ${rev.length} situaciones, ${imp.length} cobros rechazados, ${rec.length} recibos sin pagar, ${tra.length} transferencias sin justificante, ${sco.length} con plaza y sin cobro, ${sin.length} enlaces sin activar, ${dej.length} han dejado de venir. Detalle en Natación → Cuotas y cobros.`;
  const c = { html, texto, asunto: `Natación · revisar esta semana${total ? ` (${total})` : ": todo al día"}` };
  const a = String(cuerpo.a ?? "").trim().toLowerCase();
  const destinos = a ? [a] : DESTINOS_RESUMEN;
  if (cuerpo.simular === true) return json({ ok: true, semanal: true, simular: true, destinos, cuenta: { revisar: rev.length, impagos: imp.length, recibos: rec.length, transferencias: tra.length, sin_activar: sin.length, dejaron: dej.length, sin_cobro: sco.length } });
  const res: Record<string, boolean> = {};
  for (const x of destinos) res[x] = await enviar(x, c);
  console.log("[natacion-cobro-aviso] semanal", hoy, JSON.stringify(res));
  return json({ ok: true, semanal: true, enviado: res, cuenta: { revisar: rev.length, impagos: imp.length, recibos: rec.length, transferencias: tra.length, sin_activar: sin.length, dejaron: dej.length, sin_cobro: sco.length } });
}

// ============================================================
// MIG 554 · PAUSAS CON SEGUIMIENTO ({ pausas: true }, cada día a las 9:00)
// Aviso interno a Adriana (Mario, 2-dic): una semana antes de la vuelta prevista
// de un nadador en pausa y el mismo día (si sigue abierta). Con el mensaje para
// preguntar a la familia si vuelve y lo que hay que hacer en cada caso.
// { pausas: true, a: "correo" } → solo a ese correo y sin marcar; { simular: true } → solo cuenta.
// ============================================================
const DESTINOS_PAUSAS = ["garsaladri@gmail.com"];
function msgVuelta(x: any) {
  const quien = pila(x.nombre);
  const cuando = String(x.revisar_el).split("-").reverse().slice(0, 2).join("/");
  return `Buenos días.\n\nTe escribo porque ${quien} tenía prevista su vuelta a natación hacia el ${cuando}. ¿Qué tal está? ¿Tiene intención de volver?\n\nSi vuelve, nos dices desde qué día y le reactivamos su plaza${x.franjas ? ` (${x.franjas})` : ""} y la cuota. Si necesita más tiempo o no va a continuar, dínoslo también y lo dejamos organizado.\n\nMuchas gracias.\nUn saludo.`;
}
async function pausas(cuerpo: Record<string, unknown>) {
  const r = await rest("rpc/natacion_pausas_por_avisar", { method: "POST", body: "{}" });
  if (!r.ok) return json({ error: "base", detalle: r.datos }, 500);
  const L: any[] = Array.isArray(r.datos) ? r.datos : [];
  if (cuerpo.simular === true || !L.length) return json({ ok: true, pausas: true, cuenta: L.length, lista: L.map((x) => `${x.nombre} · ${x.cual} · ${x.revisar_el}`) });
  const fecha = (d: string) => String(d).split("-").reverse().join("/");
  const linea = (x: any) =>
    `${escH(TIPO_TXT[x.tipo] ?? x.tipo)}: ${escH(x.motivo)}<br>` +
    `<b>Vuelta prevista: ${escH(fecha(x.revisar_el))}</b>${x.cual === "dia" ? ' <b style="color:#B23B3B">(ya ha llegado)</b>' : ""}. ` +
    `${x.sin_cobro ? "Cobro en pausa. " : ""}${x.guarda_plaza ? `Plaza guardada${x.franjas ? `: ${escH(x.franjas)}` : ""}.` : "Plaza libre."}` +
    `${x.seguimiento === "sin_respuesta" ? ' <b style="color:#B23B3B">Ya se le preguntó y no contestó.</b>' : ""}` +
    `${x.contacto ? `<br>Contacto: ${escH(capital(x.contacto))}` : ""}${x.email ? ` · ${escH(x.email)}` : ""}`;
  const dia = L.filter((x) => x.cual === "dia"), prev = L.filter((x) => x.cual !== "dia");
  const items = (G: any[]) => G.map((x) => persona(capital(x.nombre), linea(x), msgVuelta(x), x.telefono));
  const cuerpoHtml =
    bloque("Ya les tocaba volver", "Pregunta a la familia o al nadador si vuelve.", items(dia)) +
    bloque("Vuelven la semana que viene", "Buen momento para preguntar si tienen intención de volver.", items(prev)) +
    `<tr><td style="padding:16px 24px 0 24px"><p style="margin:0 0 6px;font-weight:700;color:#26374B">Qué hacer según lo que contesten</p>
      <ul style="margin:0;padding-left:18px;color:#3f3f46;font-size:14px;line-height:1.6">
        <li><b>Vuelve:</b> en Natación → Cuotas y cobros, abre su fila y pulsa <b>«Vuelve: reanudar el cobro»</b>.</li>
        <li><b>No vuelve:</b> pulsa <b>«No vuelve: dar de baja»</b>. Se para el cobro y se libera su plaza para ofrecérsela a otra persona.</li>
        <li><b>No contesta:</b> pulsa <b>«Sin respuesta»</b>. Sigue en pausa, sin cobrar, y te lo vuelvo a recordar en una semana.</li>
        <li><b>Necesita más tiempo:</b> pulsa <b>«Revisar dentro de 4 semanas»</b>.</li>
      </ul>
      <p style="margin:8px 0 0;color:#71717a;font-size:13px">El cobro no se reanuda nunca solo: solo cuando pulses «Vuelve».</p></td></tr>`;
  const c = { html: marco("Natación · pausas que revisar", `Hay <b>${L.length}</b> nadador${L.length > 1 ? "es" : ""} en pausa con la vuelta cerca:`, cuerpoHtml),
    texto: `Natación · pausas que revisar: ${L.map((x) => `${capital(x.nombre)} (vuelta prevista ${fecha(x.revisar_el)})`).join("; ")}. Detalle en Natación → Cuotas y cobros.`,
    asunto: `Natación · ${L.length === 1 ? `${capital(L[0].nombre)}: se acerca su vuelta` : `${L.length} pausas con la vuelta cerca`}` };
  const a = String(cuerpo.a ?? "").trim().toLowerCase();
  const destinos = a ? [a] : DESTINOS_PAUSAS;
  const res: Record<string, boolean> = {};
  for (const x of destinos) res[x] = await enviar(x, c);
  if (!a && Object.values(res).some(Boolean)) {
    if (dia.length) await rest("rpc/natacion_pausas_marcar", { method: "POST", body: JSON.stringify({ p_ids: dia.map((x) => x.id), p_cual: "dia" }) });
    if (prev.length) await rest("rpc/natacion_pausas_marcar", { method: "POST", body: JSON.stringify({ p_ids: prev.map((x) => x.id), p_cual: "previo" }) });
  }
  console.log("[natacion-cobro-aviso] pausas", JSON.stringify(res), L.length);
  return json({ ok: true, pausas: true, enviado: res, cuenta: L.length });
}

// Día 19: a Andrés, qué saldrá el 21 (simulación) + un ejemplo de cada correo.
async function pre21(cuerpo: Record<string, unknown>) {
  const sim = await (await aviso21({ aviso21: true, simular: true })).json();
  const act = (sim.activas ?? []).filter((x: any) => x.se_enviaria);
  const pen = (sim.pendientes ?? []).filter((x: any) => x.se_enviaria);
  const fuera = (sim.activas ?? []).filter((x: any) => x.error);
  const dia5 = String(sim.dia5 ?? "");
  const [, m5] = dia5.split("-").map(Number);
  const li = (t: string) => `<li style="margin:2px 0">${t}</li>`;
  const cuerpoHtml = `<tr><td style="padding:12px 24px">
    <p style="margin:0 0 6px;font-weight:700;color:#26374B">Aviso de cobro del 5 de ${escH(MESES[(m5 || 1) - 1])} · ${act.length}</p>
    <ul style="margin:0 0 12px;padding-left:18px;color:#3f3f46;font-size:14px">${act.map((x: any) => li(`${escH(x.nadador)} · <b>${escH(eur(Number(x.importe)))}</b>`)).join("") || li("Nadie")}</ul>
    <p style="margin:0 0 6px;font-weight:700;color:#26374B">«Falta activar la cuota» · ${pen.length}</p>
    <ul style="margin:0 0 12px;padding-left:18px;color:#3f3f46;font-size:14px">${pen.map((x: any) => li(escH(x.nadador))).join("") || li("Nadie")}</ul>
    ${fuera.length ? `<p style="margin:0 0 6px;font-weight:700;color:#B23B3B">No les llegará por un problema · ${fuera.length}</p><ul style="margin:0 0 12px;padding-left:18px;color:#3f3f46;font-size:14px">${fuera.map((x: any) => li(`${escH(x.nadador)}: ${escH(x.error)}`)).join("")}</ul>` : ""}
    <p style="margin:8px 0 0;color:#3f3f46;font-size:14px;line-height:1.6">Te llegan aparte <b>un ejemplo de cada correo</b> tal como lo verán. Si algún importe no cuadra, corrígelo antes del día 21 a las 9:00 (o dímelo y lo cambio).</p>
  </td></tr>`;
  const c = { html: marco("Natación · revisa el correo del día 21", `El <b>día 21 a las 9:00</b> saldrán estos correos a las familias de natación:`, cuerpoHtml),
    texto: `El día 21 saldrán ${act.length} avisos de cobro y ${pen.length} «falta activar». Revisa los importes.`,
    asunto: `Natación · el día 21 salen ${act.length + pen.length} correos: revisa los importes` };
  const a = String(cuerpo.a ?? "").trim().toLowerCase() || RESPUESTAS;
  const ok = await enviar(a, c);
  const ej = await (await aviso21({ aviso21: true, prueba: true, a })).json();
  return json({ ok, pre21: true, a, activas: act.length, pendientes: pen.length, ejemplos: ej });
}

async function enviar(a: string, c: { html: string; texto: string; asunto: string }) {
  const r = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: { name: REMITENTE_NOMBRE, email: REMITENTE_EMAIL },
      to: [{ email: a }], replyTo: { name: REMITENTE_NOMBRE, email: RESPUESTAS },
      subject: c.asunto, htmlContent: c.html, textContent: c.texto,
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) console.error("[natacion-cobro-aviso] Brevo:", r.status, await r.text().catch(() => ""));
  return r.ok;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "metodo" }, 405);
  if (!SUPABASE_URL || !SERVICE_KEY || !STRIPE_KEY || !CRON_SECRET || !BREVO_API_KEY) return json({ error: "config" }, 503);
  const sec = (req.headers.get("x-cron-secret") ?? "").trim();
  if (!sec || !iguales(sec, CRON_SECRET)) return json({ error: "secreto" }, 401);
  let cuerpo: Record<string, unknown> = {};
  try { cuerpo = await req.json(); } catch { /* vacío */ }
  // --- 537 · correo del día 21 ---
  if (cuerpo.aviso21 === true) return await aviso21(cuerpo);
  // --- 544 · resumen de los lunes y aviso previo al 21 ---
  if (cuerpo.semanal === true) return await resumenSemanal(cuerpo);
  if (cuerpo.pre21 === true) return await pre21(cuerpo);
  // --- 554 · pausas con la vuelta cerca (aviso interno) ---
  if (cuerpo.pausas === true) return await pausas(cuerpo);
  const prueba = cuerpo.prueba === true;
  // --- 431 · ejemplo del correo «mes a mes» ---
  if (cuerpo.prueba_mes === true) {
    const a = String(cuerpo.a ?? "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a)) return json({ error: "falta 'a'" }, 400);
    const ok = await enviar(a, correoMes({ nadador: "Nombre del nadador", concepto: "Cuota de natación máster · noviembre 2026",
      importe: 4500, vence: "2026-11-05", enlace: "https://atletismoapolana.com/pagar/?t=ejemplo", recordatorio: false }));
    return json({ ok, prueba_mes: true, a });
  }
  // --- 542 · ejemplo del correo de transferencia ---
  if (cuerpo.prueba_transf === true) {
    const a = String(cuerpo.a ?? "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a)) return json({ error: "falta 'a'" }, 400);
    const ok = await enviar(a, correoTransf({ nadador: "Nombre del nadador", conceptoBanco: "APELLIDOS NOMBRE - DICIEMBRE 2026",
      concepto: "Cuota de escuela de natación · diciembre 2026", importe: 3500, vence: "2026-12-05",
      enlace: "https://atletismoapolana.com/pagar/?t=ejemplo", recordatorio: false }));
    return json({ ok, prueba_transf: true, a });
  }
  const destinoPrueba = String(cuerpo.a ?? "").trim().toLowerCase();
  if (prueba && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(destinoPrueba)) return json({ error: "falta 'a' (correo de prueba)" }, 400);

  const rA = await rest("cuotas_entreno?select=id,nombre,apellidos,email,periodicidad,metodo,fin,stripe_subscription_id,aviso_cobro_para" +
    "&origen=eq.natacion&stripe_subscription_id=not.is.null&suscripcion_estado=in.(activa,en_camino)");
  const cuotas: any[] = Array.isArray(rA.datos) ? rA.datos : [];
  const hoy = ymdMadrid(Math.floor(Date.now() / 1000));
  const salida: any[] = [];

  for (const q of cuotas) {
    const nadador = capital(`${q.nombre ?? ""} ${q.apellidos ?? ""}`.trim());
    const s = await sub(q.stripe_subscription_id);
    if (!s || ["canceled", "incomplete_expired"].includes(String(s.status))) { salida.push({ nadador, nada: "sin suscripción viva" }); continue; }
    const prox = proximoDe(s);
    if (!(prox > 0)) { salida.push({ nadador, nada: "sin próximo cobro" }); continue; }
    if (Number(s.cancel_at) > 0 && Number(s.cancel_at) <= prox) { salida.push({ nadador, nada: "se para antes del próximo cobro" }); continue; }
    if (enPausa(s, prox)) { salida.push({ nadador, nada: "cuota en pausa" }); continue; }
    const fecha = ymdMadrid(prox);
    const faltan = diasEntre(hoy, fecha);
    const importe = Number(s.items?.data?.[0]?.price?.unit_amount ?? 0);
    const datos = { nadador, fecha, importe, periodo: periodo(fecha, q.periodicidad), concepto: "", tarjeta: q.metodo === "tarjeta",
      fin: q.fin ? (() => { const [fy, fm, fd] = String(q.fin).split("-").map(Number); return `${fd} de ${MESES[fm - 1]} de ${fy}`; })() : null };
    if (prueba) {
      if (faltan < 1 || !(importe > 0)) continue;
      const ok = await enviar(destinoPrueba, correo(datos));
      return json({ ok, prueba: true, a: destinoPrueba, ejemplo: { ...datos, faltan } });
    }
    if (faltan < 1 || faltan > 3) { salida.push({ nadador, fecha, faltan, nada: "aún no toca" }); continue; }
    if (q.aviso_cobro_para === fecha) { salida.push({ nadador, fecha, nada: "ya avisado" }); continue; }
    if (!q.email || !(importe > 0)) { salida.push({ nadador, fecha, error: !q.email ? "sin correo" : "sin importe" }); continue; }
    const ok = await enviar(String(q.email), correo(datos));
    if (ok) await rest(`cuotas_entreno?id=eq.${encodeURIComponent(q.id)}`, {
      method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ aviso_cobro_para: fecha }),
    });
    salida.push({ nadador, fecha, enviado: ok });
  }
  if (prueba) return json({ ok: false, prueba: true, error: "no hay ninguna cuota con cobro futuro para el ejemplo" });

  // --- 431 · «MES A MES»: recibos del periodo + aviso con enlace + recordatorio ---
  const mes: any[] = [];
  const rG = await rest("rpc/natacion_recibos_generar", { method: "POST", body: "{}" });
  if (!rG.ok) console.error("[natacion-cobro-aviso] natacion_recibos_generar:", JSON.stringify(rG.datos));
  const rM = await rest("pagos?select=id,concepto,importe,fecha_vencimiento,token_pago,aviso_pago_en,recordatorio_pago_en,cuota_entreno_id," +
    "cuotas_entreno(nombre,apellidos,email,metodo,suscripcion_estado,transferencia)&cuota_entreno_id=not.is.null&estado=neq.pagado&anulado=is.false&token_pago=not.is.null");
  for (const p of (Array.isArray(rM.datos) ? rM.datos : [])) {
    const q = p.cuotas_entreno;
    if (!q || q.metodo !== "mes_a_mes" || q.suscripcion_estado === "cancelada" || !p.fecha_vencimiento) continue;
    const nadador = capital(`${q.nombre ?? ""} ${q.apellidos ?? ""}`.trim());
    const faltan = diasEntre(hoy, String(p.fecha_vencimiento));
    const enlace = `https://atletismoapolana.com/pagar/?t=${p.token_pago}`;
    let tipo: "aviso" | "recordatorio" | null = null;
    if (!p.aviso_pago_en && faltan <= 4) tipo = "aviso";
    else if (p.aviso_pago_en && !p.recordatorio_pago_en && faltan <= -3) tipo = "recordatorio";
    if (!tipo) continue;
    if (!q.email) { mes.push({ nadador, error: "sin correo" }); continue; }
    const base = { nadador, concepto: p.concepto, importe: Math.round(Number(p.importe) * 100),
      vence: String(p.fecha_vencimiento), enlace, recordatorio: tipo === "recordatorio" };
    // 542 · Concepto para el banco: «APELLIDOS NOMBRE - MES» (lo pidió Mario).
    const conceptoBanco = `${q.apellidos ?? ""} ${q.nombre ?? ""}`.trim().toUpperCase() + " - " + String(p.concepto).split(" · ").slice(-1)[0].toUpperCase();
    const ok = await enviar(String(q.email), q.transferencia ? correoTransf({ ...base, conceptoBanco }) : correoMes(base));
    if (ok) await rest(`pagos?id=eq.${p.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" },
      body: JSON.stringify(tipo === "aviso" ? { aviso_pago_en: new Date().toISOString() } : { recordatorio_pago_en: new Date().toISOString() }) });
    mes.push({ nadador, concepto: p.concepto, tipo, transferencia: !!q.transferencia, enviado: ok });
  }
  if (mes.length) salida.push({ mes_a_mes: mes });
  console.log("[natacion-cobro-aviso]", hoy, JSON.stringify(salida));
  return json({ ok: true, hoy, cuotas: salida });
});
