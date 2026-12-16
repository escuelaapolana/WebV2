-- Ejemplo (16-dic-2026): cómo se crearon las sesiones especiales de natación de Navidad (mig 577).
-- Copiar, cambiar fechas, piscinas y monitores, y ejecutarlo con bash .secrets/psql.sh -f. Después, apuntarlo con herramientas/diario.py --nota.
-- OJO: el bloque 4 (anular una reserva concreta) era de ese día: quitarlo o cambiar el id.
begin;
-- 1 · Sesiones de Navidad (Máster)
with s(fecha, hora, hora_fin, lugar, monitor, nota) as (values
  ('2026-12-21'::date, '14:00'::time, '16:00'::time, 'Piscina de Babel', 'Mario',  'Van los del lunes 15:30. Si no vas, date de baja.'),
  ('2026-12-22', '14:00', '16:00', 'Piscina de Babel', 'Lorena', 'Sesión abierta: apúntate si quieres venir (7 por calle).'),
  ('2026-12-23', '14:00', '16:00', 'Piscina de Babel', 'Lorena', 'Van los del miércoles 15:30. Si no vas, date de baja.'),
  ('2026-12-28', '15:30', '16:30', 'Piscina Monte Tossal', 'Mario', 'Van los del lunes 15:30. Si no vas, date de baja.'),
  ('2026-12-29', '15:30', '16:30', 'Piscina Monte Tossal', 'Mario', 'Sesión abierta: apúntate si quieres venir (7 por calle).'),
  ('2026-12-30', '15:30', '16:30', 'Piscina Monte Tossal', 'Mario', 'Van los del miércoles 15:30. Si no vas, date de baja.'),
  ('2027-01-04', '15:30', '16:30', 'Piscina Monte Tossal', 'Mario', 'Van los del lunes 15:30. Si no vas, date de baja.'))
insert into natacion_especiales (fecha, hora, hora_fin, lugar, monitor, nota)
select fecha, hora, hora_fin, lugar, monitor, nota from s
 where not exists (select 1 from natacion_especiales e where e.fecha = s.fecha and e.hora = s.hora);

-- 2 · Los fijos del lunes y del miércoles 15:30, a las de su día
insert into natacion_especial_apuntados (especial_id, acceso_id, atleta_id, nombre, calle, origen, estado, bono_mas)
select e.id, i.acceso_id, i.atleta_id, i.nombre,
       case when i.nivel = 'Iniciación' then 'C1' when i.nivel = 'Perfeccionamiento' then 'C2'
            when i.calle = 'C1' then 'C1' else 'C2' end,
       'fijo',
       case when exists (select 1 from natacion_ausencias au where au.acceso_id = i.acceso_id and au.franja_id = i.franja_id and au.fecha = e.fecha) then 'baja' else 'apuntado' end,
       exists (select 1 from natacion_ausencias au where au.acceso_id = i.acceso_id and au.franja_id = i.franja_id and au.fecha = e.fecha and au.origen = 'aviso')
  from natacion_especiales e
  join natacion_franjas f on f.activa and f.hora = '15:30' and f.dia = extract(isodow from e.fecha)::int and f.dia in (1, 3)
  join natacion_inscripciones i on i.franja_id = f.id and i.activa and i.tipo = 'Máster' and i.acceso_id is not null
 where e.fecha between '2026-12-21' and '2027-01-04'
on conflict (especial_id, acceso_id) do nothing;

-- 3 · Cierres de Vía Parque que faltaban (un día por fila; 26-dic y 2-ene, sábados en Tossal: sin clase)
insert into calendario_excepciones (fecha, tipo, motivo, seccion)
select d, 'cierre',
       case when extract(isodow from d) = 6 then 'Sin clase por Navidad.'
            else 'Piscina Vía Parque cerrada por mantenimiento (21-dic a 7-ene). El Máster tiene sesiones especiales en Babel y Monte Tossal.' end,
       'natacion'
  from unnest(array['2026-12-22','2026-12-23','2026-12-26','2026-12-28','2026-12-29','2026-12-30','2027-01-02','2027-01-04','2027-01-05','2027-01-06','2027-01-07']::date[]) d
 where not exists (select 1 from calendario_excepciones x where x.activa and x.seccion = 'natacion' and x.fecha = d);

-- 4 · La reserva del viernes 18 (ya cerrado): se anula y se devuelve el bono
select set_config('request.jwt.claims', '{"email":"andres.apolana@gmail.com","role":"authenticated"}', true);
select natacion_cancelar_reserva('fce61f57-3d9f-43a1-8e3e-0052c067275d');
commit;

select e.fecha, to_char(e.hora,'HH24:MI') h, e.lugar, e.monitor,
       count(a.*) filter (where a.estado='apuntado') apuntados, count(a.*) filter (where a.estado='baja') bajas,
       string_agg(distinct a.calle||':'||(select count(*) from natacion_especial_apuntados z where z.especial_id=e.id and z.calle=a.calle and z.estado='apuntado'), ' ') calles
  from natacion_especiales e left join natacion_especial_apuntados a on a.especial_id=e.id group by e.id order by e.fecha;
select fecha, tipo, left(motivo,40), seccion from calendario_excepciones where activa and seccion='natacion' and fecha between '2026-12-18' and '2027-01-08' order by fecha;
select estado from natacion_reservas where id='fce61f57-3d9f-43a1-8e3e-0052c067275d';
