#!/usr/bin/env python3
"""
academia_drive.py · los entrenamientos de Academia AC98, ordenados, en el Drive de Andrés.

    python3 herramientas/academia_drive.py

Escribe en la carpeta de Drive para escritorio (se sube sola):
  «Apolana · Academia · Entrenamientos/»
     Por atleta/<Nombre Apellidos>.docx   ← su historial, del más antiguo al más nuevo,
                                            por mes y semana, con lo que hizo (feedback)
     Academia AC98 · grupo completo.docx  ← cada día, las sesiones del grupo; si varios
                                            hicieron la misma, sale una vez con sus nombres
Cada vez se reescriben enteros desde la base (tabla sesiones + registros_sesion),
así que un entreno corregido en la app sale corregido aquí. Solo sesiones
publicadas y no archivadas. Necesita .secrets/psql.sh. Lo lanza launchd cada noche.

Los .docx se hacen a mano (zip + WordprocessingML) para no instalar nada.
"""
import json, os, subprocess, zipfile, datetime as dt
from xml.sax.saxutils import escape

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DRIVE = os.path.expanduser('~/Library/CloudStorage/GoogleDrive-andres.clavero@atletismoapolana.com/Mi unidad')
DEST = os.path.join(DRIVE, 'Apolana · Academia · Entrenamientos')

SQL = r"""
select coalesce(json_agg(x order by x.fecha, x.titulo), '[]') from (
  select s.id, s.fecha, coalesce(s.titulo,'') titulo, s.objetivo, s.bloques,
         s.duracion_min, s.lugar,
         (select json_agg(json_build_object('id', a.id, 'nombre', trim(a.nombre||' '||coalesce(a.apellidos,'')))
                 order by a.nombre)
            from atletas a where a.id = any(s.atletas_ids)) atletas,
         (select json_agg(json_build_object('atleta_id', r.atleta_id, 'estado', r.estado, 'rpe', r.rpe,
                 'sensacion', r.sensacion_general, 'notas', r.notas_atleta, 'marcas', r.marcas_texto,
                 'tiempos', r.tiempos_reales, 'molestias', coalesce(r.molestia_localizacion, r.molestias::text),
                 'motivo_no', r.motivo_no_hecho, 'nota_no', r.nota_no_hecho, 'pct', r.completado_pct))
            from registros_sesion r where r.sesion_id = s.id) registros
    from sesiones s join grupos g on g.id = s.grupo_id
   where (g.nombre ilike '%academia%' or g.nombre ilike '%ac98%')
     and s.archivada_en is null and coalesce(s.publicada, true)
) x;
"""

DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']
MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
         'septiembre', 'octubre', 'noviembre', 'diciembre']


# ---------- .docx mínimo ----------
class Doc:
    def __init__(self, titulo):
        self.p = []
        self.h(titulo, 'Title')

    def _run(self, texto, negrita=False, gris=False, cursiva=False):
        pr = ''
        if negrita: pr += '<w:b/>'
        if cursiva: pr += '<w:i/>'
        if gris: pr += '<w:color w:val="6E6656"/>'
        partes = str(texto).split('\n')
        out = ''
        for i, t in enumerate(partes):
            if i: out += '<w:r><w:br/></w:r>'
            out += '<w:r>%s<w:t xml:space="preserve">%s</w:t></w:r>' % (
                '<w:rPr>%s</w:rPr>' % pr if pr else '', escape(t))
        return out

    def h(self, texto, estilo):
        self.p.append('<w:p><w:pPr><w:pStyle w:val="%s"/></w:pPr>%s</w:p>' % (estilo, self._run(texto)))

    def par(self, *trozos, sangria=0):
        ind = '<w:pPr><w:ind w:left="%d"/><w:spacing w:after="40"/></w:pPr>' % sangria
        self.p.append('<w:p>%s%s</w:p>' % (ind, ''.join(self._run(*t) if isinstance(t, tuple) else self._run(t) for t in trozos)))

    def guardar(self, ruta):
        doc = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
               '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
               + ''.join(self.p) +
               '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr>'
               '</w:body></w:document>')
        def est(i, nombre, tam, color='26374B', antes=240, bold=True):
            return ('<w:style w:type="paragraph" w:styleId="%s"><w:name w:val="%s"/><w:basedOn w:val="Normal"/>'
                    '<w:pPr><w:keepNext/><w:spacing w:before="%d" w:after="80"/></w:pPr>'
                    '<w:rPr>%s<w:color w:val="%s"/><w:sz w:val="%d"/></w:rPr></w:style>') % (i, nombre, antes, '<w:b/>' if bold else '', color, tam)
        estilos = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                   '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                   '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="21"/></w:rPr></w:rPrDefault></w:docDefaults>'
                   '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
                   + est('Title', 'Title', 40, antes=0) + est('Heading1', 'heading 1', 32, '22496D', 360)
                   + est('Heading2', 'heading 2', 26, '22496D', 240) + est('Heading3', 'heading 3', 22, '26374B', 200)
                   + '</w:styles>')
        tipos = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                 '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                 '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                 '<Default Extension="xml" ContentType="application/xml"/>'
                 '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
                 '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
                 '</Types>')
        rels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
                '</Relationships>')
        drels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                 '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                 '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
                 '</Relationships>')
        # Se arma fuera de Drive y se copia encima: desde launchd, Drive no deja
        # renombrar sobre un fichero que ya existe (os.replace da EPERM).
        import tempfile, shutil
        fd, tmp = tempfile.mkstemp(suffix='.docx'); os.close(fd)
        with zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as z:
            z.writestr('[Content_Types].xml', tipos)
            z.writestr('_rels/.rels', rels)
            z.writestr('word/_rels/document.xml.rels', drels)
            z.writestr('word/document.xml', doc)
            z.writestr('word/styles.xml', estilos)
        try:
            shutil.copyfile(tmp, ruta)
        except PermissionError:
            # Fichero creado desde otra app (p. ej. lanzado a mano): se quita y se pone de nuevo.
            os.remove(ruta)
            shutil.copyfile(tmp, ruta)
        os.remove(tmp)


# ---------- contenido ----------
def linea_fila(f):
    t = (f.get('ejercicio') or '').strip()
    extra = []
    for k, nom in (('series', ''), ('distancia', ''), ('ritmo', 'ritmo '), ('carga', 'carga '),
                   ('descanso', 'rec. '), ('desnivel_m', 'desnivel '), ('calzado', ''), ('detalle', ''), ('observaciones', '')):
        v = f.get(k)
        if v not in (None, '', []):
            extra.append(nom + str(v))
    return t + (' · ' + ' · '.join(extra) if extra else '')


def escribir_sesion(doc, s):
    for b in (s.get('bloques') or []):
        cab = (b.get('etiqueta') or '').strip()
        lineas = [linea_fila(f) for f in (b.get('filas') or []) if linea_fila(f)]
        if b.get('nota_cab'): lineas.insert(0, str(b['nota_cab']))
        if b.get('nota_pie'): lineas.append(str(b['nota_pie']))
        if not lineas and not cab:
            continue
        doc.par((cab + ': ' if cab else '', True), ' / '.join(lineas) if len(lineas) <= 2 else '', sangria=280)
        if len(lineas) > 2:
            for l in lineas:
                doc.par('– ' + l, sangria=560)


def texto_registro(r):
    if not r:
        return None
    partes = []
    est = (r.get('estado') or '').replace('_', ' ')
    if est: partes.append(est)
    if r.get('pct') not in (None, 100): partes.append('%s %%' % r['pct'])
    if r.get('rpe') is not None: partes.append('RPE %s' % r['rpe'])
    if r.get('sensacion') not in (None, ''): partes.append('sensación %s' % r['sensacion'])
    if r.get('molestias') not in (None, '', 'false', 'False'): partes.append('molestias: %s' % r['molestias'])
    for k, nom in (('marcas', 'marcas'), ('notas', 'notas'), ('motivo_no', 'motivo'), ('nota_no', '')):
        v = r.get(k)
        if v not in (None, '', [], {}):
            if not isinstance(v, str): v = json.dumps(v, ensure_ascii=False)
            partes.append((nom + ': ' if nom else '') + v.strip())
    return ' · '.join(partes) or None


def fecha_bonita(d):
    return '%s %d %s' % (DIAS[d.weekday()].capitalize(), d.day, MESES[d.month - 1])


def lunes(d):
    return d - dt.timedelta(days=d.weekday())


def doc_atleta(nombre, sesiones):
    doc = Doc(nombre + ' · entrenamientos de Academia AC98')
    doc.par(('Del más antiguo al más nuevo. Se actualiza solo cada noche desde la app; ', False, True),
            ('generado el %s.' % dt.date.today().strftime('%d/%m/%Y'), False, True))
    mes = semana = None
    for s, reg in sesiones:
        d = dt.date.fromisoformat(s['fecha'])
        if (d.year, d.month) != mes:
            mes = (d.year, d.month); doc.h('%s %d' % (MESES[d.month - 1].capitalize(), d.year), 'Heading1')
        if lunes(d) != semana:
            semana = lunes(d); doc.h('Semana del %d de %s' % (semana.day, MESES[semana.month - 1]), 'Heading2')
        doc.h(fecha_bonita(d) + (' · ' + s['titulo'] if s['titulo'] else ''), 'Heading3')
        escribir_sesion(doc, s)
        t = texto_registro(reg)
        if not t and d > dt.date.today():
            t = None; vacio = ('todavía no toca', False, True)
        else:
            vacio = ('sin apuntar', False, True)
        doc.par(('Lo que hizo: ', True), t if t else vacio, sangria=280)
    return doc


def doc_grupo(datos):
    doc = Doc('Academia AC98 · entrenamientos del grupo')
    doc.par(('Cada día, las sesiones del grupo. Si varios atletas hicieron la misma, sale una vez con sus nombres. ', False, True),
            ('Generado el %s.' % dt.date.today().strftime('%d/%m/%Y'), False, True))
    por_dia = {}
    for s in datos:
        clave = (s['titulo'], json.dumps([{k: v for k, v in b.items() if k != 'filas'} | {'filas': [linea_fila(f) for f in b.get('filas') or []]}
                                          for b in (s.get('bloques') or [])], ensure_ascii=False, sort_keys=True))
        g = por_dia.setdefault(s['fecha'], {}).setdefault(clave, {'s': s, 'nombres': []})
        g['nombres'] += [a['nombre'] for a in (s.get('atletas') or [])]
    mes = semana = None
    for fecha in sorted(por_dia):
        d = dt.date.fromisoformat(fecha)
        if (d.year, d.month) != mes:
            mes = (d.year, d.month); doc.h('%s %d' % (MESES[d.month - 1].capitalize(), d.year), 'Heading1')
        if lunes(d) != semana:
            semana = lunes(d); doc.h('Semana del %d de %s' % (semana.day, MESES[semana.month - 1]), 'Heading2')
        doc.h(fecha_bonita(d), 'Heading3')
        for g in por_dia[fecha].values():
            nombres = ', '.join(sorted(set(n.split(' ')[0] for n in g['nombres']))) or '—'
            doc.par((g['s']['titulo'] or 'Sesión', True), ('  ·  ' + nombres, False, False, True))
            escribir_sesion(doc, g['s'])
    return doc


def main():
    # --si-toca (tarea de launchd cada hora): solo si la última vez fue hace más
    # de 20 h. El Mac rara vez está encendido a una hora fija de noche.
    sello = os.path.expanduser('~/Proyectos/Apolana-backups/registro/academia-drive.sello')
    if '--si-toca' in os.sys.argv:
        import time
        if os.path.exists(sello) and time.time() - os.path.getmtime(sello) < 20 * 3600:
            return
    if not os.path.isdir(DRIVE):
        raise SystemExit('No encuentro Google Drive para escritorio (%s).' % DRIVE)
    r = subprocess.run(['bash', os.path.join(RAIZ, '.secrets', 'psql.sh'), '-At', '-v', 'ON_ERROR_STOP=1'],
                       input='begin; set transaction read only;\n' + SQL + '\nrollback;\n',
                       capture_output=True, text=True)
    if r.returncode:
        raise SystemExit(r.stderr.strip())
    # json_agg separa los elementos con saltos de línea: se junta todo lo que va
    # entre el primer «[» y el ROLLBACK.
    lineas = r.stdout.splitlines()
    ini = next(i for i, l in enumerate(lineas) if l.startswith('['))
    fin = max(i for i, l in enumerate(lineas) if l.rstrip().endswith(']'))
    datos = json.loads('\n'.join(lineas[ini:fin + 1]))
    por_atleta = {}
    for s in datos:
        regs = {x['atleta_id']: x for x in (s.get('registros') or [])}
        for a in (s.get('atletas') or []):
            por_atleta.setdefault(a['nombre'], []).append((s, regs.get(a['id'])))
    carpeta = os.path.join(DEST, 'Por atleta')
    os.makedirs(carpeta, exist_ok=True)
    for nombre, ses in sorted(por_atleta.items()):
        doc_atleta(nombre, ses).guardar(os.path.join(carpeta, nombre + '.docx'))
    doc_grupo(datos).guardar(os.path.join(DEST, 'Academia AC98 · grupo completo.docx'))
    open(sello, 'w').write(dt.datetime.now().isoformat())
    print('Sesiones: %d · atletas: %d → %s' % (len(datos), len(por_atleta), DEST))


if __name__ == '__main__':
    main()
