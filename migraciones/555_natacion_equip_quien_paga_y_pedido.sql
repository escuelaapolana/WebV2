-- 555 · Natación · equipación: QUIÉN PAGA cada prenda y en QUÉ PEDIDO va (Mario, 2-dic-2026)
-- ---------------------------------------------------------------------------
-- Mario quiere sacar de la app, sin hojas paralelas, el pedido al proveedor por
-- tallas y el desglose económico de Natación, Club y particulares.
--   · natacion_equip_lineas.paga: 'natacion' | 'club' | 'particular'; null =
--     automático con sus criterios (_natacion_equip_paga_auto):
--       - lo que paga la familia (precio > 0 y no «sin cargo») → particular;
--       - gorros incluidos → natación;
--       - camiseta y primera chaqueta de la Escuela (gratis o sin cargo) → natación;
--       - camiseta de socios máster y primera chaqueta de nuevos socios máster
--         (gratis o sin cargo) → club.
--     Se puede cambiar a mano (situaciones particulares).
--   · natacion_equip_lineas.pedido: 'actual' | '2027' (lo que espera al pedido
--     de 2027 no va en la hoja del proveedor de ahora).
--   · «valor» de cada prenda: lo que cuesta (precio × unidades; si iba gratis,
--     el precio de catálogo: camiseta, chaqueta, gorro 6 €). Es lo que se imputa.
--   · natacion_equip_linea_destino(linea, paga, pedido): cambia quién paga y
--     mantiene el cobro coherente: pasar a Natación/Club una prenda de pago la
--     deja «sin cargo»; pasar a particular una que no se cobraba la vuelve de
--     pago (si iba gratis, a precio de catálogo). Usa natacion_equip_linea_set,
--     que ya recalcula el total y el enlace de pago.
-- ---------------------------------------------------------------------------
begin;

alter table public.natacion_equip_lineas
  add column if not exists paga   text check (paga is null or paga in ('natacion', 'club', 'particular')),
  add column if not exists pedido text not null default 'actual' check (pedido in ('actual', '2027'));
comment on column public.natacion_equip_lineas.paga is '555 · quién sufraga la prenda (null = automático, _natacion_equip_paga_auto).';
comment on column public.natacion_equip_lineas.pedido is '555 · pedido al proveedor en que va: actual o 2027.';

-- Precio de catálogo de una prenda (para valorar lo que va gratis).
create or replace function public._natacion_equip_precio_catalogo(p_articulo text)
returns numeric language sql stable security definer set search_path to 'public' as $$
  select case p_articulo
           when 'camiseta' then public._natacion_equip_precio_camiseta()
           when 'sudadera' then public._natacion_equip_precio_sudadera()
           when 'gorro'    then 6
           else 0 end;
$$;
revoke all on function public._natacion_equip_precio_catalogo(text) from public, anon, authenticated;

create or replace function public._natacion_equip_paga_auto(p_linea uuid)
returns text language sql stable security definer set search_path to 'public' as $$
  select case
           when l.precio_unitario > 0 and not l.sin_cargo then 'particular'
           when l.articulo = 'gorro' then 'natacion'
           when n.tipo = 'Escuela' then 'natacion'
           else 'club' end
    from public.natacion_equip_lineas l
    left join public.natacion_equip_nadadores n on n.id = l.nadador_id
   where l.id = p_linea;
$$;
revoke all on function public._natacion_equip_paga_auto(uuid) from public, anon, authenticated;

-- El listado de la pantalla, con quién paga, el pedido y el valor de cada prenda.
create or replace function public.natacion_equip_listar()
 returns jsonb language plpgsql stable security definer set search_path to 'public'
as $function$
begin
  if not public.natacion_ropa_puede() then
    raise exception 'Solo quien lleva la natación o su ropa.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', f.id, 'email', f.email, 'contacto', f.contacto, 'telefono', f.telefono, 'estado', f.estado, 'total', f.total,
      'enlace', 'https://atletismoapolana.com/natacion/equipacion/?t=' || f.token,
      'avisado_en', f.avisado_en, 'respondido_en', f.respondido_en, 'llegado_en', f.llegado_en, 'entregado_en', f.entregado_en,
      'pago_estado', p.estado, 'pago_enlace', case when p.token_pago is not null then 'https://atletismoapolana.com/pagar/?t=' || p.token_pago end,
      'nadadores', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'nombre', n.nombre, 'tipo', n.tipo, 'nuevo', n.nuevo) order by n.nombre)
                               from public.natacion_equip_nadadores n where n.familia_id = f.id), '[]'),
      'lineas', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'nadador_id', l.nadador_id, 'articulo', l.articulo, 'nombre', l.nombre,
                                                               'talla', l.talla, 'cantidad', l.cantidad, 'precio', l.precio_unitario,
                                                               'entregado_en', l.entregado_en, 'sin_cargo', l.sin_cargo,
                                                               'paga', coalesce(l.paga, public._natacion_equip_paga_auto(l.id)),
                                                               'paga_manual', l.paga is not null,
                                                               'pedido', l.pedido,
                                                               'valor', l.cantidad * case when l.precio_unitario > 0 then l.precio_unitario
                                                                                          else public._natacion_equip_precio_catalogo(l.articulo) end)
                                         order by l.nombre)
                            from public.natacion_equip_lineas l where l.familia_id = f.id), '[]')
    ) order by lower(coalesce(f.contacto, f.email)))
      from public.natacion_equip_familias f
      left join public.pagos p on p.id = f.pago_id
     where f.temporada = '2026/27' and f.email not like 'prueba-%'), '[]');   -- la familia de prueba no sale
end $function$;

-- Cambiar quién paga una prenda y/o su pedido.
--   p_paga: 'natacion' | 'club' | 'particular' | 'auto' (vuelve al criterio) | null (no se toca)
--   p_pedido: 'actual' | '2027' | null (no se toca)
create or replace function public.natacion_equip_linea_destino(p_linea uuid, p_paga text default null, p_pedido text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_l   public.natacion_equip_lineas%rowtype;
  v_r   jsonb := '{}'::jsonb;
  v_ef  text;
begin
  if not public.natacion_ropa_puede() then raise exception 'Solo quien lleva la natación o su ropa.' using errcode = '42501'; end if;
  select * into v_l from public.natacion_equip_lineas where id = p_linea for update;
  if not found then raise exception 'No encuentro ese artículo.'; end if;
  if p_pedido is not null then
    if p_pedido not in ('actual', '2027') then raise exception 'Pedido no válido.'; end if;
    update public.natacion_equip_lineas set pedido = p_pedido where id = p_linea;
  end if;
  if p_paga is not null then
    if p_paga not in ('natacion', 'club', 'particular', 'auto') then raise exception 'No sé quién es «%».', p_paga; end if;
    if p_paga = 'auto' then
      update public.natacion_equip_lineas set paga = null where id = p_linea;
    else
      -- El cobro a la familia tiene que cuadrar con quién paga.
      if p_paga in ('natacion', 'club') and v_l.precio_unitario > 0 and not v_l.sin_cargo then
        v_r := public.natacion_equip_linea_set(p_linea, null, true, null);          -- deja de cobrarse
      elsif p_paga = 'particular' and v_l.sin_cargo then
        v_r := public.natacion_equip_linea_set(p_linea, null, false, null);         -- vuelve a cobrarse
      elsif p_paga = 'particular' and v_l.precio_unitario = 0 then
        v_r := public.natacion_equip_linea_set(p_linea, null, null, public._natacion_equip_precio_catalogo(v_l.articulo));
      end if;
      update public.natacion_equip_lineas set paga = p_paga where id = p_linea;
    end if;
  end if;
  v_ef := coalesce((select paga from public.natacion_equip_lineas where id = p_linea), public._natacion_equip_paga_auto(p_linea));
  return jsonb_build_object('ok', true, 'paga', v_ef,
           'pedido', (select pedido from public.natacion_equip_lineas where id = p_linea),
           'total', (select total from public.natacion_equip_familias where id = v_l.familia_id)) || v_r;
end $$;
revoke all on function public.natacion_equip_linea_destino(uuid, text, text) from public, anon;
grant execute on function public.natacion_equip_linea_destino(uuid, text, text) to authenticated, service_role;

commit;
