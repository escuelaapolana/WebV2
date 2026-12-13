/* ACADEMIA · MACROCICLO DE CADA ATLETA (13-dic-2026, encargo de Andrés) · solo su entrenador
   La temporada entera en una tira: fases, carga de cada semana y competiciones.
   Tocas una semana y salen sus días.

   De dónde sale cada cosa (nada se inventa aquí):
   · lo hecho y lo publicado → sesiones + feedback, con el mismo motor de ECOS de la Academia;
   · las fases y las semanas que aún no están publicadas → academia_ciclos (mig 528).
     Manda lo aprobado; lo propuesto se dibuja y se nombra como propuesta;
     el libro anual (estado «historico») no sale: es solo un antecedente;
   · las competiciones → competicion_atleta. Las que solo están en la propuesta salen aparte.
   Los atletas no ven los ECOS: esta pantalla no se enlaza desde su portal.

   modelo(...) y las funciones *HTML son puras: se prueban en node con datos reales. */
(function(root){
  'use strict';
  var MES = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
  var MESL = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
  var DIA = ['L','M','X','J','V','S','D'];
  function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function de(iso){ var p = String(iso).slice(0,10).split('-'); return new Date(+p[0], +p[1]-1, +p[2]); }
  function aISO(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
  function suma(iso, n){ var d = de(iso); d.setDate(d.getDate()+n); return aISO(d); }
  function lunes(iso){ return suma(iso, -((de(iso).getDay()+6)%7)); }
  function fecha(iso){ var d = de(iso); return d.getDate()+' '+MES[d.getMonth()]; }
  function rango(a, b){ if (!b || a===b) return fecha(a); var x = de(a), y = de(b); return x.getMonth()===y.getMonth() ? x.getDate()+' – '+fecha(b) : fecha(a)+' – '+fecha(b); }
  function mil(n){ return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function dif(a, b){ return Math.round((de(b)-de(a))/864e5); }
  function txtLista(x){ if (typeof x==='string'){ try { x = JSON.parse(x); } catch(e){ return x; } } return (x||[]).map(function(p){ return typeof p==='string' ? p : (p && (p.prueba||p.nombre))||''; }).filter(Boolean).join(' y '); }
  function faltan(hoy, f){ var d = dif(hoy, f); if (d<0) return ''; if (d===0) return 'hoy'; if (d===1) return 'mañana'; if (d<14) return 'en '+d+' días'; return 'en '+Math.round(d/7)+' semanas'; }
  function mayus(s){ return s.charAt(0).toUpperCase()+s.slice(1); }
  var FUERA = { cancelada:1, no_participado:1, descartada:1 };

  /* ---------- el modelo: una lista de semanas y otra de fases ---------- */
  function modelo(o){
    var E = o.E, hoy = o.hoy, aid = o.atleta.id, lu = lunes(hoy);
    var C = (o.ciclos||[]).filter(function(c){ return c.estado==='aprobado' || c.estado==='propuesta'; });
    var orden = function(a, b){ return a.estado===b.estado ? 0 : a.estado==='aprobado' ? -1 : 1; };
    var micros = C.filter(function(c){ return c.nivel==='micro'; }), mesos = C.filter(function(c){ return c.nivel==='meso'; });

    var comps = (o.comps||[]).filter(function(x){ return x.competiciones && !FUERA[x.estado] && x.competiciones.estado!=='cancelada'; }).map(function(x){
      var c = x.competiciones;
      return { nombre:c.nombre, ini:x.dia||c.fecha_inicio, fin:x.dia||c.fecha_fin||c.fecha_inicio, prueba:txtLista(x.pruebas)||x.prueba||'', pri:x.prioridad||'', res:String(x.resultado||'').replace(/(\d)\.(\d{1,2})$/, '$1,$2'), propuesta:false };
    });
    // una misma competición con dos pruebas son dos filas: aquí es una
    var por = {}; comps = comps.filter(function(c){ var k = c.nombre+'|'+c.ini; if (por[k]){ if (c.prueba && por[k].prueba.indexOf(c.prueba)<0) por[k].prueba += (por[k].prueba ? ' y ' : '')+c.prueba; if (!por[k].pri) por[k].pri = c.pri; return false; } por[k] = c; return true; });
    micros.forEach(function(m){ ((m.contenidos||{}).dias||[]).forEach(function(d){
      if (!d.c || d.f < hoy) return;
      if (comps.some(function(c){ return !c.propuesta && d.f >= suma(c.ini,-1) && d.f <= suma(c.fin,1); })) return;
      comps.push({ nombre:mayus(d.t.replace(/^Compite( \w+)?(, si se clasifica)?: /, '')), ini:d.f, fin:d.f, prueba:'', pri:'', res:'', propuesta:true });
    }); });
    comps.sort(function(a, b){ return a.ini < b.ini ? -1 : a.ini > b.ini ? 1 : 0; });

    var ult = [o.desde].concat(micros.map(function(m){ return m.fin; }), comps.map(function(c){ return c.fin; })).sort().pop();
    var es = (o.ecos && E) ? (E.calcular(o.ecos, { hoy:hoy, atletas:[aid] })[aid] || []) : [];
    es.forEach(function(e){ if (e.fecha > ult) ult = e.fecha; });
    var S = [];
    for (var w = lunes(o.desde); w <= ult; w = suma(w, 7)) S.push(w);
    S = S.map(function(w){
      var f = suma(w, 6), ses = es.filter(function(e){ return e.fecha >= w && e.fecha <= f; });
      var ms = micros.filter(function(m){ return m.inicio <= f && m.fin >= w; }).sort(orden), m = ms[0] || null;
      var det = ms.filter(function(x){ return ((x.contenidos||{}).dias||[]).length; })[0] || null;
      var plan = 0, hecho = 0, sin = 0;
      ses.forEach(function(e){ plan += e.plan||0; if (e.hecho!=null) hecho += e.hecho; if (e.estado==='sin_confirmar') sin++; });
      var tipo = det && det.contenidos.tipo || (m && /descarga/i.test(m.nombre) ? 'descarga' : '');
      var r = { w:w, fin:f, ses:ses, plan:Math.round(plan), hecho:Math.round(hecho), sin:sin, prop:0, dias:[], nombre:m ? m.nombre : '', tipo:tipo,
        comps:comps.filter(function(c){ return c.ini <= f && c.fin >= w; }) };
      if (ses.length) r.estado = w > lu ? 'publicada' : w===lu ? 'actual' : 'pasada';
      else if (det && f >= hoy){ r.estado = 'propuesta'; r.dias = det.contenidos.dias; r.prop = Math.round(det.contenidos.ecos||0); }
      else r.estado = 'vacia';
      r.carga = r.estado==='propuesta' ? r.prop : r.estado==='pasada' ? r.hecho : Math.max(r.plan, r.hecho);
      return r;
    });
    while (S.length && S[0].estado==='vacia' && !S[0].comps.length) S.shift();

    var fases = mesos.filter(function(m){
      // una propuesta que cae sobre algo aprobado no se enseña dos veces
      return m.estado==='aprobado' || !mesos.some(function(x){ return x.estado==='aprobado' && x.inicio <= m.inicio && x.fin >= m.fin; });
    }).sort(function(a, b){ return a.inicio < b.inicio ? -1 : 1; }).map(function(m){
      var k = m.contenidos||{}, L = S.filter(function(s){ return s.w >= lunes(m.inicio) && s.w <= m.fin && s.carga; });
      return { nombre:k.corto||m.nombre, ini:m.inicio, fin:m.fin, para:m.objetivo||'', nota:m.nota||'', sem:Math.max(1, Math.round((dif(m.inicio, m.fin)+1)/7)),
        estado: k.descripcion ? 'pasada' : m.estado, hoy:m.inicio <= hoy && m.fin >= hoy,
        media:L.length ? Math.round(L.reduce(function(t, s){ return t+s.carga; }, 0)/L.length) : 0 };
    });
    return { atleta:o.atleta, hoy:hoy, lu:lu, sem:S, fases:fases, comps:comps };
  }

  /* ---------- la tira de la temporada ---------- */
  var COL = { hecho:'#1d3f5f', plan:'#64839f', prop:'#a9b8c8', comp:'#b3541e' };
  function bonito(v){ var p = Math.pow(10, Math.floor(Math.log(v)/Math.LN10)), k = v/p; return (k<=1?1:k<=1.5?1.5:k<=2?2:k<=3?3:k<=4?4:k<=5?5:k<=6?6:k<=8?8:10)*p; }
  function tiraSVG(M, o){
    o = o || {};
    var S = M.sem, paso = Math.max(o.minPaso||30, Math.floor(((o.ancho||900)-44)/Math.max(1, S.length))), bw = Math.min(24, paso-8);
    var X0 = 40, yMes = 14, yF = 24, hF = 28, yB = yF+hF+22, hB = o.alto||165, base = yB+hB, yS = base+17, yC = base+36, alto = yC+14, ancho = X0+S.length*paso+4;
    var mx = bonito(Math.max.apply(null, S.map(function(s){ return Math.max(s.plan, s.hecho, s.prop); }).concat([100])));
    var y = function(v){ return base - v/mx*hB; }, x = function(i){ return X0+i*paso; };
    var ix = function(iso){ var k = lunes(iso); for (var i=0;i<S.length;i++) if (S[i].w===k) return i; return -1; };
    var g = '';
    // semanas de descarga o descanso: una banda suave detrás
    S.forEach(function(s, i){ if (s.tipo==='descarga' || s.tipo==='descanso') g += '<rect x="'+x(i)+'" y="'+(yB-8)+'" width="'+paso+'" height="'+(hB+8)+'" fill="#f1f1f3"/>'; });
    [0, .5, 1].forEach(function(t){ var yy = base-t*hB; g += '<line x1="'+X0+'" x2="'+ancho+'" y1="'+yy+'" y2="'+yy+'" stroke="#e6e6e8"/><text x="'+(X0-7)+'" y="'+(yy+4)+'" text-anchor="end" class="mc-eje">'+mil(mx*t)+'</text>'; });
    // meses
    var mesA = -1; S.forEach(function(s, i){ var m = de(suma(s.w, 3)).getMonth(); if (m!==mesA){ mesA = m; g += '<text x="'+(x(i)+2)+'" y="'+yMes+'" class="mc-mes">'+MESL[m]+'</text>'; } });
    // fases
    M.fases.forEach(function(f){
      var a = ix(f.ini), b = ix(f.fin); if (a<0 && b<0) return; if (a<0) a = 0; if (b<0) b = S.length-1;
      // dos fases que comparten semana (acaba una y empieza otra a mitad): cada una en su sitio
      var px = X0+Math.max(0, dif(S[0].w, f.ini))/7*paso, pf = X0+Math.min(S.length*7, dif(S[0].w, f.fin)+1)/7*paso, an = pf-px-2;
      if (an<4) return;
      var caben = Math.floor((an-14)/6.9), txt = f.nombre.length <= caben ? f.nombre : caben >= 5 ? f.nombre.slice(0, caben-1).trim()+'…' : '';
      g += '<g class="mc-fase'+(f.hoy?' hoy':'')+(f.estado==='propuesta'?' prop':'')+'"><title>'+esc(f.nombre+' · '+rango(f.ini, f.fin)+(f.estado==='propuesta'?' · propuesta':''))+'</title><rect x="'+(px+1)+'" y="'+yF+'" width="'+an+'" height="'+hF+'" rx="7"/>'+
        (txt ? '<text x="'+(px+1+an/2)+'" y="'+(yF+hF/2+4.5)+'" text-anchor="middle">'+esc(txt)+'</text>' : '')+'</g>';
    });
    // barras
    var barra = function(i, v, c){ if (!v) return ''; var h = Math.max(3, v/mx*hB), r = Math.min(4, h), x0 = x(i)+(paso-bw)/2; return '<path d="M'+x0+','+base+'v'+(-(h-r))+'q0,'+(-r)+' '+r+','+(-r)+'h'+(bw-2*r)+'q'+r+',0 '+r+','+r+'v'+(h-r)+'z" fill="'+c+'"/>'; };
    S.forEach(function(s, i){
      var act = s.w===M.lu, sel = s.w===o.sel;
      if (sel) g += '<rect x="'+(x(i)+1)+'" y="'+(yB-8)+'" width="'+(paso-2)+'" height="'+(alto-yB+6)+'" rx="8" fill="#22496d" fill-opacity=".09"/>';
      g += barra(i, s.prop, COL.prop)+barra(i, s.plan, COL.plan)+barra(i, s.hecho, COL.hecho);
      if (sel && s.carga) g += '<text x="'+(x(i)+paso/2)+'" y="'+(y(Math.max(s.plan, s.hecho, s.prop))-6)+'" text-anchor="middle" class="mc-val">'+mil(s.carga)+'</text>';
      var d = de(s.w); g += '<text x="'+(x(i)+paso/2)+'" y="'+yS+'" text-anchor="middle" class="mc-sem'+(act?' hoy':'')+'">'+(act ? 'hoy' : d.getDate())+'</text>';
      // competición de la semana: manda la más importante
      var c = s.comps.slice().sort(function(a, b){ return (a.pri||'Z')+(a.propuesta?1:0) < (b.pri||'Z')+(b.propuesta?1:0) ? -1 : 1; })[0];
      if (c){ var cx = x(i)+paso/2, r = c.pri==='A' ? 6.5 : 5;
        g += '<path d="M'+cx+','+(yC-r)+'l'+r+','+r+'l'+(-r)+','+r+'l'+(-r)+','+(-r)+'z" '+(c.pri==='A' ? 'fill="'+COL.comp+'"' : 'fill="#fff" stroke="'+(c.propuesta ? '#8f939c' : COL.comp)+'" stroke-width="1.8"')+'/>'; }
    });
    // zonas para tocar, por encima de todo
    S.forEach(function(s, i){
      var t = rango(s.w, s.fin)+(s.nombre ? ' · '+s.nombre : '')+(s.carga ? ' · '+mil(s.carga)+' ECOS'+(s.estado==='propuesta'?' propuestos':s.estado==='publicada'?' publicados':'') : '')+(s.comps.length ? ' · '+s.comps.map(function(c){ return c.nombre; }).join(', ') : '');
      g += '<rect class="mc-toca" data-w="'+s.w+'" x="'+x(i)+'" y="'+(yF+hF)+'" width="'+paso+'" height="'+(alto-yF-hF)+'" fill="transparent" tabindex="'+(s.w===o.sel?0:-1)+'" role="button" aria-label="'+esc(t)+'" data-t="'+esc(t)+'"/>';
    });
    return '<svg viewBox="0 0 '+ancho+' '+alto+'" width="'+ancho+'" height="'+alto+'" role="group" aria-label="Carga de cada semana de la temporada">'+g+'</svg>';
  }

  /* ---------- la semana elegida ---------- */
  var EST = { no_hecha:'no hecha', ausente:'faltó', a_medias:'a medias' };
  function bloquesHTML(bl){
    var h = (bl||[]).map(function(b){ return b.l.length ? '<div class="mc-bl"><b>'+esc(b.t)+'</b><ul>'+b.l.map(function(x){ return '<li>'+esc(x)+'</li>'; }).join('')+'</ul></div>' : ''; }).join('');
    return h || '<p class="mc-nada">Sin más detalle.</p>';
  }
  function deSesion(s){ return (s.bloques||[]).map(function(b){ return { t:b.etiqueta||'Sesión', l:(b.filas||[]).map(function(f){ return f.ejercicio||f.texto||''; }).filter(Boolean) }; }); }
  function semanaHTML(M, w, o){
    o = o || {};
    var i = M.sem.map(function(s){ return s.w; }).indexOf(w), s = M.sem[i]; if (!s) return '';
    var ant = M.sem[i-1], d = ant && ant.carga && s.carga && s.estado!=='actual' ? Math.round((s.carga/ant.carga-1)*100) : null;
    var pill = s.estado==='propuesta' ? '<span class="mc-pill">propuesta</span>' : s.estado==='publicada' ? '<span class="mc-pill pub">publicada</span>' : '';
    var linea = [];
    if (s.estado==='actual') linea.push('<b>'+mil(s.hecho)+'</b> ECOS hechos'+(s.hecho < s.plan*.95 ? ' de '+mil(s.plan) : ''));
    else if (s.estado==='pasada') linea.push('<b>'+mil(s.hecho)+'</b> ECOS'+(s.hecho < s.plan*.95 ? ' hechos de '+mil(s.plan)+' publicados' : ''));
    else if (s.carga) linea.push('<b>'+mil(s.carga)+'</b> ECOS');
    if (d!=null) linea.push(d===0 ? 'igual que la anterior' : (d>0?'+':'−')+Math.abs(d)+' % sobre la anterior');
    var filas = [], k;
    for (k=0;k<7;k++){
      var f = suma(s.w, k), L = [];
      var hoyS = s.ses.filter(function(e){ return e.fecha===f; }), ya = function(e){ return /^compite/i.test(e.sesion.titulo||''); };
      // si la competición ya es una sesión publicada («Compite: …»), no sale dos veces
      if (!hoyS.some(ya)) s.comps.forEach(function(c){ if (!c.propuesta && f===c.ini) L.push('<div class="mc-dia comp"><span class="mc-f"><i>'+DIA[k]+'</i>'+de(f).getDate()+'</span><span class="mc-t"><b>'+esc(c.nombre)+'</b>'+(c.prueba||c.res ? '<small>'+esc([c.prueba, c.res].filter(Boolean).join(' · '))+'</small>' : '')+'</span></div>'); });
      var fila = function(id, t, e, est, bl, comp){ return '<details class="mc-dia'+(comp?' comp':'')+(est==='no_hecha'||est==='ausente'?' no':'')+'"'+(o.abierto===id?' open':'')+' data-id="'+esc(id)+'"><summary><span class="mc-f"><i>'+DIA[k]+'</i>'+de(f).getDate()+'</span><span class="mc-t">'+esc(t)+(EST[est] ? '<small>'+EST[est]+'</small>' : '')+'</span><span class="mc-e">'+(e ? mil(e) : '')+'</span></summary><div class="mc-det">'+bloquesHTML(bl)+'</div></details>'; };
      hoyS.forEach(function(e){ L.push(fila(e.sesion.id, e.sesion.titulo||'Entreno', e.hecho!=null ? e.hecho : e.plan, e.estado, deSesion(e.sesion), ya(e))); });
      (s.estado==='propuesta' ? s.dias : []).filter(function(x){ return x.f===f; }).forEach(function(x, n){
        // si la competición ya está apuntada, la fila de la propuesta sobra
        var esta = x.c && s.comps.some(function(c){ return !c.propuesta && f >= suma(c.ini,-1) && f <= suma(c.fin,1); });
        if (esta && L.length) return;
        L.push(fila(f+'-'+n, x.t, x.e, '', (x.b||[]).map(function(b){ return { t:b[0], l:b[1] }; }), x.c)); });
      filas.push(L.length ? L.map(function(h, n){ return n ? h.replace('class="mc-f"', 'class="mc-f rep"') : h; }).join('') : '<div class="mc-dia vacio"><span class="mc-f"><i>'+DIA[k]+'</i>'+de(f).getDate()+'</span><span class="mc-t">–</span></div>');
    }
    var sinNada = s.estado==='vacia' && !s.comps.length;
    return '<div class="mc-sc"><button type="button" class="mc-ir" data-mov="-1"'+(i ? '' : ' disabled')+' aria-label="Semana anterior">‹</button>'+
      '<div class="mc-st"><h2>'+esc(rango(s.w, s.fin))+(s.nombre ? ' <span>'+esc(s.nombre.split(' · ')[0])+'</span>' : '')+' '+pill+'</h2>'+(linea.length ? '<p>'+linea.join(' · ')+'</p>' : '')+'</div>'+
      '<button type="button" class="mc-ir" data-mov="1"'+(i < M.sem.length-1 ? '' : ' disabled')+' aria-label="Semana siguiente">›</button></div>'+
      (sinNada ? '<p class="mc-nada">'+(s.w > M.hoy ? 'Sin planificar todavía.' : 'No hay entrenos apuntados.')+'</p>' : '<div class="mc-dias">'+filas.join('')+'</div>')+
      (s.ses.length && o.urlSemana ? '<p class="mc-pie"><a href="'+esc(o.urlSemana(s.w))+'">Abrir en Semana ›</a></p>' : '');
  }

  function fasesHTML(M){
    if (!M.fases.length) return '<p class="mc-nada">Todavía no tiene fases apuntadas.</p>';
    return M.fases.map(function(f){
      return '<details class="mc-fl'+(f.hoy?' hoy':'')+'"'+(f.hoy?' open':'')+'><summary><span class="mc-t"><b>'+esc(f.nombre)+'</b><small>'+esc(rango(f.ini, f.fin))+' · '+f.sem+(f.sem===1?' semana':' semanas')+'</small></span>'+
        (f.hoy ? '<span class="mc-pill hoy">ahora</span>' : f.estado==='propuesta' ? '<span class="mc-pill">propuesta</span>' : '')+'</summary><div class="mc-det">'+(f.para ? '<p>'+esc(f.para)+'</p>' : '')+(f.media ? '<p class="mc-g">'+mil(f.media)+' ECOS de media por semana</p>' : '')+(!f.para && !f.media ? '<p class="mc-g">Sin más detalle.</p>' : '')+'</div></details>';
    }).join('');
  }
  function compsHTML(M){
    if (!M.comps.length) return '<p class="mc-nada">No tiene competiciones apuntadas.</p>';
    return M.comps.map(function(c){
      var pas = c.fin < M.hoy;
      return '<button type="button" class="mc-cp'+(pas?' pas':'')+'" data-ir="'+lunes(c.ini)+'"><span class="mc-cf">'+esc(fecha(c.ini))+'</span><span class="mc-t"><b>'+esc(c.nombre)+'</b><small>'+esc([c.prueba, c.res || faltan(M.hoy, c.ini)].filter(Boolean).join(' · '))+'</small></span>'+
        (c.propuesta ? '<span class="mc-pill">propuesta</span>' : c.pri==='A' ? '<span class="mc-pill obj">objetivo</span>' : '')+'</button>';
    }).join('');
  }
  function edad(f, hoy){ if (!f) return ''; var a = de(f), b = de(hoy), n = b.getFullYear()-a.getFullYear(); if (b.getMonth()<a.getMonth() || (b.getMonth()===a.getMonth() && b.getDate()<a.getDate())) n--; return n+' años'; }
  function cabezaHTML(M, nombre){
    var fut = M.comps.filter(function(c){ return c.fin >= M.hoy; }), obj = fut.filter(function(c){ return c.pri==='A'; })[0], prox = fut.filter(function(c){ return !c.propuesta; })[0] || fut[0];
    var fa = M.fases.filter(function(f){ return f.hoy; })[0], d = [];
    if (fa) d.push(['Ahora', fa.nombre, 'semana '+(Math.floor(dif(fa.ini, M.hoy)/7)+1)+' de '+fa.sem]);
    if (prox && prox!==obj) d.push(['Próxima competición', prox.nombre, [fecha(prox.ini), faltan(M.hoy, prox.ini)].join(' · ')]);
    if (obj) d.push(['Objetivo', obj.nombre, [obj.prueba, fecha(obj.ini), faltan(M.hoy, obj.ini)].filter(Boolean).join(' · ')]);
    return '<div class="mc-cab"><h2>'+esc(nombre)+'</h2><p>'+esc([txtLista(M.atleta.pruebas_principales), edad(M.atleta.fecha_nacimiento, M.hoy)].filter(Boolean).join(' · '))+'</p></div>'+
      (d.length ? '<div class="mc-dat">'+d.map(function(x){ return '<div><span>'+x[0]+'</span><b>'+esc(x[1])+'</b><small>'+esc(x[2])+'</small></div>'; }).join('')+'</div>' : '');
  }
  var LEY = '<div class="mc-ley"><span><i style="background:'+COL.hecho+'"></i>Hecho</span><span><i style="background:'+COL.plan+'"></i>Publicado</span><span><i style="background:'+COL.prop+'"></i>Propuesto</span><span><i style="background:#ececef"></i>Descarga</span>'+
    '<span><svg width="13" height="13"><path d="M6.5,0l6.5,6.5l-6.5,6.5l-6.5,-6.5z" fill="'+COL.comp+'"/></svg>Objetivo</span><span><svg width="13" height="13"><path d="M6.5,1.5l5,5l-5,5l-5,-5z" fill="#fff" stroke="'+COL.comp+'" stroke-width="1.8"/></svg>Competición</span><span><svg width="13" height="13"><path d="M6.5,1.5l5,5l-5,5l-5,-5z" fill="#fff" stroke="#8f939c" stroke-width="1.8"/></svg>Por confirmar</span></div>';

  /* ---------- cargar de Supabase lo de un atleta ---------- */
  async function cargar(sb, o){
    var r = await Promise.all([
      root.APOLANA_ECOS.cargar(sb, { atleta:o.atleta.id, grupo:o.grupo, desde:o.desde, hasta:o.hasta }).then(function(x){ return { data:x }; }, function(e){ return { error:e }; }),
      sb.from('academia_ciclos').select('id,atleta_id,nivel,macro,nombre,inicio,fin,objetivo,contenidos,estado,nota,orden').eq('atleta_id', o.atleta.id).in('estado', ['aprobado','propuesta']).order('inicio').order('orden'),
      sb.from('competicion_atleta').select('id,atleta_id,prueba,pruebas,estado,prioridad,resultado,dia,competiciones!inner(id,nombre,fecha_inicio,fecha_fin,estado)').eq('atleta_id', o.atleta.id).gte('competiciones.fecha_inicio', o.desde).lte('competiciones.fecha_inicio', o.hasta)
    ]);
    for (var i=0;i<r.length;i++) if (r[i].error) throw r[i].error;
    return { atleta:o.atleta, desde:o.desde, hoy:o.hoy, E:root.APOLANA_ECOS, ecos:r[0].data, ciclos:r[1].data||[], comps:r[2].data||[] };
  }

  var API = { modelo:modelo, tiraSVG:tiraSVG, semanaHTML:semanaHTML, fasesHTML:fasesHTML, compsHTML:compsHTML, cabezaHTML:cabezaHTML, LEY:LEY, cargar:cargar, esc:esc, lunes:lunes, suma:suma, aISO:aISO, COL:COL };
  if (typeof module!=='undefined' && module.exports) module.exports = API; else root.APOLANA_MACRO = API;
})(typeof window!=='undefined' ? window : this);
