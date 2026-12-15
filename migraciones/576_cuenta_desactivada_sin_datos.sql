-- ============================================================
-- 576 · Una cuenta desactivada deja de leer sus datos (plan B2.5)
-- ------------------------------------------------------------
-- mi_perfil_id() no miraba `activo`: una cuenta desactivada (de
-- atleta, familia o entrenador) seguía viendo sus fichas, mensajes,
-- grupos… por todas las políticas que dependen de ella (mis_atletas,
-- soy_entrenador_de, puedo_hablar_con…). Las funciones de papel
-- (es_admin, es_staff, es_tecnico) ya lo miraban.
-- La persona sigue pudiendo entrar y leer su propio perfil (esas
-- políticas van por auth.uid() y el correo), pero nada más.
--
-- Volver atrás: quitar «and coalesce(activo, true)».
-- ============================================================
create or replace function public.mi_perfil_id()
returns uuid
language sql stable security definer
set search_path = public
as $$
  select id from public.perfiles
   where email = (auth.jwt() ->> 'email') and coalesce(activo, true)
   limit 1;
$$;
