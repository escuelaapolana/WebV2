#!/usr/bin/env python3
"""
comprobar_js.py · que ningún JavaScript de la web tenga un error de sintaxis
(plan maestro B0.6). Revisa assets/**/*.js y los <script> sin src de cada
página .html. Necesita node. Sale con 1 si algo falla.

    python3 herramientas/comprobar_js.py
"""
import os, re, subprocess, sys, tempfile

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SALTAR = {'.git', '.claude', 'node_modules', '.secrets', 'supabase', 'maquetas'}
SCRIPT = re.compile(r'<script(?![^>]*\bsrc=)([^>]*)>(.*?)</script>', re.S | re.I)


def ficheros(ext):
    for base, dirs, files in os.walk(RAIZ):
        dirs[:] = [d for d in dirs if d not in SALTAR and '_maqueta' not in d]
        for f in files:
            if f.endswith(ext):
                yield os.path.join(base, f)


def check(codigo, nombre):
    with tempfile.NamedTemporaryFile('w', suffix='.js', delete=False, encoding='utf-8') as t:
        t.write(codigo)
    r = subprocess.run(['node', '--check', t.name], capture_output=True, text=True)
    os.unlink(t.name)
    if r.returncode:
        msg = '\n'.join(l for l in r.stderr.splitlines() if 'SyntaxError' in l or l.strip().startswith('^'))
        print('✗ %s\n  %s' % (nombre, msg or r.stderr.strip()[:300]))
        return False
    return True


def main():
    malos = n = 0
    for f in ficheros('.js'):
        n += 1
        if not check(open(f, encoding='utf-8').read(), os.path.relpath(f, RAIZ)):
            malos += 1
    for f in ficheros('.html'):
        # los comentarios HTML y los de CSS pueden nombrar «<script>» sin serlo
        html = re.sub(r'<!--.*?-->|<style[^>]*>.*?</style>', '', open(f, encoding='utf-8').read(), flags=re.S | re.I)
        for i, m in enumerate(SCRIPT.finditer(html)):
            attrs = m.group(1).lower()
            if 'json' in attrs or 'template' in attrs or 'importmap' in attrs:
                continue
            tipo_modulo = 'module' in attrs
            codigo = m.group(2)
            if not codigo.strip():
                continue
            n += 1
            nombre = '%s (script %d%s)' % (os.path.relpath(f, RAIZ), i + 1, ', módulo' if tipo_modulo else '')
            if tipo_modulo:
                codigo = '(async () => {\n' + re.sub(r'^\s*(import|export)\b.*$', '', codigo, flags=re.M) + '\n})();'
            if not check(codigo, nombre):
                malos += 1
    print('%d trozos de JavaScript revisados, %d con errores.' % (n, malos))
    sys.exit(1 if malos else 0)


if __name__ == '__main__':
    main()
