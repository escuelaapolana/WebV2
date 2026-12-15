-- ============================================================
-- 575 · Tablas privadas sin permiso de lectura para visitantes (plan B2.5)
-- ------------------------------------------------------------
-- Estas 26 tablas tenían SELECT concedido a anon pero ninguna política
-- RLS que le dejara ver filas: hoy un visitante ya recibe 0 filas. Se
-- quita el permiso como segunda barrera (si un día se desactivara la
-- RLS por error, no quedarían a la vista). Las vistas públicas que las
-- usan (cubo_clases_ocupacion, ranking_marcas, sesiones_agenda) son de
-- dueño y no dependen de este permiso.
--
-- Volver atrás: grant select on public.<tabla> to anon;
-- ============================================================
revoke select on
  public.atleta_medallas, public.ausencias, public.competicion_atleta, public.cubo_clases,
  public.ejercicios, public.entrevista_inicial, public.importaciones, public.inscripciones_eventos,
  public.juego_rangos, public.liga_ajustes_puntos, public.liga_categorias, public.medallas,
  public.microciclos, public.perfil_juego, public.peticiones_redes, public.plantillas_bloque,
  public.plantillas_microciclo, public.plantillas_semana, public.registros_sesion, public.reto_logros,
  public.retos, public.rm_atleta, public.sesion_inscripciones, public.sesiones,
  public.test_baterias, public.test_resultados
from anon;
