-- 572 · Cuatro pruebas que salen en las actas de la FACV y no estaban en el catálogo
-- (2.000 m y tetratlón son pruebas Sub-14; la ruta no es lo mismo que la pista).
-- Deshacer: update public.pruebas set activa = false where nombre in (…);
insert into public.pruebas (nombre, disciplina, ambito, unidad, mas_es_mejor, orden, activa, distancia_m)
select v.* from (values
  ('2.000 m',        'medio fondo', 'atletismo', 'tiempo', false, 33, true, 2000::numeric),
  ('5 km en ruta',   'fondo',       'atletismo', 'tiempo', false, 41, true, 5000),
  ('10 km en ruta',  'fondo',       'atletismo', 'tiempo', false, 41, true, 10000),
  ('Tetratlón',      'combinada',   'atletismo', 'puntos', true,  80, true, null)
) as v(nombre, disciplina, ambito, unidad, mas_es_mejor, orden, activa, distancia_m)
where not exists (select 1 from public.pruebas p where p.nombre = v.nombre);
