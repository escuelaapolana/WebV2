/* =====================================================================
   Academia · ECOS (Entrenamiento de Carga Objetiva) — motor (30-nov-2026)
   ---------------------------------------------------------------------
   Tabla aprobada por Andrés el 30-nov-2026 (editable en la calculadora,
   se guarda en academia_ecos_config, mig 552):
     · Carrera: minutos de trabajo × factor de zona (zona por %VAM del atleta:
       ritmo escrito ÷ su VAM). Z1 ×1 · Z2 ×2 · Z3 ×3 · Z4 ×4 · Z5 ×6 · Z6 ×8 · Z7 ×10.
     · Velocidad (tacos, lanzados, arrastres, ≥85 % del máximo): ECOS por cada
       100 m. Aceleración/Vmáx 10 · Resistencia a la velocidad 8.
     · Pliometría: por salto o contacto (baja 0,2 · media 0,5 · alta 1).
     · Gimnasio: por serie (máxima 4 · potencia 3 · general 2 · preventivo 1);
       «detalle pendiente» = 40 por sesión, ESTIMADO.
     · Calentamiento por nombres = 20; si trae carrera medida, cuenta esa.
     · Recuperación trotando = Z1; andando o pasiva = 0.
   Lo planificado sale de sesiones.bloques; lo hecho, de lo planificado
   salvo que conste «no hecha» (o «a medias», con su %). Decisión de Andrés
   30-nov: «a veces el atleta no marca la sesión como hecha aunque haya venido».
   Todo lo que se deduce sin dato (ritmo supuesto, VAM por defecto, sesión sin
   detalle) se marca como estimado. Navegador (window.APOLANA_ECOS) y node.
   ===================================================================== */
(function (root) {
  'use strict';

  var TABLA_DEFECTO = {
    version: 1,
    zonas: [
      { id:'Z1', nombre:'Regenerativo',  desde:0,   hasta:60,  factor:1 },
      { id:'Z2', nombre:'Rodaje',        desde:60,  hasta:70,  factor:2 },
      { id:'Z3', nombre:'Tempo',         desde:70,  hasta:80,  factor:3 },
      { id:'Z4', nombre:'Umbral',        desde:80,  hasta:90,  factor:4 },
      { id:'Z5', nombre:'VAM',           desde:90,  hasta:100, factor:6 },
      { id:'Z6', nombre:'Supra-VAM',     desde:100, hasta:110, factor:8 },
      { id:'Z7', nombre:'Láctico',       desde:110, hasta:999, factor:10 }
    ],
    velocidad: {
      vmax: { nombre:'Aceleración y velocidad máxima', desde_pct:95, por100:10 },
      rv:   { nombre:'Resistencia a la velocidad',     desde_pct:85, por100:8 }
    },
    saltos: { baja:0.2, media:0.5, alta:1 },
    gimnasio: { maxima:4, potencia:3, general:2, preventivo:1, sin_detalle:40, circuito_vuelta:6 },
    calentamiento: 20,
    recuperacion: { trote:'Z1', andando:0 },
    supuestos: {
      vam_sin_test: 15,          // km/h, si el atleta no tiene test de VAM
      ritmo_cc: '5:00',          // min/km de un rodaje sin ritmo escrito
      pct_sin_ritmo: 75,         // %VAM de una carrera con metros y sin ritmo ni %
      pct_sprint_lento: 125      // %VAM supuesto de «al 70-84 % del máximo» sin tiempo
    },
    // Palabras → zona, cuando la fila no trae tiempo ni ritmo
    palabras: [
      ['muy suave', 'Z1'], ['regenerativ', 'Z1'], ['trote', 'Z1'],
      ['suave', 'Z2'], ['fácil', 'Z2'], ['facil', 'Z2'], ['cc', 'Z2'], ['rodaje', 'Z2'], ['tirada', 'Z2'],
      ['tempo', 'Z3'], ['medio', 'Z3'], ['progresiv', 'Z3'], ['relajad', 'Z3'], ['suelto', 'Z3'], ['técnica', 'Z3'], ['tecnica', 'Z3'],
      ['umbral', 'Z4'], ['vivo', 'Z4'], ['alegre', 'Z4'],
      ['rápido', 'Z5'], ['rapido', 'Z5']
    ]
  };

  /* ---------- utilidades ---------- */
  function clonar(o){ return JSON.parse(JSON.stringify(o)); }
  // La tabla guardada se completa con la de por defecto (si falta una clave nueva, no rompe)
  function tablaCompleta(t){
    var d = clonar(TABLA_DEFECTO);
    if (!t || typeof t !== 'object') return d;
    Object.keys(t).forEach(function(k){
      if (t[k] && typeof t[k] === 'object' && !Array.isArray(t[k]) && d[k] && typeof d[k] === 'object' && !Array.isArray(d[k])) {
        Object.keys(t[k]).forEach(function(j){
          if (t[k][j] && typeof t[k][j] === 'object' && !Array.isArray(t[k][j]) && d[k][j] && typeof d[k][j] === 'object') d[k][j] = Object.assign(d[k][j], t[k][j]);
          else d[k][j] = t[k][j];
        });
      } else d[k] = t[k];
    });
    return d;
  }
  function num(s){ if (s == null || s === '') return null; var n = Number(String(s).replace(',', '.')); return isNaN(n) ? null : n; }
  function r1(n){ return Math.round(n * 10) / 10; }
  function norm(t){
    return String(t || '').replace(/×/g, 'x').replace(/[–—]/g, '-').replace(/[’`]/g, "'").replace(/′/g, "'").replace(/''/g, '″').replace(/"/g, '″').replace(/\s+/g, ' ').trim();
  }
  // «21″», «21,5″», «1:15», «7:45», «2:08» → segundos
  function seg(t){
    t = String(t || '').trim().replace('″', '');
    var m = /^(\d+):(\d{2}(?:[.,]\d+)?)$/.exec(t);
    if (m) return +m[1] * 60 + num(m[2]);
    var n = num(t); return n;
  }
  function minTxt(s){ return s == null ? '' : String(s).replace(/(\d+)'(\d+)″?/, '$1.$2'); }
  // «3'», «1'30″», «90″», «45″» → minutos
  function minutos(t){
    var m;
    if ((m = /(\d+(?:[.,]\d+)?)\s*'\s*(\d+)\s*″?/.exec(t))) return num(m[1]) + num(m[2]) / 60;
    if ((m = /(\d+(?:[.,]\d+)?)\s*'/.exec(t))) return num(m[1]);
    if ((m = /(\d+(?:[.,]\d+)?)\s*″/.exec(t))) return num(m[1]) / 60;
    return null;
  }
  function ritmoMin(r){ var p = String(r).split(':'); return +p[0] + (+p[1]) / 60; }   // «5:00» → 5

  function zonaPorPct(T, pct){
    var Z = T.zonas;
    for (var i = 0; i < Z.length; i++) if (pct < Z[i].hasta) return Z[i];
    return Z[Z.length - 1];
  }
  function zonaPorId(T, id){ return T.zonas.filter(function(z){ return z.id === id; })[0] || T.zonas[1]; }
  function zonaPorPalabras(T, txt){
    var t = ' ' + String(txt || '').toLowerCase() + ' ';
    for (var i = 0; i < T.palabras.length; i++) {
      var w = T.palabras[i][0];
      if (w === 'cc' ? /\bcc\b/.test(t) : t.indexOf(w) !== -1) return Object.assign({}, zonaPorId(T, T.palabras[i][1]), { palabra:w });
    }
    return null;
  }
  // % del máximo escrito en la fila (no %RM, no % del peso, no %VAM)
  function pctMax(t){
    var m, re = /(\d+)(?:\s*-\s*(\d+))?\s*%(?!\s*(?:rm|de|del|vam))/gi, best = null;
    while ((m = re.exec(t))) {
      var after = t.slice(m.index + m[0].length, m.index + m[0].length + 25).toLowerCase();
      var before = t.slice(Math.max(0, m.index - 30), m.index).toLowerCase();
      if (/peso|trineo|rm\b|de \d/.test(after) || /≈|peso/.test(before)) continue;
      var v = m[2] ? (+m[1] + +m[2]) / 2 : +m[1];
      if (v >= 40 && v <= 100) best = v;
    }
    return best;
  }

  /* ---------- una parte de carrera: distancia (m), tiempo (s) o minutos ----------
     p = { m, s, min, km, ritmo, texto } · devuelve la parte con zona/categoría y ECOS */
  function evalCarrera(p, ctx, txtFila){
    var T = ctx.T, vam = ctx.vam || T.supuestos.vam_sin_test, vamEst = !ctx.vam;
    var tl = String(txtFila || '').toLowerCase(), pct = p.pct != null ? p.pct : pctMax(txtFila || '');
    var out = { tipo:'carrera', desc:p.texto || '', estimado:false, ecos:0 };
    var velKw = /tacos|salidas?\b|flying|lanzad|arrastre|trineo|tres apoyos|saliendo de pie|\bde pie\b|vallas?\b|velocidad máxima|competici/.test(tl);
    // 1) velocidad: por metros
    if (p.m != null && !p.km && (velKw || (pct != null && pct >= T.velocidad.rv.desde_pct))) {
      var V = T.velocidad, cat = (pct == null && velKw) || (pct != null && pct >= V.vmax.desde_pct) ? 'vmax' : (pct != null && pct >= V.rv.desde_pct ? 'rv' : 'vmax');
      if (/competici/.test(tl) && p.m > 100) cat = 'rv';
      out.tipo = 'velocidad'; out.cat = cat; out.cantidad = p.m; out.unidad = 'm'; out.factor = V[cat].por100;
      out.ecos = p.m / 100 * V[cat].por100;
      out.porque = V[cat].nombre + (pct != null ? ' (' + pct + ' %)' : '') + ' · ' + p.m + ' m × ' + V[cat].por100 + '/100 m';
      if (p.estimado) { out.estimado = true; out.porque += ' · metros estimados'; }
      return out;
    }
    // 2) tiempo conocido → %VAM
    var minT = null, ritmoTxt = '';
    if (p.s != null && p.m != null) { minT = p.s / 60; }
    else if (p.min != null) minT = p.min;
    else if (p.km != null && p.ritmo) { minT = p.km * ritmoMin(p.ritmo); ritmoTxt = p.ritmo + '/km'; }
    var kmh = null;
    if (p.s != null && p.m != null && p.s > 0) kmh = (p.m / 1000) / (p.s / 3600);
    else if (p.ritmo) kmh = 60 / ritmoMin(p.ritmo);
    var z = null, est = false, por = '';
    if (kmh != null) {
      var pv = kmh / vam * 100; z = zonaPorPct(T, pv);
      por = Math.round(pv) + ' % VAM' + (vamEst ? ' (VAM supuesta ' + String(vam).replace('.', ',') + ')' : '');
      if (vamEst) est = true;
    } else {
      z = (p.propio && zonaPorPalabras(T, p.texto)) || zonaPorPalabras(T, (p.texto || '') + ' ' + tl);
      if (z) por = 'por la palabra «' + (z.palabra === 'cc' ? 'CC' : z.palabra) + '»';
      else if (pct != null) { z = zonaPorPct(T, T.supuestos.pct_sprint_lento); est = true; por = pct + ' % del máximo sin tiempo: ' + T.supuestos.pct_sprint_lento + ' % VAM supuesto'; }
      else { z = zonaPorPct(T, T.supuestos.pct_sin_ritmo); est = true; por = 'sin ritmo: ' + T.supuestos.pct_sin_ritmo + ' % VAM supuesto'; }
    }
    if (minT == null) {
      // metros o km sin tiempo: a la velocidad de esa zona
      var dist = p.m != null ? p.m / 1000 : p.km;
      if (dist == null) { out.tipo = 'sin_leer'; out.porque = 'No se sabe cuánto dura.'; return out; }
      var pctZ = Math.min(z.desde + (Math.min(z.hasta, z.desde + 20) - z.desde) / 2, 130);
      if (p.km != null && !p.m && z.id === 'Z2') { minT = p.km * ritmoMin(T.supuestos.ritmo_cc); por += ' · a ' + T.supuestos.ritmo_cc + '/km supuesto'; }
      else { minT = dist / (vam * pctZ / 100) * 60; por += ' · a ' + Math.round(pctZ) + ' % VAM supuesto'; }
      est = true;
    }
    out.zona = z.id; out.zonaNombre = z.nombre; out.cantidad = r1(minT); out.unidad = 'min'; out.factor = z.factor;
    out.ecos = minT * z.factor; out.estimado = est || !!p.estimado;
    out.porque = z.id + ' ' + z.nombre + ' (' + por + ') · ' + String(r1(minT)).replace('.', ',') + ' min × ' + z.factor + (ritmoTxt ? ' · a ' + ritmoTxt : '');
    return out;
  }

  /* ---------- descanso: trotando = Z1 por cada hueco; andando o pasivo = 0 ---------- */
  function evalDescanso(desc, huecos, ctx, huecosEntre, descEntre){
    var T = ctx.T, P = [];
    function uno(d, n, que){
      if (!d || n <= 0) return;
      var dl = d.toLowerCase(), mi = minutos(d), mt = /(\d+)\s*m\s*trot/.exec(dl);
      var trote = /trot/.test(dl) && !/^\s*\d[^,]*andando\b(?!.*trot)/.test(dl);
      if (/andando o trotando/.test(dl)) trote = false;
      if (!trote) return;
      if (mi == null && mt) mi = +mt[1] / 1000 / (ctx.vam || T.supuestos.vam_sin_test) / 0.55 * 60;
      if (mi == null) return;
      var z = zonaPorId(T, T.recuperacion.trote);
      P.push({ tipo:'recuperacion', desc:'Recuperación ' + que + ' trotando', zona:z.id, zonaNombre:z.nombre, cantidad:r1(mi * n), unidad:'min', factor:z.factor, ecos:mi * n * z.factor,
               porque:n + ' × ' + String(r1(mi)).replace('.', ',') + ' min trotando · ' + z.id + ' × ' + z.factor, estimado:false });
    }
    uno(desc, huecos, '');
    uno(descEntre, huecosEntre, 'entre bloques');
    return P;
  }

  /* ---------- lector de una fila ---------- */
  var RE_SALTOS = /\b(saltos?|pogos?|drop jump|cmj|multisaltos?|batidas?|triples?|comba)\b/i;
  var RE_GYM_BLOQUE = /gimnasio|fuerza|preventiv|bal[oó]n|lanzador|core/i;
  var RE_PREV = /n[oó]rdic|copenhague|s[oó]leo|tibial|psoas|curl isquio|dead bug|aducci|plancha|core|gemelo(?! reactivo)|puente de gl|isom|preventiv/i;
  var RE_SIN_CARGA = /^(movilidad|core|gomas|t[eé]cnica|roller|movilidad vallas|estiramientos?|arqueo|marcar|flop|rodar|puente cogiendo|calentamiento|[\d\-' ]*de arqueo|y poco m[aá]s)/i;

  function leerFila(texto, ctx){
    ctx = ctx || {};
    var T = ctx.T || TABLA_DEFECTO, et = String(ctx.etiqueta || ''), etl = et.toLowerCase();
    ctx = Object.assign({}, ctx, { T:T });
    var t0 = norm(texto), t = t0, m;
    var R = { texto:t0, tipo:'nota', partes:[], ecos:0, estimado:false };
    if (!t) return R;
    // calzado y descanso
    t = t.replace(/\s[CZ]\s*$/, '').trim();
    var desc = '', descEntre = '';
    if (t.indexOf('//') !== -1) { desc = t.slice(t.indexOf('//') + 2).trim().replace(/\s[CZ]\s*$/, ''); t = t.slice(0, t.indexOf('//')).trim(); }
    if ((m = /^(.*?)\s+(?:dentro)\s+y\s+(.*?)\s+entre\s+(?:bloques|series)/i.exec(desc))) { descEntre = m[2]; desc = m[1]; }
    else if ((m = /^(.*?)\s+y\s+(.*?)\s+entre\s+(?:bloques|series)/i.exec(desc))) { descEntre = m[2]; desc = m[1]; }
    var tl = t.toLowerCase();
    function fin(tipo){ R.tipo = tipo; R.ecos = R.partes.reduce(function(a, p){ return a + (p.ecos || 0); }, 0); R.estimado = R.partes.some(function(p){ return p.estimado; }); return R; }

    // 0) competición
    if (/competici/i.test(etl) && (m = /^(\d+)\s*m?\b/.exec(t))) {
      R.partes.push(Object.assign(evalCarrera({ m:+m[1], texto:t }, ctx, 'competición ' + t), { estimado:true }));
      R.partes[0].porque += ' · competición: se cuenta la distancia de la prueba (estimado)';
      return fin('velocidad');
    }
    // 1) gimnasio sin detalle
    if (/detalle pendiente/i.test(t)) {
      var G = T.gimnasio, f = /suave/i.test(t) ? 0.5 : /descarga/i.test(t) ? 0.7 : /moderad/i.test(t) ? 0.8 : 1;
      R.partes.push({ tipo:'gimnasio', cat:'sin_detalle', desc:t, cantidad:1, unidad:'sesión', factor:G.sin_detalle * f, ecos:G.sin_detalle * f, estimado:true,
        porque:'Sesión sin detalle: ' + G.sin_detalle + ' por sesión' + (f !== 1 ? ' × ' + String(f).replace('.', ',') + ' (' + (f === 0.5 ? 'suave' : f === 0.7 ? 'descarga' : 'moderada') + ')' : '') + ' (estimado)' });
      return fin('gimnasio');
    }
    // 2) sin carga: movilidad, core, técnica sin cantidad, roller…
    if (RE_SIN_CARGA.test(t) && !/\d+\s*x\s*\d+\s*m\b|\d+\s*x\s*\d{2,}/.test(t)) return fin('sin_carga');
    // 3) circuitos «2 vueltas del circuito», «3 vueltas: a + b + c»
    if ((m = /^(\d+)\s*vueltas?\s*(?:del\s+circuito|de\s+circuito)/i.exec(t))) {
      var cv = T.gimnasio.circuito_vuelta;
      R.partes.push({ tipo:'gimnasio', cat:'general', desc:t, cantidad:+m[1], unidad:'vueltas', factor:cv, ecos:+m[1] * cv, estimado:true, porque:m[1] + ' vueltas × ' + cv + ' por vuelta (estimado)' });
      return fin('gimnasio');
    }
    if ((m = /^(\d+)\s*vueltas?\s*:\s*(.+)$/i.exec(t))) {
      var nv = +m[1];
      m[2].split('+').forEach(function(x){ x = x.trim(); var c = catGym(x, 0, T, etl);
        R.partes.push({ tipo:'gimnasio', cat:c, desc:x, cantidad:nv, unidad:'series', factor:T.gimnasio[c], ecos:nv * T.gimnasio[c], porque:nv + ' series × ' + T.gimnasio[c] + ' (' + c + ')' }); });
      return fin('gimnasio');
    }
    // 4) saltos y pliometría
    var esSalto = (RE_SALTOS.test(t) && !/^[a-záéíóúñ]+.*\d+\s*x\s*\d+/i.test(t.replace(/^(pogos?[^\d]*|saltos?[^\d]*|salto sobre vallas[^\d]*)/i, ''))) || /^\d+\s*x\s*\d+\s*x\s*\d+\s*vallas altas/i.test(t);
    if (/^(b[uú]lgaras|sentadilla|pistol|step|gemelo)/i.test(t)) esSalto = false;
    if (esSalto) {
      var n = saltosDe(t);
      if (n != null) {
        var cs = /drop|triple|foso|una pierna|unilateral|multisalto|completos?|carrera corta|carrera completa/i.test(t) ? 'alta' : /pogo|comba/i.test(t) ? 'baja' : 'media';
        if (/suaves?/i.test(t) && cs === 'media') cs = 'baja';
        var partes = [];
        // «4x(3 saltos a pies juntos + 1 triple)»: el triple aparte (3 apoyos, alta)
        if ((m = /^(\d+)\s*x\s*\(\s*(\d+)\s*saltos?[^+]*\+\s*(\d+)\s*triples?/i.exec(t))) {
          partes.push({ n:+m[1] * +m[2], cat:/foso/.test(tl) && false ? 'alta' : 'media', d:(+m[1] * +m[2]) + ' saltos a pies juntos' });
          partes.push({ n:+m[1] * +m[3] * 3, cat:'alta', d:(+m[1] * +m[3]) + ' triples (3 apoyos cada uno)' });
        } else partes.push({ n:n.n, cat:cs, d:n.d });
        partes.forEach(function(x){ var fs = T.saltos[x.cat];
          R.partes.push({ tipo:'saltos', cat:x.cat, desc:x.d, cantidad:x.n, unidad:'saltos', factor:fs, ecos:x.n * fs, estimado:!!n.est, porque:x.n + ' saltos × ' + String(fs).replace('.', ',') + ' (' + x.cat + ')' + (n.est ? ' · número estimado' : '') }); });
        return fin('saltos');
      }
    }
    // 5) balón medicinal / lanzador / gimnasio que empieza por número («3x3 rotacional por lado»)
    if ((/bal[oó]n|lanzador|gimnasio|fuerza/i.test(etl) && (m = /^(\d+)\s*x\s*(\d+)\b(?!\s*m\b)(?!\s*(?:en|tacos|flying))/i.exec(t)) && +m[2] < 20) ||
        (/bal[oó]n|lanzamiento/i.test(t) && (m = /(\d+)\s*x\s*(\d+)\b(?!\s*m\b)/i.exec(t)) && +m[2] < 20)) {
      var lado = /por lado|\/lado|cada lado/i.test(t) ? 2 : 1, c5 = catGym(t, +m[2], T, etl), s5 = +m[1] * lado;
      R.partes.push({ tipo:'gimnasio', cat:c5, desc:t, cantidad:s5, unidad:'series', factor:T.gimnasio[c5], ecos:s5 * T.gimnasio[c5], porque:s5 + ' series × ' + T.gimnasio[c5] + ' (' + c5 + ')' + (lado === 2 ? ' · por lado' : '') });
      return fin('gimnasio');
    }
    // 6) carrera
    var C = leerCarrera(t, ctx);
    if (C) {
      C.partes.forEach(function(p){ R.partes.push(evalCarrera(p, ctx, t)); });
      evalDescanso(desc, C.huecos, ctx, C.huecosEntre, descEntre).forEach(function(p){ R.partes.push(p); });
      if (C.completar) R.completar = C.completar;
      var vel = R.partes.some(function(p){ return p.tipo === 'velocidad'; }), car = R.partes.some(function(p){ return p.tipo === 'carrera'; });
      return fin(vel && !car ? 'velocidad' : 'carrera');
    }
    // 7) gimnasio «Ejercicio NxM …» (también con «Nombre: …»)
    if ((m = /^([a-záéíóúñ][^0-9]{2,80}?)\s+(\d+)\s*x\s*(\d+)(?:\s*-\s*(\d+))?/i.exec(t))) {
      var lado2 = /por lado|\/lado|cada lado|por pierna|\/pierna/i.test(t) && /cop|lado/i.test(t) ? 2 : 1;
      var c7 = catGym(t, +m[3], T, etl), s7 = +m[2] * lado2;
      R.partes.push({ tipo:'gimnasio', cat:c7, desc:t, cantidad:s7, unidad:'series', factor:T.gimnasio[c7], ecos:s7 * T.gimnasio[c7], porque:s7 + ' series × ' + T.gimnasio[c7] + ' (' + c7 + ')' + (lado2 === 2 ? ' · por lado' : '') });
      // «Sóleo 2×10 + tibial 2×12»: cada ejercicio con su serie
      var mas = t.slice(m[0].length).match(/\+\s*([a-záéíóúñ][^0-9+]{1,40}?)\s+(\d+)\s*x\s*(\d+)/gi);
      (mas || []).forEach(function(x){ var q = /\+\s*([a-záéíóúñ][^0-9+]{1,40}?)\s+(\d+)\s*x\s*(\d+)/i.exec(x), cq = catGym(q[1], +q[3], T, etl);
        R.partes.push({ tipo:'gimnasio', cat:cq, desc:q[1] + ' ' + q[2] + 'x' + q[3], cantidad:+q[2], unidad:'series', factor:T.gimnasio[cq], ecos:+q[2] * T.gimnasio[cq], porque:q[2] + ' series × ' + T.gimnasio[cq] + ' (' + cq + ')' }); });
      return fin('gimnasio');
    }
    // 8) líneas sueltas en bloques de fuerza/preventivos sin número → sin carga
    if (/^(roller|movilidad|core suave|t[eé]cnica)/i.test(t)) return fin('sin_carga');
    // ¿parece trabajo? (series, distancias, minutos) → sin leer; si no, es una nota
    if (/\d+\s*x\s*\d|\d+\s*(m|km|')\b|\d+'/.test(t) && !/^ritmo\s*:/i.test(t)) { R.porque = 'No se ha podido leer: revisa la escritura.'; return fin('sin_leer'); }
    if (/^(disco|martillo|jabalina|peso\b|lanzamientos?)/i.test(t) || /lanzamientos/i.test(etl)) { R.porque = 'Lanzamientos sin cantidades (intentos, implemento): no se puede calcular.'; return fin('sin_leer'); }
    if (/^t[eé]cnica/i.test(t)) return fin('sin_carga');
    return fin('nota');
  }

  function catGym(t, reps, T, etl){
    var tl = String(t || '').toLowerCase();
    if (/bal[oó]n|lanzador/.test(etl || '') || /bal[oó]n|lanzamient|rotacional/.test(tl)) return 'potencia';
    if (RE_PREV.test(tl) && !/reactivo/.test(tl)) return 'preventivo';
    var pc = /(\d+)(?:\s*-\s*(\d+))?\s*%/.exec(tl), p = pc ? (pc[2] ? (+pc[1] + +pc[2]) / 2 : +pc[1]) : null;
    if (/cargadas? unilateral|poco peso/.test(tl)) return 'potencia';
    if (/cargada|arrancada|olímp|olimp/.test(tl) && (p == null || p >= 70)) return 'maxima';
    if (reps && reps <= 5 && (p == null ? /\d\s*kg/.test(tl) : p >= 70) && !/lo m[aá]s r[aá]pida posible/.test(tl)) return 'maxima';
    if (/salto|r[aá]pid|reactiv|potencia|pliom/.test(tl)) return 'potencia';
    return 'general';
  }

  // cuántos saltos o contactos
  function saltosDe(t){
    var m;
    if ((m = /^(\d+)\s*x\s*(\d+)\s*x\s*(\d+)/i.exec(t))) return { n:+m[1] * +m[2] * +m[3], d:t };
    if ((m = /^(\d+)\s*x\s*\(\s*(\d+)/i.exec(t))) return { n:+m[1] * +m[2], d:t };
    if ((m = /^(\d+)\s*x\s*(\d+)/i.exec(t))) return { n:+m[1] * +m[2], d:t };
    if ((m = /(\d+)\s*x\s*(\d+)\s*(?:saltos|contactos)?/i.exec(t))) return { n:+m[1] * +m[2], d:t };
    if ((m = /\((\d+)\s*vallas?\)\s*(\d+)\s*pasadas/i.exec(t))) return { n:+m[1] * +m[2], d:t };
    if ((m = /^(\d+)(?:\s*-\s*(\d+))?\s+(saltos?|batidas?)/i.exec(t)) || (m = /:\s*(\d+)(?:\s*-\s*(\d+))?\s+(saltos?|batidas?)/i.exec(t))) return { n:m[2] ? Math.round((+m[1] + +m[2]) / 2) : +m[1], d:t, est:!!m[2] };
    if (/^cmj$/i.test(t.trim())) return { n:3, d:'CMJ (3 saltos supuestos)', est:true };
    return null;
  }

  /* ---------- carrera: devuelve las partes (m, s, min, km) y los huecos de descanso ---------- */
  function tiemposLista(s){
    // «52″ / 33″ / 16″» · «1:20 / 47″» · «16″ / 33″ / 51,5″ / 1:15 …»
    return String(s).split('/').map(function(x){ var q = /(\d+:\d{2}(?:[.,]\d+)?|\d+(?:[.,]\d+)?\s*″)/.exec(x); return q ? seg(q[1]) : null; });
  }
  function enTiempos(t){
    var rg = /\ben\s+(\d+(?:[.,]\d+)?)\s*-\s*(\d+(?:[.,]\d+)?)\s*″/.exec(t);
    if (rg) return [(num(rg[1]) + num(rg[2])) / 2];
    var ls = /((?:\d+:\d{2}(?:[.,]\d+)?|\d+(?:[.,]\d+)?\s*″)(?:\s*\/\s*(?:\d+:\d{2}(?:[.,]\d+)?|\d+(?:[.,]\d+)?\s*″)){1,})/.exec(t);
    if (!/\ben\s+\d/.test(t) && ls) return tiemposLista(ls[1]);
    var m = /\ben\s+((?:\d+:\d{2}(?:[.,]\d+)?|\d+(?:[.,]\d+)?\s*″)(?:\s*(?:\/|-)\s*(?:\d+:\d{2}(?:[.,]\d+)?|\d+(?:[.,]\d+)?\s*″?))*)/i.exec(t);
    if (!m) return null;
    var txt = m[1];
    if (/^\s*[\d,.]+\s*-\s*[\d,.]+/.test(txt) && txt.indexOf('/') === -1) {   // «36-37″»: rango → la media
      var r = /([\d,.]+)\s*-\s*([\d,.]+)/.exec(txt); return [(num(r[1]) + num(r[2])) / 2];
    }
    return tiemposLista(txt);
  }
  function ritmoKm(t){ var m = /(\d+:\d{2})\s*(?:-\s*(\d+:\d{2}))?\s*\/\s*km/.exec(t); if (!m) return null; if (!m[2]) return m[1];
    var a = ritmoMin(m[1]), b = ritmoMin(m[2]), x = (a + b) / 2, mm = Math.floor(x), ss = Math.round((x - mm) * 60); return mm + ':' + (ss < 10 ? '0' : '') + ss; }

  function leerCarrera(t, ctx){
    var m, P = [], huecos = 0, huecosEntre = 0, tl = t.toLowerCase();
    var pct = pctMax(t);
    // «Completar 12 km del día a 4:50-5:15/km»: lo que falte de la sesión, se calcula después
    if ((m = /^completar\s+(\d+(?:[.,]\d+)?)\s*km/i.exec(t))) return { partes:[], huecos:0, completar:{ km:num(m[1]), ritmo:ritmoKm(t) } };
    // «4' y 5x400 …»: el prefijo de minutos se ignora (cuenta lo medible)
    t = t.replace(/^\d+'\s*y\s+/, '');
    // Fartlek / «N veces (a + b + c)»
    if ((m = /(\d+)\s*veces\s*\(?([^)]*)\)?/i.exec(t)) && /'/.test(m[2])) {
      var nv = +m[1];
      m[2].split('+').forEach(function(x){ x = x.trim(); var mi = minutos(x); if (mi == null) return;
        if (/andando/i.test(x)) return; P.push({ min:mi * nv, texto:nv + ' × ' + x, propio:true }); });
      return P.length ? { partes:P, huecos:0 } : null;
    }
    // «Pirámide 100-200-…-100 en t1 / t2 / …»
    if ((m = /^pir[aá]mide\s+((?:\d+\s*-\s*)+\d+)/i.exec(t))) {
      var ds = m[1].split('-').map(function(x){ return +x.trim(); }), ts = enTiempos(t.slice(m[0].length)) || [];
      if (ts.length === 1 && ds.length > 1) ts = [];
      ds.forEach(function(d, i){ P.push({ m:d, s:ts[i] != null ? ts[i] : null, texto:d + ' m' + (ts[i] != null ? ' en ' + ts[i] + '″' : ''), pct:pct }); });
      return { partes:P, huecos:ds.length - 1 };
    }
    // «4 bloques: 20 m arrastre + 30 m libre»
    if ((m = /^(\d+)\s*bloques?\s*:\s*(.+)$/i.exec(t))) {
      var nb = +m[1], partesB = m[2].split('+').map(function(x){ return x.trim(); });
      if (partesB.every(function(x){ return /^\d+\s*m\b/.test(x); })) {
        var tot = partesB.reduce(function(a, x){ return a + +/^(\d+)/.exec(x)[1]; }, 0);
        P.push({ m:nb * tot, texto:nb + ' × (' + partesB.join(' + ') + ')', pct:pct });
        return { partes:P, huecos:0 };
      }
    }
    // «N x (M x D en t)» · «N x (a + b + c) en t1 / t2 / t3» · «N x (3' trote + 1' andando)»
    if ((m = /^(\d+)\s*x\s*\(([^)]*)\)\s*(.*)$/i.exec(t))) {
      var N = +m[1], dentro = m[2], resto = m[3];
      var sx = /^(\d+)\s*x\s*(\d+)\s*(?:m\b)?\s*(.*)$/i.exec(dentro.trim());
      if (sx) {
        var tt = enTiempos(sx[3]) || enTiempos(resto) || [];
        P.push({ m:+sx[2] * +sx[1] * N, s:tt[0] != null ? tt[0] * +sx[1] * N : null, texto:N + ' × ' + sx[1] + ' × ' + sx[2] + ' m', pct:pct });
        return { partes:P, huecos:N * (+sx[1] - 1), huecosEntre:N - 1 };
      }
      var piezas = dentro.split('+').map(function(x){ return x.trim(); });
      if (piezas.every(function(x){ return /^\d+\s*(m\b)?$/.test(x); })) {
        var tt2 = enTiempos(resto) || [];
        piezas.forEach(function(x, i){ var d = +/^(\d+)/.exec(x)[1]; P.push({ m:d * N, s:tt2[i] != null ? tt2[i] * N : null, texto:N + ' × ' + d + ' m' + (tt2[i] != null ? ' en ' + tt2[i] + '″' : ''), pct:pct }); });
        return { partes:P, huecos:N * (piezas.length - 1), huecosEntre:N - 1 };
      }
      if (piezas.some(function(x){ return /'/.test(x); })) {
        piezas.forEach(function(x){ var mi = minutos(x); if (mi == null || /andando/i.test(x) && !/trot/i.test(x)) return; P.push({ min:mi * N, texto:N + ' × ' + x, propio:true }); });
        return P.length ? { partes:P, huecos:0 } : null;
      }
      return null;
    }
    // «N x M x D»
    if ((m = /^(\d+)\s*x\s*(\d+)\s*x\s*(\d+)\s*(?:m\b)?\s*(.*)$/i.exec(t)) && +m[3] >= 20) {
      var t3 = enTiempos(m[4]) || [];
      P.push({ m:+m[1] * +m[2] * +m[3], s:t3[0] != null ? t3[0] * +m[1] * +m[2] : null, texto:m[1] + ' × ' + m[2] + ' × ' + m[3] + ' m', pct:pct });
      return { partes:P, huecos:+m[1] * (+m[2] - 1), huecosEntre:+m[1] - 1 };
    }
    // «N x minutos» («5x1' vivo pero controlado»)
    if ((m = /^(\d+)\s*x\s*(\d+(?:[.,]\d+)?)\s*'\s*(.*)$/i.exec(t))) {
      P.push({ min:+m[1] * num(m[2]), texto:t });
      return { partes:P, huecos:+m[1] - 1 };
    }
    // lanzados: «3x60 flying (30+30) en 3,35″», «3x flying 30 (20+30)», «4x30 flying (20+30)»
    if ((m = /^(\d+)\s*x\s*(?:(\d+)\s*m?\s*)?(?:flying|lanzados?)\s*(\d+)?\s*(?:\(\s*(\d+)\s*\+\s*(\d+)\s*\))?/i.exec(t))) {
      var per = m[4] && m[5] ? +m[4] + +m[5] : +(m[2] || m[3] || 0);
      if (per) { P.push({ m:+m[1] * per, texto:m[1] + ' × ' + per + ' m (con la entrada)', pct:pct }); return { partes:P, huecos:+m[1] - 1 }; }
    }
    // vallas: «3x5 vallas 0,99 desde tacos», «2x60 m vallas», «4 salidas de tacos hasta la 2.ª valla»
    if ((m = /^(\d+)\s*x\s*(\d+)\s*vallas/i.exec(t)) || (m = /(\d+)\s*x\s*(\d+)\s*m\s*vallas/i.exec(t)) || (m = /^(\d+)\s*salidas?.*?hasta la (\d+)/i.exec(t))) {
      var esM = /\d+\s*m\s*vallas/i.test(m[0]), nV = +m[2], dist = esM ? nV : Math.round(13.72 + (nV - 1) * 8.5 + 5);
      P.push({ m:+m[1] * dist, texto:m[1] + ' × ' + (esM ? dist + ' m de vallas' : nV + ' vallas (≈' + dist + ' m)'), pct:pct, estimado:!esM });
      return { partes:P, huecos:+m[1] - 1 };
    }
    // «N x D …» (distancia; D ≥ 20)
    if ((m = /^(\d+)\s*x\s*(\d+)\s*(?:m\b)?\s*(.*)$/i.exec(t)) && +m[2] >= 20) {
      var tN = enTiempos(m[3]) || [], ts2 = tN[0];
      // «8x200 en 34″» vs «5x1000 en 3:50»: el tiempo es de cada repetición
      P.push({ m:+m[1] * +m[2], s:ts2 != null ? ts2 * +m[1] : null, texto:m[1] + ' × ' + m[2] + ' m' + (ts2 != null ? ' en ' + String(ts2).replace('.', ',') + ' s' : ''), pct:pct });
      return { partes:P, huecos:+m[1] - 1 };
    }
    // «1x250 en 33,3″» ya entra arriba; «200 + 150 + 100»
    if (/^\d+\s*(m\b)?\s*\+/.test(t) && t.split('+').every(function(x){ return /^\s*\d+/.test(x); })) {
      t.split('+').forEach(function(x){ P.push({ m:+/^\s*(\d+)/.exec(x)[1], texto:x.trim(), pct:pct }); });
      return { partes:P, huecos:P.length - 1 };
    }
    // «11 km CC a 4:50-5:15/km», «Tirada 10 km CC fácil», «3 km en 11:30»
    if ((m = /^(?:tirada\s+(?:de\s+)?)?(\d+(?:[.,]\d+)?)\s*km\b(.*)$/i.exec(t))) {
      var km = num(m[1]), rit = ritmoKm(t), te = /\ben\s+(\d+:\d{2})/.exec(m[2]);
      if (te && !rit) { var sTot = seg(te[1]); P.push({ m:km * 1000, s:sTot, texto:t, km:null }); }
      else P.push({ km:km, ritmo:rit, texto:t });
      return { partes:P, huecos:0 };
    }
    // «45' CC …», «20' trote con 5 cambios», «75' CC fácil», «25' CC fácil»
    if ((m = /(?:^|:\s*)(\d+(?:[.,]\d+)?)(?:\s*-\s*(\d+(?:[.,]\d+)?))?\s*'\s*(cc|trote|rodaje|carrera continua|de carrera)\b/i.exec(t))) {
      var mi2 = m[2] ? (num(m[1]) + num(m[2])) / 2 : num(m[1]), rit2 = ritmoKm(t);
      P.push(rit2 ? { min:mi2, ritmo:rit2, texto:t } : { min:mi2, texto:t });
      return { partes:P, huecos:0 };
    }
    // «4 salidas de tacos …» sin distancia: no se sabe
    // «1 x D» sin x: «800 m · …» (competición, ya tratada)
    return null;
  }

  /* ---------- una sesión entera ----------
     ses = { bloques:[{etiqueta, filas:[{ejercicio, detalle}]}] } · ctx = { T, vam } */
  function leerSesion(ses, ctx){
    ctx = Object.assign({}, ctx || {}); ctx.T = tablaCompleta(ctx.T);
    var T = ctx.T, S = { bloques:[], ecos:0, ecosEstimado:0, porTipo:{}, sinLeer:0, filas:0 };
    var completar = null;
    (ses && ses.bloques || []).forEach(function(b){
      var et = b.etiqueta || '', B = { etiqueta:et, filas:[], ecos:0, estimado:false };
      var esCal = /calentamiento/i.test(et);
      (b.filas || []).forEach(function(f){
        var txt = [f.ejercicio, f.series && f.distancia ? f.series + 'x' + f.distancia : '', f.detalle].filter(Boolean).join(' ');
        var F = leerFila(txt, Object.assign({}, ctx, { etiqueta:et }));
        if (esCal && F.tipo !== 'carrera' && F.tipo !== 'velocidad') { F.tipo = 'sin_carga'; F.partes = []; F.ecos = 0; }
        if (F.completar) completar = F;
        B.filas.push(F);
      });
      // calentamiento por nombres → fijo; con carrera medida, la medida
      if (esCal) {
        var medida = B.filas.filter(function(F){ return F.partes.length; });
        if (!medida.length && B.filas.length) B.filas.push({ texto:'Calentamiento (por nombres)', tipo:'calentamiento', partes:[{ tipo:'calentamiento', desc:'Calentamiento', cantidad:1, unidad:'bloque', factor:T.calentamiento, ecos:T.calentamiento, porque:'Calentamiento escrito por nombres: ' + T.calentamiento + ' fijos' }], ecos:T.calentamiento, estimado:false, fijo:true });
      }
      S.bloques.push(B);
    });
    // metros de carrera ya contados en la sesión (para «Completar N km del día»)
    if (completar) {
      var ya = 0;
      S.bloques.forEach(function(B){ B.filas.forEach(function(F){ if (F === completar) return; F.partes.forEach(function(p){ ya += metrosParte(p, ctx); }); }); });
      var falta = Math.max(0, completar.completar.km * 1000 - ya);
      var p = evalCarrera({ km:falta / 1000, ritmo:completar.completar.ritmo || null, texto:'resto hasta ' + completar.completar.km + ' km' }, ctx, completar.completar.ritmo ? '' : 'rodaje');
      p.desc = 'Resto hasta ' + String(completar.completar.km).replace('.', ',') + ' km: ' + String(r1(falta / 1000)).replace('.', ',') + ' km (ya hay ' + String(r1(ya / 1000)).replace('.', ',') + ' km en la sesión)';
      if (!completar.completar.ritmo) p.estimado = true;
      completar.partes = [p]; completar.tipo = 'carrera';
      completar.ecos = p.ecos; completar.estimado = p.estimado;
    }
    S.bloques.forEach(function(B){
      B.filas.forEach(function(F){
        S.filas++;
        if (F.tipo === 'sin_leer') S.sinLeer++;
        F.partes.forEach(function(p){
          S.ecos += p.ecos; if (p.estimado) S.ecosEstimado += p.ecos;
          var k = p.tipo === 'recuperacion' ? 'carrera' : p.tipo;
          S.porTipo[k] = (S.porTipo[k] || 0) + p.ecos;
          if (p.zona) { S.porZona = S.porZona || {}; S.porZona[p.zona] = (S.porZona[p.zona] || 0) + p.ecos; }
          B.ecos += p.ecos; if (p.estimado) B.estimado = true;
        });
      });
    });
    S.ecos = Math.round(S.ecos); S.ecosEstimado = Math.round(S.ecosEstimado);
    return S;
  }
  // metros aproximados de una parte de carrera (para «Completar N km»)
  function metrosParte(p, ctx){
    if (p.tipo === 'velocidad') return p.cantidad || 0;
    if ((p.tipo === 'carrera' || p.tipo === 'recuperacion') && p.unidad === 'min') {
      var T = ctx.T, vam = ctx.vam || T.supuestos.vam_sin_test, z = zonaPorId(T, p.zona), pz = Math.min(z.desde + (Math.min(z.hasta, z.desde + 20) - z.desde) / 2, 130);
      return p.cantidad * vam * pz / 100 / 60 * 1000;
    }
    return 0;
  }

  /* ---------- lo hecho: lo planificado salvo «no hecha» / ausencia / «a medias» ----------
     info = { futura, ausente, reg:{estado, completado_pct, series_previstas, series_hechas}, regEnt:{estado, completado_pct} }
     devuelve { factor:0..1, estado:'hecha'|'sin_confirmar'|'no_hecha'|'a_medias'|'ausente'|'futura', porque } */
  function realizado(info){
    info = info || {};
    if (info.futura) return { factor:null, estado:'futura', porque:'Aún no ha llegado.' };
    var re = info.regEnt, r = info.reg;
    // lo del entrenador manda sobre lo del atleta
    var fuente = re && re.estado ? re : r && r.estado ? r : null, quien = fuente === re ? 'el entrenador' : 'el atleta';
    if (fuente && fuente.estado === 'no_hecho') return { factor:0, estado:'no_hecha', porque:'Marcada «no hecha» por ' + quien + '.' };
    if (info.ausente) return { factor:0, estado:'ausente', porque:'Ausencia apuntada ese día.' };
    if (fuente && fuente.estado === 'a_medias') {
      var pc = fuente.completado_pct != null ? fuente.completado_pct : (fuente.series_previstas ? Math.round((fuente.series_hechas || 0) / fuente.series_previstas * 100) : null);
      if (pc == null) return { factor:0.5, estado:'a_medias', porque:'«A medias» sin porcentaje: se cuenta la mitad (estimado).', estimado:true };
      return { factor:pc / 100, estado:'a_medias', porque:'«A medias» (' + pc + ' %), según ' + quien + '.' };
    }
    if (fuente && fuente.estado === 'completo') return { factor:1, estado:'hecha', porque:'Completa, según ' + quien + '.' };
    return { factor:1, estado:'sin_confirmar', porque:'Sin feedback: se da por hecha lo planificado.' };
  }

  /* ---------- semanas y carga aguda / crónica ----------
     dias = [{ fecha:'YYYY-MM-DD', plan, hecho|null }] → por semana (lunes) */
  function lunes(iso){ var p = iso.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function sumarDias(iso, n){ var p = iso.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function semanas(dias, desde, hasta){
    var W = {}, L = [];
    for (var w = lunes(desde); w <= hasta; w = sumarDias(w, 7)) { W[w] = { lunes:w, plan:0, hecho:0, hechoPrev:0, futuroPlan:0, estimado:0, nSes:0, sinConfirmar:0, noHechas:0 }; L.push(W[w]); }
    dias.forEach(function(d){
      var w = W[lunes(d.fecha)]; if (!w) return;
      w.plan += d.plan || 0; w.nSes++; w.estimado += d.estimado || 0;
      if (d.hecho == null) w.futuroPlan += d.plan || 0; else w.hecho += d.hecho;
      if (d.estado === 'sin_confirmar') w.sinConfirmar++;
      if (d.estado === 'no_hecha' || d.estado === 'ausente') w.noHechas++;
    });
    // aguda = la semana (lo hecho + lo que queda previsto); crónica = media de las 4 últimas (esta incluida)
    L.forEach(function(w, i){
      w.aguda = w.hecho + w.futuroPlan;
      var prev = L.slice(Math.max(0, i - 3), i + 1);
      w.cronica = prev.length === 4 ? prev.reduce(function(a, x){ return a + x.hecho + x.futuroPlan; }, 0) / 4 : null;
      w.ratio = w.cronica ? w.aguda / w.cronica : null;
      ['plan', 'hecho', 'futuroPlan', 'aguda', 'estimado'].forEach(function(k){ w[k] = Math.round(w[k]); });
      if (w.cronica != null) w.cronica = Math.round(w.cronica);
      if (w.ratio != null) w.ratio = Math.round(w.ratio * 100) / 100;
    });
    return L;
  }

  /* ---------- carga de datos para un grupo (Supabase) ----------
     sesiones del grupo en [desde, hasta] + registros + del entrenador + ausencias + lista
     + la VAM del último test de cada atleta + la tabla guardada. */
  async function cargar(sb, o){
    var G = o.grupo, desde = o.desde, hasta = o.hasta;
    async function trozos(ids, fn){ var out = []; for (var i = 0; i < ids.length; i += 150) { var r = await fn(ids.slice(i, i + 150)); if (r.error) throw r.error; out = out.concat(r.data || []); } return out; }
    var q = sb.from('sesiones').select('id,fecha,momento,clase_dia,publicada,titulo,bloques,atletas_ids,archivada_en,sustituye_a').gte('fecha', desde).lte('fecha', hasta);
    q = o.atleta ? q.contains('atletas_ids', [o.atleta]) : q.eq('grupo_id', G);
    var r0 = await Promise.all([q, sb.from('academia_ecos_config').select('tabla,actualizado_en,actualizado_por').eq('clave', 'academia').maybeSingle()]);
    if (r0[0].error) throw r0[0].error;
    var ses = (r0[0].data || []), sust = {};
    ses.forEach(function(s){ if (s.sustituye_a && !s.archivada_en) sust[s.sustituye_a] = 1; });
    ses = ses.filter(function(s){ return !s.archivada_en && !sust[s.id] && s.publicada && s.clase_dia !== 'descanso' && s.clase_dia !== 'ausencia'; });
    var sids = ses.map(function(s){ return s.id; }), aids = {};
    ses.forEach(function(s){ (s.atletas_ids || []).forEach(function(a){ aids[a] = 1; }); });
    aids = o.atleta ? [o.atleta] : Object.keys(aids);
    var r = await Promise.all([
      sids.length ? trozos(sids, function(L){ return sb.from('registros_sesion').select('sesion_id,atleta_id,estado,completado_pct,series_previstas,series_hechas,rpe,duracion_min').in('sesion_id', L); }) : [],
      sids.length ? trozos(sids, function(L){ return sb.from('academia_registros_entrenador').select('sesion_id,atleta_id,estado,completado_pct').in('sesion_id', L); }) : [],
      aids.length ? trozos(aids, function(L){ return sb.from('ausencias').select('atleta_id,fecha,sesion_id').in('atleta_id', L).gte('fecha', desde).lte('fecha', hasta); }) : [],
      G ? sb.from('asistencia').select('atleta_id,fecha,presente').eq('grupo_id', G).eq('presente', false).gte('fecha', desde).lte('fecha', hasta) : { data:[] },
      aids.length ? trozos(aids, function(L){ return sb.from('test_resultados').select('atleta_id,mejor,no_asiste,test,test_baterias!inner(fecha)').eq('test', 'vam').in('atleta_id', L); }) : []
    ]);
    var vam = {}, vamF = {};
    r[4].forEach(function(x){ var f = x.test_baterias && x.test_baterias.fecha; if (x.no_asiste || x.mejor == null || !f) return; if (!vamF[x.atleta_id] || f > vamF[x.atleta_id]) { vamF[x.atleta_id] = f; vam[x.atleta_id] = Number(x.mejor); } });
    var reg = {}, regEnt = {}, aus = {};
    r[0].forEach(function(x){ reg[x.sesion_id + '|' + x.atleta_id] = x; });
    r[1].forEach(function(x){ regEnt[x.sesion_id + '|' + x.atleta_id] = x; });
    r[2].forEach(function(x){ aus[x.atleta_id + '|' + x.fecha] = aus[x.atleta_id + '|' + x.fecha] || []; aus[x.atleta_id + '|' + x.fecha].push(x); });
    var noVino = {}; ((r[3] && r[3].data) || []).forEach(function(x){ noVino[x.atleta_id + '|' + x.fecha] = 1; });
    var cfg = r0[1] && !r0[1].error && r0[1].data ? r0[1].data : null;
    return { ses:ses, reg:reg, regEnt:regEnt, aus:aus, noVino:noVino, vam:vam, vamFecha:vamF, tabla:tablaCompleta(cfg && cfg.tabla), config:cfg, desde:desde, hasta:hasta };
  }

  /* ---------- ECOS por atleta y día a partir de lo cargado ---------- */
  function calcular(Dt, o){
    o = o || {};
    var hoy = o.hoy, T = Dt.tabla, out = {};   // out[aid] = [{ fecha, sesion, S, plan, hecho, estado, porque }]
    var cache = {};
    Dt.ses.forEach(function(s){
      (s.atletas_ids || []).forEach(function(aid){
        if (o.atletas && o.atletas.indexOf(aid) === -1) return;
        var key = s.id + '|' + aid, vam = Dt.vam[aid] || null;
        var S = cache[s.id + '|' + vam] || (cache[s.id + '|' + vam] = leerSesion(s, { T:T, vam:vam }));
        var L = Dt.aus[aid + '|' + s.fecha] || [], ausente = L.some(function(x){ return !x.sesion_id || x.sesion_id === s.id; }) || !!Dt.noVino[aid + '|' + s.fecha];
        var R = realizado({ futura: hoy && s.fecha > hoy, ausente:ausente, reg:Dt.reg[key], regEnt:Dt.regEnt[key] });
        var reg = Dt.reg[key];
        (out[aid] = out[aid] || []).push({ fecha:s.fecha, sesion:s, S:S, plan:S.ecos, estimado:S.ecosEstimado, hecho:R.factor == null ? null : Math.round(S.ecos * R.factor), estado:R.estado, porque:R.porque,
          srpe: reg && reg.rpe != null && reg.duracion_min != null ? reg.rpe * reg.duracion_min : null, rpe: reg ? reg.rpe : null, vamEstimada: !vam });
      });
    });
    Object.keys(out).forEach(function(a){ out[a].sort(function(x, y){ return x.fecha < y.fecha ? -1 : x.fecha > y.fecha ? 1 : 0; }); });
    return out;
  }

  /* ---------- desglose en HTML (lo usan la calculadora y la Academia) ---------- */
  var TIPO_TXT = { carrera:'Carrera', velocidad:'Velocidad', saltos:'Pliometría', gimnasio:'Gimnasio', calentamiento:'Calentamiento', recuperacion:'Recuperación', sin_carga:'Sin carga', nota:'Nota', sin_leer:'Sin leer' };
  function cifra(n){ return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function desgloseHTML(S, esc, o){
    o = o || {};
    var h = '<div class="ec-des">';
    S.bloques.forEach(function(B){
      var vis = B.filas.filter(function(F){ return o.todo || (F.tipo !== 'nota' && F.tipo !== 'sin_carga') || F.partes.length; });
      if (!vis.length) return;
      h += '<div class="ec-bl"><div class="ec-bl-cab"><b>' + esc(B.etiqueta || 'Sesión') + '</b><span>' + cifra(B.ecos) + (B.estimado ? ' <i class="ec-est" title="Parte estimada">~</i>' : '') + '</span></div>';
      vis.forEach(function(F){
        var mal = F.tipo === 'sin_leer';
        h += '<div class="ec-fila' + (mal ? ' mal' : '') + (F.tipo === 'sin_carga' || F.tipo === 'nota' ? ' gris' : '') + '"><div class="ec-tx"><span class="ec-tipo t-' + esc(F.tipo) + '">' + esc(TIPO_TXT[F.tipo] || F.tipo) + '</span> ' + esc(F.fijo ? 'Calentamiento por nombres' : F.texto) + '</div><div class="ec-n">' + (F.partes.length ? cifra(F.ecos) + (F.estimado ? '<i class="ec-est" title="Estimado">~</i>' : '') : '·') + '</div>';
        if (F.partes.length) h += '<ul class="ec-partes">' + F.partes.map(function(p){ return '<li' + (p.estimado ? ' class="est"' : '') + '>' + esc(p.porque || p.desc || '') + ' = <b>' + esc(String(Math.round(p.ecos * 10) / 10).replace('.', ',')) + '</b></li>'; }).join('') + '</ul>';
        if (mal) h += '<ul class="ec-partes"><li>' + esc(F.porque || 'No se ha podido leer.') + ' No suma.</li></ul>';
        h += '</div>';
      });
      h += '</div>';
    });
    return h + '</div>';
  }
  var CSS = '.ec-des{font-size:14px}.ec-bl{border:1px solid #e3e7ec;border-radius:10px;margin:0 0 10px;overflow:hidden;background:#fff}' +
    '.ec-bl-cab{display:flex;justify-content:space-between;gap:8px;padding:7px 10px;background:#f6f7f9;border-bottom:1px solid #e3e7ec;color:#22496d}' +
    '.ec-bl-cab span{font-variant-numeric:tabular-nums;font-weight:700}.ec-fila{display:grid;grid-template-columns:1fr auto;gap:2px 10px;padding:7px 10px;border-top:1px solid #f0f2f5}' +
    '.ec-fila:first-of-type{border-top:0}.ec-fila.gris{color:#8a93a0}.ec-fila.mal{background:#fff6ee}.ec-tx{line-height:1.35}.ec-n{font-variant-numeric:tabular-nums;font-weight:700;color:#22496d;text-align:right}' +
    '.ec-partes{grid-column:1/-1;margin:2px 0 0;padding:0 0 0 14px;font-size:12.5px;color:#5f6874;line-height:1.4}.ec-partes li.est{color:#a86a12}' +
    '.ec-tipo{display:inline-block;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.03em;padding:1px 6px;border-radius:5px;background:#eef1f5;color:#4a5767;margin-right:4px}' +
    '.ec-tipo.t-velocidad{background:#fdecec;color:#9b2c2c}.ec-tipo.t-carrera{background:#e8f1fb;color:#22496d}.ec-tipo.t-saltos{background:#fff3e0;color:#9a5a0b}.ec-tipo.t-gimnasio{background:#eeeaf8;color:#5a3f9a}' +
    '.ec-tipo.t-sin_leer{background:#ffe1c7;color:#8f3f24}.ec-est{font-style:normal;color:#a86a12;font-weight:700;margin-left:1px}';

  var API = { CSS:CSS, TIPO_TXT:TIPO_TXT, desgloseHTML:desgloseHTML, cifra:cifra, TABLA_DEFECTO:TABLA_DEFECTO, tablaCompleta:tablaCompleta, norm:norm, leerFila:leerFila, leerSesion:leerSesion, realizado:realizado,
              semanas:semanas, lunes:lunes, sumarDias:sumarDias, cargar:cargar, calcular:calcular, zonaPorPct:zonaPorPct };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.APOLANA_ECOS = API;
})(this);
