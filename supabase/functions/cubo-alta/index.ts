// ============================================================
// cubo-alta · alta + cuenta de quien entrena en El Cubo
// ------------------------------------------------------------
// QUÉ HACE, EN CRISTIANO
//   El formulario público manda los datos + un correo y una contraseña.
//   Aquí se crea la CUENTA (para que pueda entrar), su PERFIL con el
//   papel `cubo-atleta`, su FICHA (tipo «cubo») en el grupo del turno
//   elegido, y se deja registrada el alta. No se cobra nada: el pago
//   (suscripción mensual) va aparte, del 21 en adelante.
//
//   El PERFIL lo crea solo el trigger `on_auth_user_created` al nacer la
//   cuenta. Ese trigger mira `invitaciones_equipo` por correo: por eso,
//   ANTES de crear la cuenta, dejamos una invitación con rol `cubo-atleta`
//   y el nombre de verdad, y el perfil nace ya correcto (sin carreras).
//
//   El precio lo calcula el servidor a partir de escuela/socio + días,
//   nunca el navegador. Sale de la tabla `tarifas` vía la función SQL
//   `cubo_precio(p_dias, p_reducido)` (mig 340): UNA sola fuente para la
//   web, el formulario, esta función y el portal. El aforo, igual:
//   `cubo_turno_lleno(p_horario)`.
//
//   Si el correo YA tiene cuenta, no se rompe: se le añade el papel del
//   Cubo y entra con su contraseña de siempre.
//
// CLAVES (variables de entorno de Supabase; aquí no hay ninguna)
//     SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY  (las pone Supabase)
//
// Se despliega SIN comprobar el JWT (quien se apunta no tiene sesión):
//     supabase functions deploy cubo-alta --no-verify-jwt
// ============================================================

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY =
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
  Deno.env.get("SUPABASE_SECRET_KEY") ?? "";

// Correo de confirmación (Brevo). Mismas variables que el resto de correos
// del club (correo-alta, cubo-cobro-aviso…): remitente y clave se ponen en
// los secretos de Supabase. Si falta la clave, no se manda y el alta sigue.
const BREVO_API_KEY = Deno.env.get("BREVO_API_KEY") ?? "";
const CORREO_REMITENTE = Deno.env.get("CORREO_REMITENTE") ?? "andres.apolana@gmail.com";
const CORREO_REMITENTE_NOMBRE = Deno.env.get("CORREO_REMITENTE_NOMBRE") ?? "Club Atletismo Apolana";
const CORREO_URL_BASE = (Deno.env.get("CORREO_URL_BASE") ?? "https://atletismoapolana.com").replace(/\/+$/, "");

const SLOT_A_GRUPO: Record<string, string> = {
  "lx-1730": "El Cubo · L y X 17:30",
  "mj-1730": "El Cubo · M y J 17:30",
  "lx-1845": "El Cubo · L y X 18:45",
};

// Webs que pueden llamar aquí desde un navegador. Lista FIJA en el código
// (nunca se refleja "*"): mismo criterio que las funciones acceso-*. Están el
// dominio actual (GitHub Pages), el dominio nuevo y el servidor local de
// pruebas. Si algún día se sirve la web desde otro dominio, se añade aquí.
const ORIGENES_OK = [
  "https://atletismoapolana.com",
  "https://www.atletismoapolana.com",
  "https://escuelaapolana.github.io",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
];
function cors(origen: string | null): Record<string, string> {
  // Solo se refleja el origen si está en la lista; si no, cae al primero (un
  // dominio del club), nunca "*".
  const valor = origen && ORIGENES_OK.includes(origen) ? origen : ORIGENES_OK[0];
  return {
    "Access-Control-Allow-Origin": valor,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
function responder(cuerpo: unknown, estado: number, origen: string | null): Response {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { ...cors(origen), "Content-Type": "application/json; charset=utf-8" },
  });
}

type Opciones = Omit<RequestInit, "headers"> & { headers?: Record<string, string> };
async function rest(ruta: string, opciones: Opciones = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${ruta}`, {
    ...opciones,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      ...(opciones.headers ?? {}),
    },
  });
  const t = await r.text();
  let d: unknown = null;
  try { d = t ? JSON.parse(t) : null; } catch { d = t; }
  return { ok: r.ok, estado: r.status, datos: d };
}

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
function corta(v: unknown, n: number) { return String(v ?? "").trim().slice(0, n); }

// ---- Correo de confirmación al que se apunta ----
function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
}

type DatosCorreo = {
  email: string; nombre: string; grupoNombre: string; horario: string;
  dias: number; precio: number; lista: boolean;
};

function correoConfirmaHtml(d: DatosCorreo): string {
  const cuerpo = d.lista
    ? `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#40484F">El turno <b>${esc(d.grupoNombre)}</b> está completo ahora mismo, así que quedas en <b>lista de espera</b>. Te escribimos en cuanto se abra una plaza — no se te cobra nada hasta entonces.</p>`
    : `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:2px 0 16px">
         <tr><td style="padding:7px 0;color:#6E6656;font-size:13px;width:120px">Tu grupo</td><td style="padding:7px 0;color:#26374B;font-size:15px;font-weight:600">${esc(d.grupoNombre)}</td></tr>
         <tr><td style="padding:7px 0;color:#6E6656;font-size:13px">Entrenas</td><td style="padding:7px 0;color:#26374B;font-size:15px;font-weight:600">${esc(d.horario || "—")}</td></tr>
         <tr><td style="padding:7px 0;color:#6E6656;font-size:13px">Cuota</td><td style="padding:7px 0;color:#26374B;font-size:15px;font-weight:600">${d.precio} €/mes (${d.dias} ${d.dias === 1 ? "día" : "días"})</td></tr>
       </table>
       <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#40484F">Ya tienes tu cuenta creada — entra en la app con tu correo. En breve te avisaremos para <b>activar el pago</b> de la cuota.</p>`;
  return `<!doctype html><html><body style="margin:0;background:#F1EADC;padding:24px 12px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
    <table role="presentation" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 12px 30px -18px rgba(38,55,75,.5)">
      <tr><td style="background:#26374B;padding:20px 28px"><span style="color:#fff;font-size:17px;font-weight:700;letter-spacing:.3px">EL CUBO · Club Atletismo Apolana</span></td></tr>
      <tr><td style="padding:26px 28px 30px">
        <p style="margin:0 0 6px;font-size:20px;font-weight:700;color:#26374B">${d.lista ? "Te hemos apuntado" : "¡Te has apuntado a El Cubo!"} ✅</p>
        <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#40484F">Hola <b>${esc(d.nombre)}</b>, ${d.lista ? "hemos recibido tu solicitud." : "hemos recibido tu alta. Estos son tus datos:"}</p>
        ${cuerpo}
        <a href="${CORREO_URL_BASE}/portal/" style="display:inline-block;background:#26374B;color:#fff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:11px">Entrar en la app</a>
        <p style="margin:22px 0 0;font-size:13px;color:#6E6656;line-height:1.6">¡Nos vemos en el entreno!<br>Club Atletismo Apolana</p>
      </td></tr>
    </table>
  </body></html>`;
}

async function enviarConfirmacion(d: DatosCorreo): Promise<void> {
  // Sin clave de Brevo, no se manda (y el alta no se entera): igual que el
  // resto de correos del club, es un extra que nunca bloquea ni rompe.
  if (!BREVO_API_KEY || !d.email) return;
  if (!(await acusePermitido(d.email))) { console.log("[cubo-alta] acuse: tope diario de ese correo"); return; }
  d = { ...d, nombre: sinEnlaces(d.nombre) };
  try {
    const asunto = d.lista ? "Lista de espera · El Cubo" : "Te has apuntado a El Cubo ✅";
    const r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": BREVO_API_KEY, "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: { name: CORREO_REMITENTE_NOMBRE, email: CORREO_REMITENTE },
        to: [{ email: d.email, name: d.nombre || undefined }],
        subject: asunto,
        htmlContent: correoConfirmaHtml(d),
      }),
    });
    if (!r.ok) console.error("Correo confirmación Cubo · Brevo:", r.status, await r.text().catch(() => ""));
  } catch (e) {
    console.error("Correo confirmación Cubo · error:", e);
  }
}

const PORTAL = Deno.env.get("ACCESO_REDIRECT_PORTAL") ?? "https://atletismoapolana.com/portal/";
// Verificación por enlace: si el correo ya es del club, la cuenta nace SIN
// contraseña y se manda un enlace mágico al correo real (nadie ocupa cuentas ajenas).
async function correoDelClub(email: string): Promise<boolean> {
  const r = await rest(`rpc/correo_ya_del_club`, { method: "POST", body: JSON.stringify({ p_email: email }) });
  return r.datos === true;
}
async function enviarEnlace(email: string): Promise<void> {
  try {
    await fetch(`${SUPABASE_URL}/auth/v1/otp`, {
      method: "POST",
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ email, should_create_user: false, options: { email_redirect_to: PORTAL }, redirect_to: PORTAL }),
    });
  } catch (e) { console.error("[cubo-alta] enlace:", e); }
}

// ---- Acuses (auditoría 1-nov) ----
// Como mucho 3 acuses al día al MISMO correo destinatario: sin esto, el
// formulario servía para mandar correos del club a cualquier dirección en
// bucle. Se cuenta en rate_limit_log (accion 'acuse:cubo-alta') con una huella
// del correo, no el correo en claro. Si la base no contesta, no se frena.
async function huellaCorreo(email: string): Promise<string> {
  const bytes = new TextEncoder().encode("acuse·" + email.trim().toLowerCase());
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash)).slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function acusePermitido(email: string): Promise<boolean> {
  try {
    const h = await huellaCorreo(email);
    const desde = new Date(Date.now() - 24 * 3600000).toISOString();
    const r = await rest(`rate_limit_log?select=id&accion=eq.${encodeURIComponent("acuse:cubo-alta")}&ip=eq.${h}&creado_en=gt.${encodeURIComponent(desde)}`);
    if ((Array.isArray(r.datos) ? r.datos.length : 0) >= 3) return false;
    await rest("rate_limit_log", { method: "POST", body: JSON.stringify({ ip: h, accion: "acuse:cubo-alta" }) });
    return true;
  } catch { return true; }
}
// Quita enlaces y dominios (http…, www…, algo.com) de un texto que escribe el
// público y que va DENTRO del acuse (nombre, entidad): así nadie mete su
// enlace en un correo que sale con la firma del club.
function sinEnlaces(t: string): string {
  return String(t ?? "")
    .replace(/(https?:\/\/|www\.)\S*/gi, " ")
    .replace(/\b[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,24}\b(\/\S*)?/gi, " ")
    .replace(/\s{2,}/g, " ").trim();
}

// IP real del que llama (auditoría 1-nov): la pone Cloudflare en
// cf-connecting-ip; si faltara, el ÚLTIMO salto de x-forwarded-for. El PRIMER
// valor de x-forwarded-for lo puede escribir el propio cliente y no frena nada.
function ipDelCliente(req: Request): string {
  const cf = (req.headers.get("cf-connecting-ip") ?? "").trim();
  if (cf) return cf;
  return ((req.headers.get("x-forwarded-for") ?? "").split(",").pop() ?? "").trim();
}

Deno.serve(async (req: Request): Promise<Response> => {
  const origen = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origen) });
  if (req.method !== "POST") return responder({ error: "Método no admitido." }, 405, origen);
  // Si la llamada viene de una web que no es del club, ni se mira. (Sin
  // cabecera Origin —llamada de servidor, no de navegador— se deja pasar.)
  if (origen && !ORIGENES_OK.includes(origen)) {
    return responder({ error: "origen", mensaje: "Origen no permitido." }, 403, origen);
  }
  if (!SUPABASE_URL || !SERVICE_KEY) {
    return responder({ error: "config", mensaje: "El alta no está configurada todavía." }, 503, origen);
  }

  let b: Record<string, any> = {};
  try { b = await req.json(); } catch { /* vacío */ }

  // ---- 0 · Anti-spam ----
  // Honeypot: un campo oculto que una persona nunca rellena. Si viene con algo,
  // es un bot: fingimos éxito para no darle pistas y no creamos nada.
  if (String(b.website ?? "").trim() !== "") {
    return responder({ ok: true, ya_existia: false, perfil_id: null, lista_espera: false }, 200, origen);
  }
  // Límite por IP (crear cuentas es lo más sensible). Fail-open si no hay IP.
  const ipCliente = ipDelCliente(req);
  if (ipCliente) {
    const desde = new Date(Date.now() - 15 * 60000).toISOString();
    const rRate = await rest(
      `rate_limit_log?select=id&accion=eq.cubo-alta&ip=eq.${encodeURIComponent(ipCliente)}` +
      `&creado_en=gt.${encodeURIComponent(desde)}`,
    );
    const intentos = Array.isArray(rRate.datos) ? rRate.datos.length : 0;
    if (intentos >= 6) {
      return responder({ error: "rate", mensaje: "Demasiados intentos desde tu conexión. Prueba de nuevo dentro de un rato." }, 429, origen);
    }
    await rest("rate_limit_log", { method: "POST", body: JSON.stringify({ ip: ipCliente, accion: "cubo-alta" }) });
  }

  // ---- 1 · Validar ----
  const nombre = corta(b.nombre, 120);
  const apellidos = corta(b.apellidos, 120);
  const telefono = corta(b.telefono, 40);
  const dni = corta(b.dni, 30);
  const direccion = corta(b.direccion, 240);
  const hijo = corta(b.hijo, 160);
  const nota = corta(b.nota, 400);
  const escuela = b.escuela === true || b.escuela === "true";
  const socio = b.socio === true || b.socio === "true";
  // Familias de la escuela y socios del club pagan lo mismo (precio reducido).
  const reducido = escuela || socio;
  const slot = corta(b.slot, 20);
  const diasN = Math.round(Number(b.dias));
  const dias = diasN === 1 ? 1 : (diasN === 2 ? 2 : 0);
  // Qué DÍAS concretos viene (1=lun…4=jue). 2 días = los dos del turno; 1 día =
  // el que eligió (validado contra los días del turno; si no cuadra, queda null
  // y en la lista de Claudia se le ve los dos días hasta marcarlo).
  const diasDelSlot = String(slot).startsWith("mj") ? [2, 4] : [1, 3];
  const diaUno = Math.round(Number(b.dia));
  const diasSemana = dias === 2
    ? diasDelSlot
    : (diasDelSlot.indexOf(diaUno) !== -1 ? [diaUno] : null);
  // Sábado 9:00 (fuerza, gratis): extra que no cambia la cuota (mig 508).
  const sabado = b.sabado === true || b.sabado === "true";
  const email = corta(b.email, 160).toLowerCase();
  const password = String(b.password ?? "");

  if (!nombre || !apellidos) return responder({ error: "datos", mensaje: "Pon tu nombre y tus apellidos." }, 400, origen);
  if (!telefono) return responder({ error: "datos", mensaje: "Hace falta un teléfono de contacto." }, 400, origen);
  if (!SLOT_A_GRUPO[slot]) return responder({ error: "datos", mensaje: "Elige un horario de la lista." }, 400, origen);
  if (!dias) return responder({ error: "datos", mensaje: "Indica si vienes uno o dos días." }, 400, origen);
  if (escuela && !hijo) return responder({ error: "datos", mensaje: "Para el precio reducido, dinos el nombre de tu hijo/a en la escuela." }, 400, origen);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return responder({ error: "correo", mensaje: "Ese correo no parece válido." }, 400, origen);
  if (password.length < 8) return responder({ error: "clave", mensaje: "La contraseña necesita al menos 8 caracteres." }, 400, origen);

  // Precio: de la tabla `tarifas` (cubo_precio, mig 340). Si no hay tarifa
  // vigente NO nos inventamos uno: se para el alta antes de crear nada.
  const rPrecio = await rest(`rpc/cubo_precio`, {
    method: "POST",
    // [509] el sábado es gratis para socios y familias de la escuela; al resto
    // le suma un día (2 + sábado = 3 días).
    body: JSON.stringify({ p_dias: dias + (sabado && !reducido ? 1 : 0), p_reducido: reducido }),
  });
  const precio = Number(rPrecio.datos);
  if (!rPrecio.ok || rPrecio.datos === null || !Number.isFinite(precio) || precio <= 0) {
    console.error("[cubo-alta] sin precio:", rPrecio.estado, rPrecio.datos);
    return responder({ error: "precio", mensaje: "Ahora mismo no podemos calcular la cuota. Escríbenos y te apuntamos." }, 503, origen);
  }

  // ---- 2 · Grupo del turno ----
  const rGrupo = await rest(`grupos?select=id,nombre,horario&seccion=eq.cubo&nombre=eq.${encodeURIComponent(SLOT_A_GRUPO[slot])}&limit=1`);
  const grupo = Array.isArray(rGrupo.datos) ? rGrupo.datos[0] : null;
  const grupoId: string | null = grupo?.id ?? null;

  // ---- 2b · Aforo: si el turno está lleno, esta alta va a lista de espera.
  //          La regla vive en SQL (`cubo_turno_lleno`, mig 340), la misma
  //          que usa el portal: aforo de `cubo_aforo()` (cubo_config) y solo
  //          cuentan las altas con plaza (no lista de espera, no rechazadas). ----
  const rLleno = await rest(`rpc/cubo_turno_lleno`, {
    method: "POST",
    body: JSON.stringify({ p_horario: SLOT_A_GRUPO[slot] }),
  });
  if (!rLleno.ok) console.error("[cubo-alta] aforo:", rLleno.estado, rLleno.datos);
  const enListaEspera = rLleno.ok && rLleno.datos === true;

  // B1.1 (mig 568): sin el correo confirmado con el código de 6 cifras (Edge
  // correo-codigo) no se crea nada. Va antes de cualquier escritura.
  const confirmado = await rest(`rpc/correo_codigo_usar`, { method: "POST", body: JSON.stringify({ p_email: email }) });
  if (confirmado.datos !== true) {
    return responder({ error: "verificar", mensaje: "Antes hay que confirmar el correo con el código que te enviamos." }, 200, origen);
  }

  // ---- 3 · Crear la cuenta. Un trigger crea el perfil (rol 'atleta' por
  //          defecto); justo después lo dejamos como 'cubo-atleta'. ----
  const conocido = await correoDelClub(email);
  let yaExistia = false;
  const rCrea = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: "POST",
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(conocido ? { email, email_confirm: true } : { email, password, email_confirm: true }),
  });
  if (!rCrea.ok) {
    const err = await rCrea.json().catch(() => null);
    const msg = String(err?.msg ?? err?.error_description ?? err?.message ?? "");
    if (rCrea.status === 422 || /registered|already|exists/i.test(msg)) {
      yaExistia = true;
    } else {
      console.error("Alta cuenta falló:", rCrea.status, msg);
      return responder({ error: "cuenta", mensaje: "No hemos podido crear la cuenta. Inténtalo de nuevo en un minuto." }, 502, origen);
    }
  }

  // ---- 4 · Perfil. El trigger lo crea al nacer la cuenta (reintenta por si
  //          tarda un instante). Nuevo → lo dejamos como cubo-atleta con su
  //          nombre; existente → solo le añadimos el papel del Cubo. ----
  let perfilId: string | null = null;
  for (let i = 0; i < 8 && !perfilId; i++) {
    const rP = await rest(`perfiles?select=id,roles,rol&email=eq.${encodeURIComponent(email)}&limit=1`);
    const p = Array.isArray(rP.datos) ? rP.datos[0] : null;
    if (p) {
      perfilId = p.id;
      if (yaExistia) {
        const roles: string[] = Array.isArray(p.roles) && p.roles.length ? p.roles.slice() : (p.rol ? [p.rol] : []);
        if (!roles.includes("cubo-atleta")) {
          roles.push("cubo-atleta");
          await rest(`perfiles?id=eq.${perfilId}`, { method: "PATCH", body: JSON.stringify({ roles }) });
        }
      } else {
        await rest(`perfiles?id=eq.${perfilId}`, {
          method: "PATCH",
          body: JSON.stringify({
            nombre, apellidos, telefono,
            rol: "cubo-atleta", roles: ["cubo-atleta"],
          }),
        });
      }
    } else {
      await dormir(300);
    }
  }
  if (!perfilId) {
    return responder({ error: "perfil", mensaje: "La cuenta se creó pero no pudimos terminar tu ficha. Escríbenos y lo dejamos listo." }, 200, origen);
  }

  // ---- 6 · Ficha de atleta (tipo cubo) en su grupo ----
  let atletaId: string | null = null;
  // Una cuenta puede llevar VARIAS fichas: la de la madre o el padre y las de
  // sus hijos de la escuela (todas con el mismo perfil_id). Antes se cogía la
  // primera que saliera y el Cubo de Sonia Antón quedó unido a la ficha de su
  // hijo Leo (27-nov): su asistencia era la del niño. Ahora solo se reutiliza
  // la ficha que es DE ESTA PERSONA (mismo nombre de pila, sin tildes); si no
  // hay ninguna, se crea la suya.
  const pila = (t: string) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().split(/\s+/)[0] || "";
  const rAt = await rest(`atletas?select=id,nombre,grupo_id,tipo_membresia&perfil_id=eq.${perfilId}`);
  const fichas = Array.isArray(rAt.datos) ? rAt.datos as Array<{ id: string; nombre: string; grupo_id: string | null; tipo_membresia: string | null }> : [];
  const yaFicha = fichas.find((f) => pila(f.nombre) && pila(f.nombre) === pila(nombre)) ?? null;
  if (yaFicha) {
    atletaId = yaFicha.id;
    // No pisamos una membresía existente (socio/escuela): solo rellenamos huecos.
    const patch: Record<string, unknown> = {};
    if (!yaFicha.grupo_id && grupoId) patch.grupo_id = grupoId;
    if (!yaFicha.tipo_membresia) patch.tipo_membresia = "cubo";
    if (Object.keys(patch).length) await rest(`atletas?id=eq.${yaFicha.id}`, { method: "PATCH", body: JSON.stringify(patch) });
  } else {
    const rIns = await rest("atletas", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        perfil_id: perfilId, nombre, apellidos, dni: dni || null,
        email, telefono, tipo_membresia: "cubo", grupo_id: grupoId, estado: "prueba",
      }),
    });
    const creada = Array.isArray(rIns.datos) ? rIns.datos[0] : rIns.datos;
    atletaId = (creada as { id?: string } | null)?.id ?? null;
  }

  // Enganche AL GRUPO DEL TURNO, siempre y aparte del grupo_id de la ficha.
  // La ficha solo tiene un `grupo_id` (su grupo «principal»); si la persona
  // ya tenía ficha con grupo (p.ej. probó la FUERZA GRATIS del finde), el
  // bloque de arriba NO le tocaba grupo_id y el grupo del Cubo nunca llegaba
  // a `atleta_grupos` → no le aparecía en la app. Aquí lo añadimos directo
  // (ignora duplicados), que es lo que hace que salga en su calendario.
  // No para lista de espera: todavía no entrena.
  if (atletaId && grupoId && !enListaEspera) {
    await rest("atleta_grupos", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates" },
      body: JSON.stringify({ atleta_id: atletaId, grupo_id: grupoId, principal: false }),
    });
  }

  // Sábado gratis: se engancha siempre (no tiene aforo de turno).
  if (atletaId && sabado) {
    const rSab = await rest(`rpc/cubo_sabado_grupo`, { method: "POST", body: "{}" });
    const sabId = typeof rSab.datos === "string" ? rSab.datos : null;
    if (sabId) {
      await rest("atleta_grupos", {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates" },
        body: JSON.stringify({ atleta_id: atletaId, grupo_id: sabId, principal: false }),
      });
    }
  }

  // ---- 6.b · ¿Es de verdad socio / familia de la escuela? (revisión 4-nov,
  //          mig 516). Las casillas las marca el navegador. No se rechaza a
  //          nadie: si la base no lo confirma, el alta lleva un aviso para
  //          comprobarlo antes de aprobarla. ----
  let avisoReducido = "";
  if (reducido) {
    const rC = await rest(`rpc/cubo_reducido_confirmado`, {
      method: "POST",
      body: JSON.stringify({ p_email: email, p_dni: dni || null, p_telefono: telefono || null, p_hijo: hijo || null }),
    });
    const c = (rC.ok && rC.datos && typeof rC.datos === "object") ? rC.datos as Record<string, unknown> : null;
    const confirmado = !!c && ((socio && c.socio === true) || (escuela && c.escuela === true));
    if (!confirmado) {
      avisoReducido = `⚠️ Marca «${socio ? "socio" : "familia de la escuela"}» y no lo hemos encontrado en la base (ni por correo, DNI, teléfono ni hijo): comprobar antes de aprobar; si no lo es, su cuota es la general.`;
      console.log("[cubo-alta] reducido sin confirmar", rC.estado);
    }
  }

  // ---- 7 · Registro del alta (para la lista del club), enlazado a la cuenta ----
  await rest("cubo_altas", {
    method: "POST",
    body: JSON.stringify({
      nombre, apellidos, dni: dni || null, telefono,
      hijo: hijo || null, direccion: direccion || null,
      horario: SLOT_A_GRUPO[slot], dias, dias_semana: diasSemana, precio_mes: precio,
      nota: [avisoReducido, nota, sabado ? (reducido ? "También los sábados 9:00 (fuerza, gratis)." : "También los sábados 9:00 (cuenta como un día más).") : ""].filter(Boolean).join(" · ") || null, es_escuela: escuela, es_socio: socio, estado: "pendiente",
      perfil_id: perfilId, atleta_id: atletaId, lista_espera: enListaEspera,
    }),
  });

  // ---- 8 · Correo de confirmación al que se apunta (con sus días de
  //          entrenamiento). Es un extra: si falla, el alta ya está hecha y
  //          la respuesta sale igual. ----
  await enviarConfirmacion({
    email, nombre,
    grupoNombre: (grupo?.nombre as string) ?? SLOT_A_GRUPO[slot],
    horario: (grupo?.horario as string) ?? "",
    dias, precio, lista: enListaEspera,
  });

  const verificar = conocido && !yaExistia;
  if (verificar) await enviarEnlace(email);
  return responder({ ok: true, ya_existia: yaExistia, verificar, perfil_id: perfilId, precio_mes: precio, lista_espera: enListaEspera }, 200, origen);
});
