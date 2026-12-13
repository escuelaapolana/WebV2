/* ============================================================
   CONEXIÓN A SUPABASE · base de datos del club
   ------------------------------------------------------------
   La clave "publishable" es PÚBLICA por diseño: va en el navegador
   y no es secreta. La seguridad de verdad la dan las reglas RLS
   configuradas en Supabase (qué puede leer/escribir cada quién).
   Requiere que la librería supabase-js se haya cargado antes.
   ============================================================ */
/* ============================================================
   TURNOS · cómo se dice en voz alta «el Azul 2 del martes»
   ------------------------------------------------------------
   La escuela entrena el mismo grupo dos veces por semana con niños
   distintos: hay un «Azul 2» de lunes y miércoles y otro de martes y
   jueves. El club los llama a los dos «Azul 2», así que el nombre no se
   toca; lo que los separa son los días.

   Esto vive aquí, y no repetido en cada pantalla, porque si un día se
   dice «lunes y miércoles» y en la de al lado «lun/mié», parecen dos
   cosas. Va fuera del bloque de la conexión a propósito: sirve igual
   aunque la base no conteste.
   ============================================================ */
(function () {
  var EN_PALABRAS = {
    'lunes-miercoles': 'lunes y miércoles',
    'martes-jueves':   'martes y jueves'
  };

  /* Los días del turno, tal y como se leen. Vacío si el grupo no se
     desdobla, que es lo normal fuera de la escuela. */
  window.APOLANA_TURNO = function (turno) {
    return EN_PALABRAS[turno] || '';
  };

  /* El nombre con el que hay que enseñar un grupo donde pueda haber dos
     iguales: en una lista desplegable, en una tabla, en un aviso. «Azul
     2 · martes y jueves». Si el grupo no tiene turno, es su nombre y ya
     está: no se le cuelga nada. */
  window.APOLANA_GRUPO_NOMBRE = function (g) {
    if (!g) return '';
    var nombre = (g.nombre == null ? '' : String(g.nombre)).trim();
    var dias = window.APOLANA_TURNO(g.turno);
    return dias ? nombre + ' · ' + dias : nombre;
  };
})();

/* ============================================================
   FICHA RESERVADA · DNI, salud y notas internas de la ficha
   ------------------------------------------------------------
   Esas cuatro casillas (dni, aviso_salud, observaciones y
   contexto_entrenador) no se leen de «atletas»: la base solo las da por
   atletas_reservado(), que mira el papel de quien pregunta (mig 569-570).
   Por eso tampoco vale select('*') sobre «atletas».

   Recibe las fichas ya leídas (con su id), les pone las cuatro casillas
   y devuelve { error }. Si falla, la pantalla tiene que decirlo: enseñar
   la nota vacía haría que alguien la guardara encima de la buena.
   ============================================================ */
window.APOLANA_RESERVADO = async function (sb, fichas) {
  var por = {};
  (fichas || []).forEach(function (a) { if (a && a.id) por[a.id] = a; });
  var ids = Object.keys(por);
  for (var i = 0; i < ids.length; i += 500) {
    var r = await sb.rpc('atletas_reservado', { p_ids: ids.slice(i, i + 500) });
    if (r.error) return { error: r.error };
    (r.data || []).forEach(function (x) {
      var a = por[x.id];
      a.dni = x.dni; a.aviso_salud = x.aviso_salud;
      a.observaciones = x.observaciones; a.contexto_entrenador = x.contexto_entrenador;
    });
  }
  return { error: null };
};

(function () {
  var URL = "https://icaxokjsvhlreuwpyxeb.supabase.co";
  var KEY = "sb_publishable_ABwJ5L9azzN30mqKg6igxA_zq6pB3MH";

  if (!window.supabase || !window.supabase.createClient) {
    console.warn("[Apolana] supabase-js no está cargado; la web usará los datos de ejemplo.");
    return;
  }
  /* ------------------------------------------------------------
     DÓNDE SE GUARDA LA SESIÓN · la casilla «mantener la sesión abierta»
     ------------------------------------------------------------
     El navegador tiene dos cajones donde dejar la sesión:
       · uno que sobrevive a cerrar el navegador (localStorage)
       · otro que se vacía en cuanto se cierra   (sessionStorage)

     Hasta ahora se usaba SIEMPRE el primero, así que la casilla de
     la pantalla de acceso no habría significado nada: marcada o sin
     marcar, la sesión seguía viva al día siguiente.

     Esto se decide AQUÍ y no en la pantalla de acceso porque hay que
     elegir el cajón antes de crear la conexión, y la conexión se crea
     una sola vez para toda la web.

     Dos cosas que no cambian, a propósito:
       · Este archivo lo usan TODAS las páginas, también las públicas,
         donde no hay ninguna sesión. Para ellas esto no hace nada:
         nadie lee ni escribe nada.
       · Por defecto se sigue usando el cajón de siempre y con los
         mismos nombres, así que a quien ya estaba dentro no se le
         cierra la sesión por este cambio.
     ------------------------------------------------------------ */
  var PREF_SESION = 'apolana-mantener-sesion';   // vale 'no' solo si la persona lo pidió

  /* En navegación privada de algunos móviles, tocar estos cajones da
     error. Se pregunta con cuidado y, si no hay, se sigue sin ellos. */
  function cajon(nombre) {
    try { return window[nombre] || null; } catch (e) { return null; }
  }
  function cajonElegido() {
    var largo = cajon('localStorage');
    var corto = cajon('sessionStorage');
    var quiere = null;
    try { quiere = largo && largo.getItem(PREF_SESION); } catch (e) {}
    if (quiere === 'no' && corto) return corto;
    return largo || corto;
  }

  var ALMACEN = {
    getItem: function (k) {
      /* Se mira primero el cajón corto: quien pidió NO mantener la sesión
         la tiene ahí y solo ahí, y si mirásemos antes el largo podríamos
         resucitar una sesión vieja que ya no debería valer. */
      try { var c = cajon('sessionStorage'); var v = c && c.getItem(k); if (v != null) return v; } catch (e) {}
      try { var l = cajon('localStorage'); var w = l && l.getItem(k); return (w == null ? null : w); } catch (e) {}
      return null;
    },
    setItem: function (k, v) {
      var donde = cajonElegido();
      try { if (donde) donde.setItem(k, v); } catch (e) {}
      /* Y se borra del otro cajón: si quedaran las dos, mandaría la que
         no toca y la casilla volvería a no servir de nada. */
      try {
        var otro = (donde === cajon('sessionStorage')) ? cajon('localStorage') : cajon('sessionStorage');
        if (otro) otro.removeItem(k);
      } catch (e) {}
    },
    removeItem: function (k) {
      /* Al salir se limpian los dos, sin preguntar. */
      try { var l = cajon('localStorage'); if (l) l.removeItem(k); } catch (e) {}
      try { var c = cajon('sessionStorage'); if (c) c.removeItem(k); } catch (e) {}
    }
  };

  /* Lo que la pantalla de acceso apunta aquí justo antes de entrar. */
  window.APOLANA_SESION = {
    mantener: function (si) {
      try {
        var l = cajon('localStorage');
        if (!l) return;
        if (si) l.removeItem(PREF_SESION); else l.setItem(PREF_SESION, 'no');
      } catch (e) {}
    },
    seMantiene: function () {
      try { var l = cajon('localStorage'); return !(l && l.getItem(PREF_SESION) === 'no'); }
      catch (e) { return true; }
    }
  };

  /* Límite de tiempo GLOBAL para TODA petición a la base (y a la de sesión):
     si en 15 s no responde, se aborta y la promesa se rechaza, en vez de
     quedarse colgada para siempre. Era la raíz del «cuelgue eterno» en móvil,
     sobre todo al volver de la web con la sesión en mitad de un refresco de
     token: una sola consulta atascada dejaba la pantalla cargando sin fin, sin
     dar ningún error. Ahora cada zona recibe el fallo y enseña su aviso /
     «volver a cargar» en vez del blanco. Se toca en un único sitio: el cliente. */
  function fetchConLimite(url, opts) {
    opts = opts || {};
    var ctrl = null;
    try { ctrl = new AbortController(); if (!opts.signal) opts.signal = ctrl.signal; } catch (e) {}
    var t = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 15000) : 0;
    return fetch(url, opts).then(
      function (r) { if (t) clearTimeout(t); return r; },
      function (e) { if (t) clearTimeout(t); throw e; }
    );
  }
  /* Candado de sesión que NUNCA se cuelga.
     Supabase, por defecto, usa `navigator.locks` para que dos PESTAÑAS no
     refresquen el token a la vez. El problema: si una pestaña (o la web, al
     volver al portal) deja ese candado cogido y no lo suelta, la siguiente se
     queda esperándolo PARA SIEMPRE —y no es un fetch, así que el límite de
     arriba no lo corta—: la app carga sin fin y sin dar ningún error. En
     Safari es peor: ni siquiera se puede cancelar por `signal`. Por eso el
     cuelgue al ir web → portal, y sobre todo en Safari / la app instalada.
     Solución: un candado SOLO en memoria, dentro de esta misma pestaña (una
     cola de promesas). Serializa los refrescos de la pestaña —que es lo único
     que importa de verdad— y, al ser promesas locales que siempre resuelven
     (el fetch ya tiene su límite de 15 s), no puede quedarse colgado jamás.
     Entre pestañas ya no hay candado: como mucho una carrera rarísima, que
     Supabase tolera; un cuelgue eterno, no. */
  var _colaCandado = Promise.resolve();
  function lockConLimite(nombre, acquireTimeout, fn) {
    var anterior = _colaCandado;
    var soltar;
    _colaCandado = new Promise(function (r) { soltar = r; });
    return anterior.catch(function () {}).then(function () {
      return Promise.resolve().then(fn).then(
        function (v) { soltar(); return v; },
        function (e) { soltar(); throw e; }
      );
    });
  }

  window.APOLANA_DB = window.supabase.createClient(URL, KEY, {
    auth: { storage: ALMACEN, lock: lockConLimite },
    global: { fetch: fetchConLimite }
  });

  /* ============================================================
     «¿QUIÉN ERES?» GUARDADO UNOS MINUTOS (4-nov-2026)
     ------------------------------------------------------------
     Cada pantalla preguntaba lo mismo al entrar (si eres admin, tus papeles,
     tus mundos…): 6 peticiones idénticas en cada cambio de pantalla. Ahora
     la respuesta se guarda en ESTA pestaña (sessionStorage) 3 minutos, con
     la cuenta en la clave, y dentro de una misma página se pregunta una vez.
     · Solo RPC SIN argumentos de esta lista, y solo respuestas sin error.
     · Solo sirve para PINTAR: los permisos los sigue decidiendo la base (RLS).
     · Se borra al cambiar de vista (papeles.js deja 'apolana.cambiando'), al
       salir o entrar con otra cuenta, y al tocar papeles, mundos o perfiles
       desde la app (para que lo nuevo se vea al momento).
     · «Ver como…» pregunta con ver_como_leer (con argumentos): no pasa por aquí.
     ============================================================ */
  (function () {
    var db = window.APOLANA_DB;
    if (!db || typeof db.rpc !== 'function') return;
    var GUARDABLES = { es_admin: 1, es_staff: 1, soy_admin_de_verdad: 1, mis_papeles: 1, mis_mundos: 1, mis_secciones_responsable: 1 };
    var DURA = 3 * 60 * 1000, PRE = 'apo-rpc-';
    var CLAVE_SESION = 'sb-' + String(URL).replace(/^https?:\/\//, '').split('.')[0] + '-auth-token';
    var enCurso = {};
    function cuenta() {
      try { var s = JSON.parse(ALMACEN.getItem(CLAVE_SESION) || 'null'); return (s && s.user && s.user.id) || ''; } catch (e) { return ''; }
    }
    function olvidar() {
      enCurso = {};
      try {
        var borrar = [];
        for (var i = 0; i < sessionStorage.length; i++) { var k = sessionStorage.key(i); if (k && k.indexOf(PRE) === 0) borrar.push(k); }
        borrar.forEach(function (k) { sessionStorage.removeItem(k); });
      } catch (e) {}
    }
    window.APOLANA_DB.olvidarQuienSoy = olvidar;
    /* Viene de cambiar de vista: lo guardado con la vista anterior no vale. */
    try { if (sessionStorage.getItem('apolana.cambiando')) olvidar(); } catch (e) {}
    try {
      db.auth.onAuthStateChange(function (evento) {
        if (evento === 'SIGNED_OUT' || evento === 'USER_UPDATED') olvidar();
        /* Al salir, fuera también las copias de pantalla (mundos.js, portal-auth.js). */
        if (evento === 'SIGNED_OUT') {
          try {
            var fuera = [];
            for (var i = 0; i < sessionStorage.length; i++) { var k = sessionStorage.key(i); if (k && k.indexOf('apo-pant-') === 0) fuera.push(k); }
            fuera.forEach(function (k) { sessionStorage.removeItem(k); });
          } catch (e) {}
        }
      });
    } catch (e) {}

    var rpcOriginal = db.rpc.bind(db);
    var TOCA_PAPELES = /(rol|papel|mundo|responsable|perfil|vista|acceso)/i;
    db.rpc = function (nombre, args, opts) {
      /* portal-auth.js llama rpc(fn, undefined, undefined): vale igual. */
      var guardable = GUARDABLES[nombre] && (args === undefined || args === null) && !(opts && (opts.head || opts.count || opts.get));
      if (!guardable) {
        /* Una RPC que CAMBIA papeles, mundos o la vista (rol_activo_poner,
           perfil_roles_poner…): lo guardado deja de valer. Las de leer, no. */
        var n = String(nombre);
        if (TOCA_PAPELES.test(n) && /_(poner|quitar|asignar|aplicar|cambiar|dar|borrar|guardar)$/.test(n)) olvidar();
        return rpcOriginal.apply(null, arguments);
      }
      var yo = cuenta();
      if (!yo) return rpcOriginal(nombre);
      var clave = PRE + yo + '-' + nombre;
      try {
        var g = JSON.parse(sessionStorage.getItem(clave) || 'null');
        if (g && (Date.now() - g.t) < DURA) return Promise.resolve({ data: g.data, error: null, status: 200, statusText: 'OK', count: null });
      } catch (e) {}
      if (enCurso[clave]) return enCurso[clave];
      var p = Promise.resolve(rpcOriginal(nombre)).then(function (r) {
        delete enCurso[clave];
        if (r && !r.error && cuenta() === yo) {
          try { sessionStorage.setItem(clave, JSON.stringify({ t: Date.now(), data: r.data })); } catch (e) {}
        }
        return r;
      }, function (e) { delete enCurso[clave]; throw e; });
      enCurso[clave] = p;
      return p;
    };

    /* Escribir en tablas de perfiles, papeles o mundos también lo invalida. */
    var fromOriginal = db.from.bind(db);
    db.from = function (tabla) {
      var qb = fromOriginal.apply(null, arguments);
      if (qb && TOCA_PAPELES.test(String(tabla))) {
        ['insert', 'update', 'upsert', 'delete'].forEach(function (m) {
          var f = qb[m];
          if (typeof f === 'function') qb[m] = function () { olvidar(); return f.apply(qb, arguments); };
        });
      }
      return qb;
    };
  })();

  /* ============================================================
     AVISAR AL CLUB DE QUE HA ENTRADO ALGO
     ------------------------------------------------------------
     Antes, un alta o un pedido llegaba a la base y ahí se quedaba
     hasta que alguien se acordaba de entrar a mirar. Esto le da un
     toque al móvil de quien lo tiene que revisar.

     VA EN UN PASO APARTE Y ENVUELTO, Y ESO ES LO IMPORTANTE
     Lo que no puede fallar es que la familia quede apuntada. El
     aviso es un extra, así que se llama DESPUÉS de que esté todo
     guardado, no se espera a que conteste, y si se rompe se rompe
     en silencio: quien está delante no ve ningún error, porque no
     ha pasado nada malo. Un fallo de los avisos no puede parecer un
     fallo del formulario.

     Y si el aviso no sale, no se pierde nada: sigue saliendo en el
     panel al entrar, en «Necesita tu atención».

     DE AQUÍ NO SALE NI UN DATO DE NADIE. Se manda una palabra
     —cuál de las tres bandejas: «alta_escuela», «alta_socio» o
     «pedido»— y ya. Ni nombres, ni correos, ni cuántas hay. El
     resto lo decide la base: si toca avisar o sería ruido, y a qué
     móviles va. Ver la migración 120.

     Vive aquí, y no en cada pantalla, porque lo usan tres sitios
     distintos —las dos altas y la tienda— y son de tres sitios del
     código que no se parecen en nada. Si estuviera copiado tres
     veces, el día que cambie algo cambiaría en dos.
     ============================================================ */
  window.APOLANA_DB.avisarAlClub = function (bandeja) {
    try {
      var db = window.APOLANA_DB;
      if (!db || !db.functions) return;
      db.functions.invoke("aviso-enviar", { body: { novedad: bandeja } })
        .catch(function () { /* en silencio: lo de la familia ya está guardado */ });
    } catch (e) { /* en silencio, por lo mismo */ }
  };

  /* ============================================================
     LLEVAR LOS RECADOS QUE HA APUNTADO LA BASE
     ------------------------------------------------------------
     Hermano del de arriba, y hace falta por una razón muy concreta.

     Cuando alguien pide plaza en una actividad, o cuando quien la
     lleva contesta, la BASE es la que sabe si toca avisar o sería
     ruido, y lo decide en ese mismo instante. Lo que no puede hacer
     la base es llamar ella sola a quien hace sonar los móviles. Así
     que deja el recado apuntado en una cola y alguien de fuera tiene
     que darle el toque: eso es esto.

     De aquí NO SALE ABSOLUTAMENTE NADA. Ni una palabra, ni un
     nombre, ni a quién va. Solo «mira a ver si hay algo apuntado».
     Lo que haya, ya estaba decidido, y se manda una sola vez aunque
     esto se llame mil.

     VA EN SILENCIO, COMO EL DE ARRIBA. Lo importante —la plaza
     pedida, la respuesta dada— ya está guardado antes de llegar
     aquí. Si esto falla, no se le dice nada a quien está delante: el
     recado se queda en la cola y sale con el siguiente movimiento.

     EL FRENO DE LOS SEGUNDOS
     Se puede llamar desde una pantalla que se abre mucho. Con
     `cadaTantosSegundos` se pide no repetir la llamada si ya se hizo
     hace nada en este navegador: así abrir el portal seis veces
     seguidas es una llamada y no seis. Cuando el toque es la
     consecuencia de algo que acaba de hacer la persona —acaba de
     pedir la plaza, acaba de contestar— se llama sin freno, que es
     justo el momento en el que tiene que sonar.
     ============================================================ */
  window.APOLANA_DB.empujarAvisos = function (cadaTantosSegundos) {
    try {
      var db = window.APOLANA_DB;
      if (!db || !db.functions) return;

      if (cadaTantosSegundos > 0) {
        var l = cajon('localStorage');
        var CLAVE = 'apolana_cola_avisos';
        var ahora = Date.now();
        if (l) {
          var ultima = parseInt(l.getItem(CLAVE) || '0', 10) || 0;
          if (ahora - ultima < cadaTantosSegundos * 1000) return;
          l.setItem(CLAVE, String(ahora));
        }
      }

      db.functions.invoke("aviso-enviar", { body: { cola: true } })
        .catch(function () { /* en silencio: el recado sigue en la cola */ });
    } catch (e) { /* en silencio, por lo mismo */ }
  };

  /* Devuelve la URL de una imagen: si ya es una URL (subida a Supabase)
     la usa tal cual; si es solo un nombre, la busca en /assets/img/. */
  window.APOLANA_IMG = function (v) {
    if (!v) return "";
    var b = window.APOLANA_BASE || "./";
    return /^https?:\/\//.test(v) ? v : b + "assets/img/" + v;
  };

  /* Reduce una foto ANTES de subirla a la web (5-nov-2026: Supabase avisó de
     exceso de tráfico; la cabecera del cross pesaba 5,7 MB y se descargaba
     entera en cada visita). Lado mayor como mucho 1920 px, JPEG al 82 %.
     Devuelve otro File ya reducido, o EL MISMO si no hace falta (ya es
     pequeña), si no es una foto (PDF, SVG, GIF…) o si el navegador no la
     sabe abrir (p. ej. HEIC fuera de Safari): nunca impide subir.
     Los PNG (logos con fondo transparente) siguen siendo PNG. */
  window.APOLANA_REDUCIR_FOTO = async function (file, opciones) {
    var o = opciones || {};
    var lado = o.lado || 1920, calidad = o.calidad || 0.82;
    try {
      var tipo = String((file && file.type) || "").toLowerCase();
      if (!/^image\/(jpeg|jpg|png|webp|heic|heif)$/.test(tipo)) return file;
      var bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      var w = bmp.width, h = bmp.height, k = Math.min(1, lado / Math.max(w, h));
      if (k === 1 && file.size <= 600 * 1024) { if (bmp.close) bmp.close(); return file; }
      var png = tipo === "image/png";
      var c = document.createElement("canvas");
      c.width = Math.round(w * k); c.height = Math.round(h * k);
      var ctx = c.getContext("2d");
      if (!png) { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); }
      ctx.drawImage(bmp, 0, 0, c.width, c.height);
      if (bmp.close) bmp.close();
      var salida = png ? "image/png" : "image/jpeg";
      var blob = await new Promise(function (ok) { c.toBlob(ok, salida, png ? undefined : calidad); });
      if (!blob || blob.size >= file.size) return file;
      var nombre = String(file.name || "foto").replace(/\.(jpe?g|png|webp|heic|heif)$/i, "") + (png ? ".png" : ".jpg");
      return new File([blob], nombre, { type: salida, lastModified: Date.now() });
    } catch (e) { return file; }
  };

  /* Ayudante: noticias publicadas, de más nueva a más antigua
     (o null si algo falla). Sin límite = todas. */
  window.APOLANA_DB.noticias = async function (limite) {
    try {
      var q = window.APOLANA_DB
        .from("noticias")
        .select("id, titulo, excerpt, categoria, secciones, foto_portada, fecha_publicacion")
        .eq("publicada", true)
        .order("fecha_publicacion", { ascending: false });
      if (limite) q = q.limit(limite);
      var res = await q;
      if (res.error) { console.warn("[Apolana] noticias:", res.error.message); return null; }
      return res.data;
    } catch (e) {
      console.warn("[Apolana] noticias (excepción):", e);
      return null;
    }
  };

  /* Ayudante: una noticia concreta por su id (o null si no existe/falla). */
  window.APOLANA_DB.noticiaPorId = async function (id) {
    try {
      var res = await window.APOLANA_DB
        .from("noticias")
        .select("id, titulo, excerpt, contenido, categoria, foto_portada, fotos_galeria, fecha_publicacion")
        .eq("id", id)
        .eq("publicada", true)
        .single();
      if (res.error) { console.warn("[Apolana] noticia:", res.error.message); return null; }
      return res.data;
    } catch (e) {
      console.warn("[Apolana] noticia (excepción):", e);
      return null;
    }
  };
})();

/* ============================================================
   App instalable (PWA): manifiesto, iconos de móvil y el
   "service worker" que la hace funcionar sin conexión.
   Se engancha desde aquí para no tocar cada página una a una.
   Usa APOLANA_BASE para que las rutas valgan en GitHub y en el dominio propio.
   ============================================================ */
(function () {
  try {
    var base = window.APOLANA_BASE || './';
    function enlace(rel, href, extra) {
      if (document.querySelector('link[rel="' + rel + '"]')) return;
      var l = document.createElement('link'); l.rel = rel; l.href = href;
      if (extra) for (var k in extra) l.setAttribute(k, extra[k]);
      document.head.appendChild(l);
    }
    function meta(name, content) {
      if (document.querySelector('meta[name="' + name + '"]')) return;
      var m = document.createElement('meta'); m.name = name; m.content = content;
      document.head.appendChild(m);
    }
    enlace('manifest', base + 'app.webmanifest');
    enlace('apple-touch-icon', base + 'assets/img/apple-touch-icon.png');
    meta('theme-color', '#2E4256');
    meta('apple-mobile-web-app-capable', 'yes');
    meta('apple-mobile-web-app-status-bar-style', 'default');
    meta('apple-mobile-web-app-title', 'Apolana');
    if ('serviceWorker' in navigator) {
      /* La app se actualiza SOLA. Antes solo se registraba y se
         quedaba pegada a la versión que se guardó la primera vez, y
         la gente tenía que borrar y reinstalar la app para ver los
         cambios. Eso no lo va a hacer nadie. Ahora:
           · al abrir la app y cada vez que se vuelve a ella, se
             pregunta al servidor si hay una versión nueva;
           · si la hay, el service worker nuevo se activa y toma el
             control, y la página se recarga UNA vez, sola.
         Con internet, abrir la app ya trae lo último. */
      var teniaControl = !!navigator.serviceWorker.controller;
      var yaRecargado = false;
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        /* Solo recargamos si ya había una versión antes (una
           actualización de verdad), no en la primera instalación, y
           nunca dos veces. */
        if (yaRecargado || !teniaControl) return;
        yaRecargado = true;
        window.location.reload();
      });
      window.addEventListener('load', function () {
        navigator.serviceWorker.register(base + 'sw.js').then(function (reg) {
          function comprobar() { try { reg.update(); } catch (e) { /* sin conexión: se comprueba a la próxima */ } }
          comprobar();
          /* Cada vez que la app vuelve a primer plano, se mira si hay
             algo nuevo. Es cuando la gente abre la app, que es cuando
             toca traer lo último. */
          document.addEventListener('visibilitychange', function () {
            if (document.visibilityState === 'visible') comprobar();
          });
        }).catch(function () { /* sin conexión o no soportado: no pasa nada */ });
      });
    }

    /* --- Aviso de versión nueva -------------------------------------------
       El service worker de arriba solo se entera de una versión nueva si
       cambia `sw.js`. En un despliegue normal (una página, un JS) sw.js NO
       cambia, así que la app instalada abierta se quedaba con lo viejo. Aquí
       comprobamos un `version.txt` que se sella en CADA despliegue (hook de
       git en herramientas/hooks): si cambia mientras la app está abierta,
       sale un aviso para recargar. Solo un aviso; no se recarga por sorpresa. */
    (function () {
      if (!('fetch' in window)) return;
      var VER_URL = base + 'version.txt';
      var actual = null, avisado = false, ultima = 0;
      function pedir(cb) {
        fetch(VER_URL + '?t=' + Date.now(), { cache: 'no-store' })
          .then(function (r) { return r.ok ? r.text() : null; })
          .then(function (t) { cb(t ? t.trim() : null); })
          .catch(function () { cb(null); });
      }
      function aviso() {
        if (avisado || !document.body || document.getElementById('apo-nueva-version')) return;
        avisado = true;
        var b = document.createElement('div');
        b.id = 'apo-nueva-version';
        b.setAttribute('role', 'status');
        b.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));' +
          'z-index:2147483000;max-width:520px;margin:0 auto;background:#26374B;color:#fff;border-radius:14px;' +
          'padding:12px 14px;display:flex;align-items:center;gap:12px;box-shadow:0 8px 24px rgba(0,0,0,.28);' +
          'font-family:system-ui,-apple-system,sans-serif;font-size:14.5px;line-height:1.35;';
        b.innerHTML = '<span style="flex:1">Actualiza para tener lo último.</span>' +
          '<button type="button" style="flex:0 0 auto;background:#fff;color:#26374B;border:0;border-radius:999px;' +
          'padding:9px 16px;font:inherit;font-weight:700;cursor:pointer;min-height:40px;">Actualizar</button>';
        b.lastChild.addEventListener('click', function () {
          try { b.lastChild.textContent = 'Actualizando…'; b.lastChild.disabled = true; } catch (e) {}
          /* Con el service worker «caché primero», recargar a secas serviría lo
             viejo desde la caché. Así que primero LIMPIAMOS la caché y luego
             recargamos: la recarga trae todo nuevo de la red y se ve de una. */
          var recargar = function () { location.reload(); };
          try {
            if (window.caches && caches.keys) {
              caches.keys()
                .then(function (ks) { return Promise.all(ks.map(function (k) { return caches.delete(k); })); })
                .then(recargar, recargar);
            } else { recargar(); }
          } catch (e) { recargar(); }
        });
        document.body.appendChild(b);
      }
      function comprobar() {
        pedir(function (v) {
          if (!v) return;
          if (actual == null) { actual = v; return; }   // primera vez: referencia
          if (v !== actual) aviso();
        });
      }
      comprobar();                                       // marca la versión cargada
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState !== 'visible') return;
        var ahora = Date.now();
        if (ahora - ultima < 60000) return;              // como mucho 1 comprobación/min
        ultima = ahora;
        comprobar();
      });
    })();

  } catch (e) { /* si algo falla, la web sigue funcionando igual */ }
})();

/* ==========================================================================
   TIRAR PARA RECARGAR (solo en la app instalada)
   En una app instalada (standalone) el navegador no tiene su "tirar para
   recargar", así que lo montamos nosotros: si estás arriba del todo y tiras
   hacia abajo, se recarga la página (y como el service worker va "red
   primero", trae la última versión).
   ========================================================================== */
(function () {
  function esApp() {
    try { return window.navigator.standalone === true ||
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches); } catch (e) { return false; }
  }
  if (!esApp()) return;

  var ind, startY = null, pull = 0, activo = false, UMBRAL = 70;
  function arriba() { return (window.pageYOffset || document.documentElement.scrollTop || 0) <= 0; }

  document.addEventListener('DOMContentLoaded', function () {
    var st = document.createElement('style');
    st.textContent = '@keyframes apo-ptr-rot{to{transform:rotate(360deg)}}.apo-ptr-anim{animation:apo-ptr-rot .7s linear infinite}';
    document.head.appendChild(st);
    ind = document.createElement('div');
    ind.setAttribute('aria-hidden', 'true');
    ind.style.cssText = 'position:fixed;top:0;left:0;right:0;display:flex;align-items:center;justify-content:center;height:0;overflow:hidden;z-index:9999;pointer-events:none;transition:height .18s ease;';
    ind.innerHTML = '<div class="apo-ptr-s" style="width:22px;height:22px;margin:10px 0;border:2.5px solid rgba(46,66,86,.25);border-top-color:#2E4256;border-radius:50%"></div>';
    document.body.appendChild(ind);
  });

  window.addEventListener('touchstart', function (e) {
    if (arriba() && e.touches.length === 1) { startY = e.touches[0].clientY; activo = true; pull = 0; }
    else activo = false;
  }, { passive: true });

  window.addEventListener('touchmove', function (e) {
    if (!activo || startY === null) return;
    var dy = e.touches[0].clientY - startY;
    if (dy > 0 && arriba()) {
      pull = Math.min(dy * 0.5, 90);
      if (ind) { ind.style.transition = 'none'; ind.style.height = pull + 'px'; var s = ind.firstChild; if (s) s.style.transform = 'rotate(' + (pull * 4) + 'deg)'; }
      if (dy > 6) e.preventDefault();
    } else { activo = false; }
  }, { passive: false });

  window.addEventListener('touchend', function () {
    if (!activo) return;
    activo = false;
    if (ind) ind.style.transition = 'height .18s ease';
    if (pull >= UMBRAL) {
      if (ind) { ind.style.height = '52px'; var s = ind.firstChild; if (s) s.classList.add('apo-ptr-anim'); }
      location.reload();
    } else if (ind) { ind.style.height = '0'; }
    startY = null; pull = 0;
  }, { passive: true });
})();

/* ==========================================================================
   GOOGLE ANALYTICS con consentimiento de cookies (RGPD)
   --------------------------------------------------------------------------
   Se carga en todas las páginas que llevan este db.js (web pública + app),
   pero GA SOLO arranca si la persona ACEPTA. Las cookies de sesión/login son
   "necesarias" y no dependen de esto (van aparte). Un aviso discreto abajo; la
   elección se guarda y no vuelve a salir. Política de cookies en legal/cookies/.
   Para reabrir el aviso (p. ej. un botón «gestionar cookies»): APOLANA_COOKIES.abrir()
   ========================================================================== */
(function () {
  try {
    var GA_ID = 'G-20FPP160T5';
    var CLAVE = 'apo-cookies';                 // 'si' | 'no'
    var base = window.APOLANA_BASE || './';

    function leer() { try { return localStorage.getItem(CLAVE); } catch (e) { return null; } }
    function guardar(v) { try { localStorage.setItem(CLAVE, v); } catch (e) {} }

    function cargarGA() {
      if (window.__apoGA) return; window.__apoGA = true;
      var s = document.createElement('script');
      s.async = true;
      s.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
      document.head.appendChild(s);
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () { window.dataLayer.push(arguments); };
      window.gtag('js', new Date());
      window.gtag('config', GA_ID);
    }

    function quitar() {
      var b = document.getElementById('apo-cookies-aviso');
      if (b && b.parentNode) b.parentNode.removeChild(b);
    }

    function mostrar() {
      if (!document.body || document.getElementById('apo-cookies-aviso')) return;
      var b = document.createElement('div');
      b.id = 'apo-cookies-aviso';
      b.setAttribute('role', 'dialog');
      b.setAttribute('aria-label', 'Aviso de cookies');
      b.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));' +
        'z-index:2147482000;max-width:560px;margin:0 auto;background:#26374B;color:#fff;border-radius:14px;' +
        'padding:14px 16px;box-shadow:0 8px 24px rgba(0,0,0,.28);font-family:system-ui,-apple-system,sans-serif;' +
        'font-size:13.5px;line-height:1.45;display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;';
      b.innerHTML =
        '<span style="flex:1 1 240px;min-width:200px">Usamos cookies propias y de <b>Google Analytics</b> para ver cómo se usa la web y mejorarla. ' +
        'Las de tu sesión son necesarias. <a href="' + base + 'legal/cookies/" style="color:#fff;text-decoration:underline">Más información</a>.</span>' +
        '<span style="flex:0 0 auto;display:flex;gap:8px;margin-left:auto">' +
        '<button type="button" data-ck="no" style="background:transparent;color:#fff;border:1px solid rgba(255,255,255,.55);border-radius:999px;padding:9px 16px;font:inherit;font-weight:600;cursor:pointer;min-height:40px">Rechazar</button>' +
        '<button type="button" data-ck="si" style="background:#fff;color:#26374B;border:0;border-radius:999px;padding:9px 18px;font:inherit;font-weight:700;cursor:pointer;min-height:40px">Aceptar</button>' +
        '</span>';
      b.addEventListener('click', function (e) {
        var t = e.target;
        if (!t || t.tagName !== 'BUTTON') return;
        var v = t.getAttribute('data-ck');
        guardar(v); quitar();
        if (v === 'si') cargarGA();
      });
      document.body.appendChild(b);
    }

    /* Para un futuro «gestionar cookies» desde la política. */
    window.APOLANA_COOKIES = { abrir: mostrar };

    var elegido = leer();
    if (elegido === 'si') { cargarGA(); }
    else if (elegido === 'no') { /* no se carga nada */ }
    else if (document.body) { mostrar(); }
    else { document.addEventListener('DOMContentLoaded', mostrar); }
  } catch (e) { /* si algo falla, la web sigue igual */ }
})();
