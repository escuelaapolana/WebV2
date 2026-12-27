/* ============================================================
   APUNTAR SERIES (Academia AC98 · 27-dic-2026)
   ------------------------------------------------------------
   Lee el texto de una fila del plan y decide qué se apunta:
     · fuerza con peso   → kilos y, serie a serie, las repeticiones;
     · series con tiempo → un cuadro por repetición (de 80 m en
       adelante; los 20, 30 y 50 los cronometra el entrenador);
     · todo lo demás     → nada: sigue con el ✓ del bloque.
   Ante la duda, nada: vale más un ✓ que una casilla que no toca.

   NO guarda por su cuenta. Escribe en el mismo andamiaje oculto
   que ya cosecha la pantalla (`.serie-inputs` › `.ej-fila` ›
   `.s-ok` + `input.s-cel`), así que la base, el ✓ del bloque y lo
   que leen las demás pantallas no cambian.
   ============================================================ */
(function (root) {
  'use strict';

  /* ---------- 1 · leer la fila ---------- */
  var CON_PESO = /cargada|arrancada|sentadilla|peso muerto|hip thrust|\bpress\b|\bremo\b|step-?up|zancada|\bcurl\b|jal[oó]n|prensa|kettlebell|mancuerna|con barra\b|b[uú]lgara|b[ií]ceps|tr[ií]ceps/i;
  var SIN_PESO = /\bgoma|fitball|\btrx\b|bal[oó]n|barra vac[ií]a|t[eé]cnica|sin peso|sin barra|isom[eé]tric|cuesta|pallof|aguantando|caminando|salto|pogo|bosu/i;
  var BLOQUE_SIN = /con tu peso|sin material|calentamiento|preventiv|t[eé]cnica|\bcore\b|para terminar|\bpie\b|pliometr|activaci/i;
  var CONDICION = /^\s*(si\b|solo\b|s[oó]lo\b|nada\b|en circuito|apunta\b|sin\b|con m[aá]s)/i;
  var NO_CRONO = /valla|progresiv|t[eé]cnic|suelt|trote|suave|salto|lanzad|goma|arrastre|trineo|cuesta|wicket|andando a|curva sin/i;

  function num(v){ if(v==null || v==='') return null; var n=parseFloat(String(v).replace(',','.')); return isNaN(n)?null:n; }
  function limpio(t){ return String(t||'').replace(/×/g,'x').replace(/[–—]/g,'-').replace(/''/g,'″').replace(/\s+/g,' ').trim(); }

  function leerFuerza(txt, etiqueta){
    var nucleo=txt.split('//')[0];
    if(!CON_PESO.test(nucleo)) return null;
    var conKilos=/\d\s*kg\b/i.test(nucleo) || /mancuerna|con barra\b/i.test(nucleo);
    if(BLOQUE_SIN.test(etiqueta||'') && !conKilos) return null;
    var m=/(\d{1,2})\s*x\s*(\d{1,2})(?:\s*-\s*(\d{1,2}))?(?![\d.,]*\s*(?:m\b|km\b|″|"|'|′|s\b|min))(?:\s*(?:\/|por)\s*(pierna|lado|brazo))?/i.exec(nucleo);
    if(!m) return null;
    /* Lo que la descarta se mira en el nombre y hasta la primera coma: «…y, al
       acabar cada serie, 3 saltos» no convierte una sentadilla en un salto. */
    if(SIN_PESO.test(nucleo.slice(0, m.index+m[0].length) + nucleo.slice(m.index+m[0].length).split(/,| y /)[0])) return null;
    /* «3x3+3» o «2x(…)»: no es una serie de repeticiones iguales */
    if(/^\s*[+(]/.test(nucleo.slice(m.index+m[0].length))) return null;
    var n=+m[1]; if(n<1 || n>12) return null;
    var antes=nucleo.slice(0,m.index).replace(/[\s,:·-]+$/,'').trim(), plan, nom;
    if(antes){ nom=antes; plan=txt.slice(m.index); }
    else {
      var resto=nucleo.slice(m[0].length).replace(/^\s*(de\s+)?/,'');
      nom=resto.split(/,|\s+a\s+\d|\s+al\s+\d|\s+con un peso|\s*\(/)[0].trim();
      plan=m[0].trim()+txt.slice(m[0].length+nucleo.slice(m[0].length).indexOf(nom)+nom.length);
      if(!nom) return null;
    }
    if(nom.length>70) return null;
    var k=/(?:\ba|\bcon|\bcon dos de|·)\s+(\d{1,3}(?:[.,]\d{1,2})?)(\s*-\s*\d)?\s*kg\b/i.exec(nucleo.slice(m.index));
    return { k:'f', nom:nom.charAt(0).toUpperCase()+nom.slice(1), plan:plan.trim(), n:n,
             reps: m[3]?'':m[2], repsTxt: m[3]?m[2]+'-'+m[3]:m[2], lado:m[4]?m[4].toLowerCase():'',
             kg: (k && !k[2]) ? k[1].replace('.',',') : '' };
  }

  function aSeg(t){
    t=String(t||'').replace(',','.');
    var p=t.split(':'); if(p.some(function(x){ return x==='' || isNaN(x); })) return null;
    return p.length===1 ? +p[0] : p.length===2 ? +p[0]*60 + +p[1] : null;
  }
  function leerTiempo(txt){
    var nucleo=txt.split('//')[0];
    if(NO_CRONO.test(nucleo)) return null;
    var m, gr, dist, fin;
    if((m=/^(\d{1,2})\s*x\s*\(\s*(\d{1,2})\s*x\s*(\d{2,4})\s*m?\s*\)/i.exec(nucleo))){
      gr=[]; for(var i=1;i<=+m[1];i++) gr.push({ g:'Bloque '+i, n:+m[2] }); dist=+m[3];
    } else if((m=/^(?:(\d{1,2})\s*x\s*)?\(\s*(\d{2,4})\s*m?((?:\s*\+\s*\d{2,4}\s*m?)+)\s*\)/i.exec(nucleo))){
      var ds=(m[2]+m[3]).split('+').map(function(x){ return parseInt(x,10); });
      if(ds.some(function(d){ return d!==ds[0]; })) return null;         /* 300+150: un solo tiempo no vale para las dos */
      gr=[]; for(var j=1;j<=+(m[1]||1);j++) gr.push({ g:'Bloque '+j, n:ds.length }); dist=ds[0];
    } else if((m=/^(\d{1,2})\s*x\s*(\d{2,4})(?:\s*m\b)?(?=\s|$)/i.exec(nucleo))){
      gr=[{ g:'', n:+m[1] }]; dist=+m[2];
    } else return null;
    fin=m[0].length;
    var total=gr.reduce(function(a,g){ return a+g.n; },0);
    if(dist<80 || total<1 || total>24) return null;
    if(gr.length===1) gr[0].g='';
    var o=/\ben\s+(\d{1,2}:\d{2}(?:[.,]\d+)?|\d{1,3}(?:[.,]\d+)?)(?:\s*-\s*(\d{1,2}:\d{2}(?:[.,]\d+)?|\d{1,3}(?:[.,]\d+)?))?\s*(″|"|s\b)?/i.exec(nucleo.slice(fin));
    if(!o || !(o[3] || o[1].indexOf(':')>-1)) return null;
    var a=aSeg(o[1]), b=o[2]?aSeg(o[2]):a; if(!a || !b) return null;
    var antes=nucleo.slice(fin, fin+o.index).replace(/[\s,]+$/,'');
    if(antes.length>40) antes='';
    var nom=m[0].trim()+(antes?antes:'');
    var plan=txt.slice(nom.length).replace(/^[\s,]+/,'');
    return { k:'t', nom:nom, plan:plan.charAt(0).toUpperCase()+plan.slice(1), gr:gr, n:total, m:dist, obj:(a+b)/2 };
  }
  function leer(texto, etiqueta){
    var t=limpio(texto); if(!t || CONDICION.test(t)) return null;
    return leerTiempo(t) || leerFuerza(t, etiqueta);
  }

  /* ---------- 2 · los tiempos ----------
     Se teclean solo números (el teclado del móvil no tiene «:») y se leen
     como el tiempo que queda más cerca de lo que tocaba: con 25,5″ de
     objetivo, 2571 es 25,71; con 2:50, 2485 es 2:48,5. */
  function escribir(seg, dec){
    var f=Math.pow(10,dec), c=Math.round(seg*f), s=c/f;
    if(s<60) return s.toFixed(dec).replace('.',',');
    var mi=Math.floor(c/(60*f)), r=((c-mi*60*f)/f).toFixed(dec);
    return mi+':'+(parseFloat(r)<10?'0':'')+r.replace('.',',');
  }
  function tiempo(v, obj){
    v=String(v||'').trim(); if(!/\d/.test(v)) return null;
    var C=[], pon=function(seg,dec){ if(seg>0) C.push({ seg:seg, dec:dec, d:Math.abs(Math.log(seg/obj)) }); };
    var p=v.split(/[^\d]+/).filter(function(x){ return x!==''; });
    if(p.length===1){
      var s=p[0]; if(s.length>6) return null;
      for(var c=0;c<=2 && c<s.length;c++){
        var w=c?s.slice(0,-c):s, z=c?s.slice(-c):'', fr=z?+('0.'+z):0;
        if(w.length<=3) pon(+w+fr,c);
        if(w.length>=3 && w.length<=4 && +w.slice(-2)<60) pon(+w.slice(0,-2)*60 + +w.slice(-2)+fr,c);
      }
    } else if(p.length===2){
      if(p[1].length<=3) pon(+(p[0]+'.'+p[1]), Math.min(2,p[1].length));
      if(p[1].length===2 && +p[1]<60) pon(+p[0]*60 + +p[1], 0);
    } else if(p.length===3 && +p[1]<60) pon(+p[0]*60 + +(p[1]+'.'+p[2]), Math.min(2,p[2].length));
    if(!C.length) return null;
    C.sort(function(a,b){ return a.d-b.d; });
    var r=C[0]; return { seg:r.seg, dec:r.dec, txt:escribir(r.seg,r.dec), raro:r.d>0.4 };
  }
  /* Mientras teclea una serie de minutos, los dos puntos salen solos: 2 → «2:»,
     2:52 → 2:52,3. El teclado de números del móvil no trae esa tecla. Solo si la
     primera cifra cuadra con los minutos previstos: en un 400 en 62″, «59,8» se
     queda como está. Devuelve null si no hay nada que poner. */
  function conPuntos(v, obj, borra){
    var lo=Math.max(1,Math.floor(obj*0.7/60)), hi=Math.floor(obj*1.5/60), d=String(v||'').replace(/\D/g,'');
    if(obj<60 || hi>9 || !d || d.length>5 || +d[0]<lo || +d[0]>hi) return null;
    if(d.length===1) return borra?d:d+':';
    if(d.length<4) return d[0]+':'+d.slice(1)+(d.length===3 && !borra && /[.,]$/.test(v)?',':'');
    return d[0]+':'+d.slice(1,3)+','+d.slice(3);
  }
  function decir(txt){
    var p=String(txt||'').split(':');
    return p.length===2 ? p[0]+' min '+p[1].replace(/^0(?=\d)/,'')+' s' : p[0]+' s';
  }

  /* ---------- 3 · lo apuntado, contado (lo leen el atleta y el entrenador) ---------- */
  function esc(t){ return String(t==null?'':t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function coma(v){ return String(v==null?'':v).trim().replace('.',','); }
  function resumen(p, reg){
    var S=(reg && Array.isArray(reg.series))?reg.series:[], H=S.filter(function(x){ return x && x.hecha; });
    if(!H.length) return { vacio:true, cambio:false, html:'Sin apuntar' };
    if(reg.medida==='hecho') return { vacio:false, cambio:false, html:'✓ hecho' };
    if(p.k==='t'){
      if(!S.some(function(x){ return x && x.tiempo; })) return { vacio:false, cambio:false, html:'✓ hecho, sin tiempos' };
      var i=0, G=p.gr.map(function(g){ return S.slice(i,i+=g.n).map(function(x){ return x && x.tiempo ? esc(coma(x.tiempo)) : (x && x.hecha ? '✓' : '–'); }).join(' · '); });
      if(S.length>i) G.push(S.slice(i).map(function(x){ return esc(coma(x && x.tiempo) || '–'); }).join(' · '));
      return { vacio:false, cambio:false, html:G.join(' &nbsp;|&nbsp; ') };
    }
    var cambio=H.length!==p.n, L=H.map(function(x){
      var kg=coma(x.peso), re=coma(x.reps), t=(kg?kg+' kg':'')+(kg&&re?' × ':'')+(re?re+(kg?'':' rep'):'');
      var d=(p.kg && kg!==p.kg) || (p.reps && re!==p.reps); if(d) cambio=true;
      return { t:esc(t||'✓'), d:d };
    });
    var iguales=L.every(function(x){ return x.t===L[0].t; });
    var pinta=function(x){ return x.d?'<mark>'+x.t+'</mark>':x.t; };
    var cu=H.length+(H.length===p.n?'':' de '+p.n)+(H.length===1&&p.n===1?' serie':' series');
    return { vacio:false, cambio:cambio, html: iguales ? (H.length!==p.n?'<mark>'+cu+'</mark>':cu)+' · '+pinta(L[0])
             : L.map(pinta).join(' · ')+(H.length!==p.n?' <mark>('+cu+')</mark>':'') };
  }
  function planHTML(p){
    var t=esc(p.plan);
    return p.k==='t' ? t.replace(/^En ([\d:.,-]*\d″?)/,'En <b>$1</b>')
      : t.replace(/^(\d+x[\d-]+(?:\s*(?:\/|por)\s*(?:pierna|lado|brazo))?(?:\s+(?:a|con|con dos de|·)\s+[\d.,]+(?:-[\d.,]+)?\s*kg)?)/i,'<b>$1</b>');
  }

  /* ---------- 4 · el andamiaje oculto ---------- */
  function filaOculta(k, i){
    return '<div class="ej-fila" data-i="'+i+'"><button type="button" class="s-ok" aria-pressed="false" tabindex="-1"></button>'+
      (k==='f'?'<input class="s-cel" data-c="peso" tabindex="-1"><input class="s-cel" data-c="reps" tabindex="-1">':'<input class="s-cel" data-c="tiempo" tabindex="-1">')+'</div>';
  }
  function andamio(p, texto, key, fid, reg){
    var n=p.n, h='';
    if(p.k==='f' && reg && reg.medida==='peso_reps' && Array.isArray(reg.series)) n=Math.min(20, Math.max(n, reg.series.length));
    for(var i=0;i<n;i++) h+=filaOculta(p.k,i);
    return '<div class="serie-inputs" data-eje="'+esc(p.k==='f'?p.nom:texto)+'" data-medida="'+(p.k==='f'?'peso_reps':'tiempo')+'" data-key="'+esc(key)+'" data-mandadas="'+p.n+'"'+(fid?' data-fid="'+esc(fid)+'"':'')+'>'+h+'</div>';
  }
  function filas(g){ return [].slice.call(g.querySelectorAll('.ej-fila')); }
  function ver(f){ var o={ ok:f.querySelector('.s-ok').getAttribute('aria-pressed')==='true' }; [].forEach.call(f.querySelectorAll('.s-cel'),function(c){ o[c.getAttribute('data-c')]=String(c.value||'').trim(); }); return o; }
  function poner(f, v){
    if(v.ok!=null){ f.querySelector('.s-ok').setAttribute('aria-pressed', v.ok?'true':'false'); if(v.ok) f.setAttribute('data-hecha','1'); else f.removeAttribute('data-hecha'); }
    ['peso','reps','tiempo'].forEach(function(k){ if(v[k]==null) return; var c=f.querySelector('.s-cel[data-c="'+k+'"]'); if(!c) return;
      c.value=v[k]; /* sin esta marca, el arrastre en gris de la pantalla lo borraría */ if(v[k]!=='') c.setAttribute('data-tocado','1'); else c.removeAttribute('data-tocado'); });
  }
  var NADA={ ok:false, peso:'', reps:'', tiempo:'' };

  /* ---------- 5 · lo que se ve ---------- */
  var VI='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12.5l5.2 5.2L20 7"/></svg>';
  function andamioDe(li){ var c=li.closest('.bl-marca'); return c?c.querySelector('.serie-inputs[data-key="'+li.getAttribute('data-key')+'"]'):null; }
  function todas(g){ return filas(g).every(function(f){ return ver(f).ok; }); }
  function repsDe(p, r){ r=r||p.repsTxt; return r+(p.lado?' por '+p.lado:(r==='1'?' repetición':' repeticiones')); }
  function hechaTxt(o){ return (o.peso?o.peso+' kg':'')+(o.peso&&o.reps?' × ':'')+(o.reps?o.reps+(o.peso?'':(o.reps==='1'?' repetición':' repeticiones')):'')||'Hecha'; }
  function ctrlKg(v, i, nom){
    var d=i==null?'':' data-i="'+i+'"';
    return '<div class="ap-peso"><button type="button" data-ap="menos"'+d+' aria-label="Quitar 2,5 kg en '+esc(nom)+'">−</button>'+
      '<label class="'+(v?'':'vac')+'"><input data-ap-kg'+d+' inputmode="decimal" autocomplete="off" value="'+esc(v)+'" placeholder="¿cuántos?" aria-label="Kilos en '+esc(nom)+'"><span>kg</span></label>'+
      '<button type="button" data-ap="mas"'+d+' aria-label="Poner 2,5 kg más en '+esc(nom)+'">+</button></div>';
  }
  function seriesHTML(g){
    var p=g._p;
    return filas(g).map(function(f,i){ var o=ver(f);
      var h='<button type="button" class="ap-s'+(o.ok?' si':'')+(g._ed===i?' ed':'')+'" data-ap="serie" data-i="'+i+'" aria-pressed="'+o.ok+'">'+
        '<span class="ap-n">Serie '+(i+1)+'</span><span class="ap-r">'+esc(o.ok?hechaTxt(o):repsDe(p))+'</span><span class="ap-c">'+VI+'</span></button>';
      if(g._ed===i){
        var R=+p.reps || +String(p.repsTxt).split('-').pop() || 8, b='';
        for(var n=R+2;n>=Math.max(1,R-4);n--) b+='<button type="button" data-ap="reps" data-i="'+i+'" data-n="'+n+'" class="'+(+o.reps===n?'on':'')+'">'+n+'</button>';
        h+='<div class="ap-ed"><p>Serie '+(i+1)+': ¿cuántas repeticiones hiciste?</p><div class="ap-reps">'+b+'</div>'+
           '<p>Kilos de esta serie</p>'+ctrlKg(o.peso,i,p.nom+', serie '+(i+1))+
           '<div class="ap-fin"><button type="button" data-ap="nohecha" data-i="'+i+'">No la hice</button><button type="button" class="pri" data-ap="listo" data-i="'+i+'">Listo</button></div></div>';
      }
      return h; }).join('');
  }
  function pinta(li){
    var g=andamioDe(li), p=g&&g._p; if(!p) return;
    var F=filas(g), O=F.map(ver), h='';
    if(p.k==='f'){
      if(g._cerr && todas(g)){
        var ig=O.every(function(o){ return hechaTxt(o)===hechaTxt(O[0]); });
        li.innerHTML='<button type="button" class="ap-hec" data-ap="reabre"><span class="ap-c">'+VI+'</span><span><b>'+esc(p.nom)+'</b><span>'+(ig?O.length+(O.length===1?' serie · ':' series · ')+esc(hechaTxt(O[0])):O.map(function(o){ return esc(hechaTxt(o)); }).join(' · '))+'</span></span><span class="ap-cam">Cambiar</span></button>';
      } else {
        h='<div class="ap-nom">'+esc(p.nom)+'</div><div class="ap-plan">'+planHTML(p)+'</div>'+(g._ult?'<div class="ap-ult">'+g._ult+'</div>':'');
        /* Con todas hechas y pesos distintos, un solo número arriba no diría nada: cada una se cambia en su serie. */
        var uno=O.every(function(o){ return o.peso===O[0].peso; });
        if(!todas(g) || uno) h+='<div class="ap-kg"><span class="ap-et">Kilos</span>'+ctrlKg(g._kg,null,p.nom)+'</div>';
        h+='<p class="ap-ay">'+(todas(g)?'Para cambiar una serie, tócala.':'Toca cada serie cuando la acabes.')+'</p><div class="ap-ser">'+seriesHTML(g)+'</div>'+
           '<button type="button" class="ap-otra" data-ap="otra">+ Otra serie</button>';
        li.innerHTML=h;
      }
    } else {
      var i=0, larga=p.obj>=60, ej=larga?escribir(Math.round(p.obj)+0.5,1):escribir(p.obj,2);
      h='<div class="ap-nom">'+esc(p.nom)+'</div><div class="ap-plan">'+planHTML(p)+'</div>'+
        '<p class="ap-ay">'+(larga?'Los dos puntos y la coma salen solos: '+ej:'Con coma o sin ella: '+ej+' o '+ej.replace(/\D/g,''))+'</p>';
      p.gr.forEach(function(gr){
        h+=(gr.g?'<div class="ap-gt">'+gr.g+'</div>':'')+'<div class="ap-cas">';
        for(var j=0;j<gr.n;j++,i++){ var o=O[i]||NADA;
          h+='<label class="ap-t'+(o.tiempo?' con':'')+'"><span class="ap-ti">'+(j+1)+'ª</span><input data-ap-t data-i="'+i+'" inputmode="decimal" autocomplete="off" value="'+esc(o.tiempo)+'" placeholder="'+(larga?'0:00,0':'00,00')+'" aria-label="Tiempo de la '+(j+1)+'ª'+(gr.g?', '+gr.g.toLowerCase():'')+', '+esc(p.nom)+'"><small>'+pieT(o,p)+'</small></label>'; }
        h+='</div>'; });
      li.innerHTML=h;
    }
  }
  function pieT(o, p){ if(!o.tiempo) return o.ok?'hecha':'&nbsp;'; var r=tiempo(o.tiempo,p.obj); return (r&&r.raro?'<b class="raro">¿Seguro? ':'')+esc(decir(o.tiempo))+(r&&r.raro?'</b>':''); }
  function progreso(li){
    var bl=li.closest('.bl-marca'), et=bl&&bl.querySelector('[data-ap-prog]'); if(!et) return;
    var n=0,h=0; bl.querySelectorAll('.serie-inputs[data-medida="peso_reps"]').forEach(function(g){ filas(g).forEach(function(f){ n++; if(ver(f).ok) h++; }); });
    if(n) et.textContent = h===n ? n+' series hechas' : h+' de '+n+' series hechas';
  }
  /* Al rellenar la última casilla del bloque se dan por hechas las líneas que
     iban antes (y las notas). Las que van detrás siguen esperando su ✓. */
  function cerrarBloque(li){
    var bl=li.closest('.bl-marca'), A=[].slice.call(bl.querySelectorAll('.bl-scaffold .serie-inputs')), ult=-1;
    A.forEach(function(g,i){ if(g._p) ult=i; });
    if(!A.every(function(g){ return !g._p || todas(g); })) return;
    A.forEach(function(g,i){ if(!g._p && (i<ult || CONDICION.test(g.getAttribute('data-eje')||''))) filas(g).forEach(function(f){ poner(f,{ ok:true }); }); });
  }

  /* ---------- 6 · el borrador ----------
     En el gimnasio el móvil se bloquea entre serie y serie y al volver la
     página se recarga. Lo tocado se guarda en el teléfono al momento y se
     borra al mandar la sesión. */
  function claveB(caja){ return 'apolana.entreno.borrador.'+(caja._quien||'')+'.'+caja.getAttribute('data-sid'); }
  function guardarBorrador(caja){
    if(!caja || !caja._ap) return;
    var B={ t:Date.now(), f:{} }, m=caja.querySelector('.fb-marcas'); if(m) B.m=m.value;
    caja.querySelectorAll('.bl-scaffold .serie-inputs').forEach(function(g){
      B.f[g.getAttribute('data-fid')||g.getAttribute('data-key')]={ kg:g._kg||'', c:!!g._toc, s:filas(g).map(function(f){ var o=ver(f); return [o.ok?1:0,o.peso||'',o.reps||'',o.tiempo||'']; }) };
    });
    try { root.localStorage.setItem(claveB(caja), JSON.stringify(B)); } catch(e){}
  }
  function olvidar(caja){ try { root.localStorage.removeItem(claveB(caja)); } catch(e){} }
  function ponerBorrador(caja){
    var B=null; try { B=JSON.parse(root.localStorage.getItem(claveB(caja))||'null'); } catch(e){}
    if(!B || !B.f) return false;
    if(Date.now()-B.t > 4*86400000){ olvidar(caja); return false; }
    caja.querySelectorAll('.bl-scaffold .serie-inputs').forEach(function(g){
      var b=B.f[g.getAttribute('data-fid')||g.getAttribute('data-key')]; if(!b || !Array.isArray(b.s)) return;
      var k=g._p&&g._p.k;
      while(k==='f' && filas(g).length<Math.min(20,b.s.length)) g.insertAdjacentHTML('beforeend', filaOculta('f',filas(g).length));
      filas(g).forEach(function(f,i){ var x=b.s[i]; if(x) poner(f,{ ok:!!x[0], peso:x[1], reps:x[2], tiempo:x[3] }); });
      if(k==='f'){ g._kg=b.kg||g._kg; g._toc=b.c; g._cerr=todas(g); }
    });
    var m=caja.querySelector('.fb-marcas'); if(m && B.m!=null) m.value=B.m;
    return true;
  }

  /* ---------- 7 · montar y escuchar ---------- */
  function montar(caja, o){
    var L=caja.querySelectorAll('li.ap'); caja._ap=true; caja._quien=o.quien||'';
    L.forEach(function(li){
      var g=andamioDe(li); if(!g) return;
      var p=g._p=leer(li.getAttribute('data-txt'), li.getAttribute('data-et')); if(!p) return;
      var F=filas(g), O=F.map(ver);
      /* Guardado con la pantalla de antes: un solo ✓ para todo el ejercicio. */
      var r=o.reg && (o.reg[g.getAttribute('data-fid')] || o.reg[g.getAttribute('data-key')]);
      if(r && r.medida==='hecho' && r.series && r.series[0] && r.series[0].hecha) F.forEach(function(f){ poner(f,{ ok:true }); });
      if(p.k==='f'){ var c=O.filter(function(x){ return x.ok && x.peso; }).pop(); g._kg=c?c.peso:p.kg; g._cerr=todas(g); g._ult=o.ultima?o.ultima(p.nom):''; }
      g._ed=null;
    });
    var hay=ponerBorrador(caja);
    L.forEach(function(li){ pinta(li); });
    if(L.length) caja.querySelectorAll('.bl-marca').forEach(function(b){ var li=b.querySelector('li.ap'); if(li) progreso(li); });
    return hay;
  }
  /* El ✓ del bloque: «todo como estaba». Y si se toca dos veces sin querer, lo
     escrito vuelve. */
  function trasCheck(bl, poniendo){
    bl.querySelectorAll('li.ap').forEach(function(li){
      var g=andamioDe(li), p=g&&g._p; if(!p) return;
      filas(g).forEach(function(f,i){ var o=ver(f), m=g._mem&&g._mem[i];
        if(poniendo){
          if(p.k==='t'){ if(!o.tiempo && m && m.tiempo) poner(f,{ tiempo:m.tiempo }); }
          else if(!o.reps && !o.peso){ poner(f, m&&m.ok ? { peso:m.peso, reps:m.reps } : { peso:g._kg||'', reps:p.reps }); f._pend=!ver(f).peso; }
        } });
      if(!poniendo){ g._mem=g._antes||null; filas(g).forEach(function(f){ poner(f,NADA); }); }
      g._ed=null; g._cerr=poniendo; pinta(li); progreso(li);
    });
  }
  function antesDelCheck(bl){ bl.querySelectorAll('li.ap').forEach(function(li){ var g=andamioDe(li); if(g) g._antes=filas(g).map(ver); }); }
  /* Kilos puestos y ninguna serie tocada: se pregunta antes de perderlos. */
  function antesDeGuardar(caja){
    var L=[].slice.call(caja.querySelectorAll('li.ap')).filter(function(li){ var g=andamioDe(li); return g && g._p && g._p.k==='f' && g._toc && g._kg && !filas(g).some(function(f){ return ver(f).ok; }); });
    if(!L.length) return;
    var N=L.map(function(li){ return andamioDe(li)._p.nom; }).join(', ');
    if(!root.confirm('Has puesto los kilos en '+N+', pero no has marcado las series.\n\n¿Las hiciste todas?')) return;
    L.forEach(function(li){ var g=andamioDe(li); filas(g).forEach(function(f){ poner(f,{ ok:true, peso:g._kg, reps:g._p.reps }); }); pinta(li); progreso(li); });
  }
  function ponKg(g, v){
    var F=filas(g), O=F.map(ver), jun=O.every(function(o){ return o.ok; }) && O.every(function(o){ return o.peso===O[0].peso; });
    g._kg=v; g._toc=true;
    F.forEach(function(f,i){ if(O[i].ok && !O[i].peso) f._pend=true; if(O[i].ok && (f._pend || jun)) poner(f,{ peso:v }); });
  }
  function instalar(raiz, avisar){
    function fin(li){ cerrarBloque(li); progreso(li); var caja=li.closest('.entreno-uno'); avisar(caja); guardarBorrador(caja); }
    raiz.addEventListener('click', function(ev){
      var b=ev.target.closest && ev.target.closest('[data-ap]'); if(!b) return;
      var li=b.closest('li.ap'), g=li&&andamioDe(li), p=g&&g._p; if(!p) return;
      var a=b.getAttribute('data-ap'), i=b.hasAttribute('data-i')?+b.getAttribute('data-i'):null, F=filas(g), f=i==null?null:F[i], y=b.getBoundingClientRect().top;
      if(a==='serie'){
        if(!ver(f).ok){ if(g._kg) F.forEach(function(x){ x._pend=false; }); poner(f,{ ok:true, peso:g._kg||'', reps:p.reps }); f._pend=!g._kg; g._ed=p.reps?null:i; }
        else g._ed=g._ed===i?null:i;
      }
      else if(a==='reps') poner(f,{ reps:b.getAttribute('data-n') });
      else if(a==='nohecha'){ g._ed=null; if(i>=p.n) f.parentNode.removeChild(f); else poner(f,NADA); }
      else if(a==='listo') g._ed=null;
      else if(a==='mas'||a==='menos'){
        var n=Math.max(0,(num(i==null?g._kg:ver(f).peso)||0)+(a==='mas'?2.5:-2.5)), v=n?coma(n):'';
        if(i==null) ponKg(g,v); else { poner(f,{ peso:v }); f._pend=false; }
      }
      else if(a==='otra'){ if(F.length<20) g.insertAdjacentHTML('beforeend', filaOculta('f',F.length)); g._ed=null; }
      else if(a==='reabre') g._cerr=false;
      if(a!=='reabre' && a!=='listo') li.closest('.entreno-uno').querySelectorAll('li.ap').forEach(function(o){ var q=andamioDe(o); if(o!==li && q && q._p && q._p.k==='f' && !q._cerr && todas(q)){ q._cerr=true; q._ed=null; pinta(o); } });
      pinta(li);
      var otro=li.querySelector('[data-ap="'+a+'"]'+(i==null?':not([data-i])':'[data-i="'+i+'"]')+(b.hasAttribute('data-n')?'[data-n="'+b.getAttribute('data-n')+'"]':''));
      if(otro){ var d=otro.getBoundingClientRect().top-y; if(Math.abs(d)>1) root.scrollBy(0,d); try { otro.focus({ preventScroll:true }); } catch(e){} }
      if(a!=='reabre' && a!=='listo') fin(li);
    });
    raiz.addEventListener('focusin', function(ev){ var t=ev.target; if(t.matches && t.matches('[data-ap-kg],[data-ap-t]')) setTimeout(function(){ if(root.document.activeElement===t && !t._esc) try { t.select(); } catch(e){} },0); if(t.matches && t.matches('[data-ap-kg],[data-ap-t]')) t._esc=false; });
    raiz.addEventListener('input', function(ev){
      var t=ev.target; if(!t.matches) return;
      if(t.classList.contains('fb-marcas')){ guardarBorrador(t.closest('.entreno-uno')); return; }
      if(!t.matches('[data-ap-kg],[data-ap-t]')) return;
      t._esc=true;   /* ya está escribiendo: no se le selecciona lo tecleado */
      var li=t.closest('li.ap'), g=andamioDe(li), p=g&&g._p; if(!p) return;
      var i=t.hasAttribute('data-i')?+t.getAttribute('data-i'):null, f=i==null?null:filas(g)[i];
      if(t.hasAttribute('data-ap-kg')){
        var v=coma(t.value).replace(/[^\d,]/g,'').slice(0,6);
        if(i==null){ ponKg(g,v); if(g._ed==null) li.querySelector('.ap-ser').innerHTML=seriesHTML(g); }
        else { poner(f,{ peso:v }); f._pend=false; var rr=li.querySelector('.ap-s[data-i="'+i+'"] .ap-r'); if(rr) rr.textContent=hechaTxt(ver(f)); }
        t.parentNode.classList.toggle('vac',!v); fin(li); return;
      }
      var al=true; try { al=t.selectionStart===t.value.length; } catch(e){}
      var cp=al?conPuntos(t.value, p.obj, /^delete/.test(ev.inputType||'')):null; if(cp!=null && cp!==t.value) t.value=cp;
      var r=tiempo(t.value,p.obj), txt=r?r.txt:'';
      poner(f,{ ok:!!txt, tiempo:txt });
      var et=t.closest('.ap-t'); et.classList.toggle('con',!!txt); et.querySelector('small').innerHTML=r&&!r.raro?esc(decir(txt)):'&nbsp;';
      fin(li);
      /* Con los dos decimales puestos ya no falta nada: al cuadro siguiente.
         Igual si ha puesto él la coma (11,25 · 2,52,30). */
      if(r && r.dec===2 && !r.raro && /^\d+$|[.,]\d\d$/.test(t.value.trim())){
        t.value=txt; var C=[].slice.call(li.querySelectorAll('[data-ap-t]')), sg=C.slice(C.indexOf(t)+1).filter(function(x){ return !x.value; })[0];
        if(sg) sg.focus(); else t.blur();
      }
    });
    raiz.addEventListener('focusout', function(ev){
      var t=ev.target; if(!t.matches || !t.matches('[data-ap-t]')) return;
      var li=t.closest('li.ap'), g=li&&andamioDe(li), f=g&&filas(g)[+t.getAttribute('data-i')]; if(!f || !g._p) return;
      var o=ver(f); t.value=o.tiempo; t.closest('.ap-t').querySelector('small').innerHTML=pieT(o,g._p);
    });
  }

  var API={ resumen:resumen, planHTML:planHTML, andamio:andamio, montar:montar, instalar:instalar, trasCheck:trasCheck, antesDelCheck:antesDelCheck,
            antesDeGuardar:antesDeGuardar, guardarBorrador:guardarBorrador, olvidar:olvidar, leer:leer, tiempo:tiempo, conPuntos:conPuntos, decir:decir, escribir:escribir, num:num };
  root.APOLANA_APUNTAR=API;
  if(typeof module!=='undefined' && module.exports) module.exports=API;
})(typeof window!=='undefined' ? window : this);
