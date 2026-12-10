// ============================================================
// correo-codigo · código de 6 cifras para comprobar que un correo es de quien
// lo escribe (plan maestro B1.1, D5). Pública (verify_jwt = false).
// ------------------------------------------------------------
//   POST { accion: "enviar", email }            → manda el código por correo
//   POST { accion: "comprobar", email, codigo } → { ok: true } si es correcto;
//        queda verificado 30 min y la función que crea la cuenta lo gasta
//        con correo_codigo_usar() (mig 568).
// «enviar» contesta SIEMPRE { ok: true } (no delata si el correo existe ni si
// se ha pasado del límite). Freno por origen con alta_ritmo, como socio-cuenta.
// El código no se guarda nunca: solo su huella, en correo_codigos.
// ============================================================

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
const SAL = Deno.env.get("ACCESO_SAL") ?? "apolana-acceso";
const BREVO_API_KEY = (Deno.env.get("BREVO_API_KEY") ?? "").trim();
const REMITENTE_EMAIL = (Deno.env.get("CORREO_REMITENTE") ?? "info@atletismoapolana.com").trim();
const REMITENTE_NOMBRE = (Deno.env.get("CORREO_REMITENTE_NOMBRE") ?? "Club Atletismo Apolana").trim();

function cors(origen: string | null): Record<string, string> {
  const permitidos = (Deno.env.get("PAGOS_ORIGENES") ?? Deno.env.get("CORREO_ORIGENES") ?? "")
    .split(",").map((s) => s.trim()).filter(Boolean);
  const valor = permitidos.length ? (origen && permitidos.includes(origen) ? origen : permitidos[0]) : (origen ?? "*");
  return {
    "Access-Control-Allow-Origin": valor,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
function responder(cuerpo: unknown, estado: number, origen: string | null): Response {
  return new Response(JSON.stringify(cuerpo), { status: estado, headers: { ...cors(origen), "Content-Type": "application/json; charset=utf-8" } });
}
async function rpc(nombre: string, cuerpo: unknown) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${nombre}`, {
    method: "POST",
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo),
  });
  const t = await r.text();
  try { return t ? JSON.parse(t) : null; } catch { return t; }
}
async function resumen(texto: string): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(SAL + "·" + texto));
  return Array.from(new Uint8Array(h)).slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function ipDelCliente(req: Request): string {
  const cf = (req.headers.get("cf-connecting-ip") ?? "").trim();
  if (cf) return cf;
  return ((req.headers.get("x-forwarded-for") ?? "").split(",").pop() ?? "").trim();
}

function correoHtml(codigo: string): string {
  return `<div style="margin:0;background:#f4f2ee;padding:24px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#2b3138">
  <div style="max-width:480px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #e6e1d6">
    <div style="background:#22496d;color:#fff;padding:18px 24px;font-size:17px;font-weight:700">Club Atletismo Apolana</div>
    <div style="padding:24px">
      <p style="margin:0 0 10px;font-size:16px;font-weight:600">Tu código para continuar</p>
      <p style="margin:0 0 18px;color:#5b6570;line-height:1.5">Escríbelo en el formulario para confirmar que este correo es tuyo:</p>
      <p style="margin:0 0 18px;font-size:34px;letter-spacing:8px;font-weight:700;color:#22496d;font-family:ui-monospace,Menlo,monospace">${codigo}</p>
      <p style="margin:0;color:#7a828a;font-size:13px;line-height:1.5">Caduca en 15 minutos. Si no estás apuntándote en la web del club, ignora este correo: no se ha creado nada.</p>
    </div>
  </div>
</div>`;
}

Deno.serve(async (req: Request): Promise<Response> => {
  const origen = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origen) });
  if (req.method !== "POST") return responder({ error: "metodo" }, 405, origen);
  if (!SUPABASE_URL || !SERVICE_KEY) return responder({ error: "config" }, 503, origen);

  let b: Record<string, unknown> = {};
  try { b = await req.json(); } catch { /* vacío */ }
  const accion = String(b.accion ?? "");
  const email = String(b.email ?? "").trim().toLowerCase().slice(0, 160);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return responder({ ok: false, error: "correo", mensaje: "Ese correo no parece válido." }, 400, origen);

  const dedonde = await resumen(ipDelCliente(req) || "sin-origen");
  const ritmo = await rpc("alta_ritmo", { p_tipo: "correo-codigo-" + (accion === "comprobar" ? "c" : "e"), p_origen: dedonde, p_max: accion === "comprobar" ? 40 : 15 });
  if (ritmo !== true) return responder({ ok: false, error: "ritmo", mensaje: "Demasiados intentos desde aquí. Prueba de nuevo dentro de un rato." }, 429, origen);

  if (accion === "enviar") {
    const codigo = await rpc("correo_codigo_nuevo", { p_email: email });
    if (typeof codigo === "string" && /^\d{6}$/.test(codigo) && BREVO_API_KEY) {
      try {
        const r = await fetch("https://api.brevo.com/v3/smtp/email", {
          method: "POST",
          headers: { "api-key": BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({
            sender: { email: REMITENTE_EMAIL, name: REMITENTE_NOMBRE },
            to: [{ email }],
            subject: `${codigo} es tu código · Club Apolana`,
            htmlContent: correoHtml(codigo),
            textContent: `Tu código para continuar en la web del Club Atletismo Apolana: ${codigo}\nCaduca en 15 minutos. Si no estás apuntándote, ignora este correo.`,
          }),
          signal: AbortSignal.timeout(15000),
        });
        if (!r.ok) console.error("[correo-codigo] Brevo:", r.status, await r.text().catch(() => ""));
      } catch (e) { console.error("[correo-codigo] envío:", e); }
    }
    return responder({ ok: true }, 200, origen);
  }

  if (accion === "comprobar") {
    const bien = await rpc("correo_codigo_comprobar", { p_email: email, p_codigo: String(b.codigo ?? "").slice(0, 12) });
    return bien === true
      ? responder({ ok: true }, 200, origen)
      : responder({ ok: false, error: "codigo", mensaje: "El código no es correcto o ha caducado. Revísalo o pide otro." }, 200, origen);
  }

  return responder({ ok: false, error: "accion" }, 400, origen);
});
