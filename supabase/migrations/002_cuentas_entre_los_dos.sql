-- Finanzas Carlos & Sofía · 002: "Cuentas entre los dos"
-- Cómo usarlo: Supabase → SQL Editor → pegar este archivo completo → Run.
-- Se puede correr más de una vez sin error y no borra datos.
-- Hay que correrlo ANTES de abrir la versión nueva de la app.
--
-- Qué hace:
--  1) Cada movimiento guarda "para" (casa, dos, carlos, sofia) y "anotado_por".
--     "persona" sigue siendo quién pagó. Los movimientos viejos quedan con anotado_por = persona
--     y para vacío (la app lo deduce de la categoría).
--  2) Nuevo tipo de movimiento 'saldo': un pago entre los dos (botón "Saldar").
--  3) La categoría de un gasto pasa a ser opcional.
--  4) Nuevo grupo de categorías 'dos' (Los dos) con Salidas, Regalos y Viajes.
--  5) Cada uno puede anotar gastos que pagó el otro; solo quien lo anotó puede editarlo o borrarlo.

-- 1) Columnas nuevas
alter table public.movimientos add column if not exists para text;
alter table public.movimientos add column if not exists anotado_por text;
update public.movimientos set anotado_por = persona where anotado_por is null;
alter table public.movimientos alter column anotado_por set not null;

alter table public.movimientos drop constraint if exists movimientos_para_v2;
alter table public.movimientos add constraint movimientos_para_v2
  check (para is null or para in ('casa', 'dos', 'carlos', 'sofia'));
alter table public.movimientos drop constraint if exists movimientos_anotado_por_v2;
alter table public.movimientos add constraint movimientos_anotado_por_v2
  check (anotado_por in ('carlos', 'sofia'));

-- 2) y 3) Reglas por tipo: se quitan las de 001 (todas las que mencionan "tipo") y se ponen las nuevas.
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.movimientos'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%tipo%'
  loop
    execute format('alter table public.movimientos drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.movimientos add constraint movimientos_tipo_v2
  check (tipo in ('gasto', 'aporte', 'retiro', 'pago_deuda', 'saldo'));
alter table public.movimientos add constraint movimientos_destino_v2 check (case tipo
  when 'gasto' then meta_id is null and deuda_id is null
  when 'saldo' then categoria_id is null and meta_id is null and deuda_id is null
    and para in ('carlos', 'sofia') and para <> persona
  when 'pago_deuda' then deuda_id is not null and categoria_id is null and meta_id is null
  else meta_id is not null and categoria_id is null and deuda_id is null end);

-- 4) Grupo "Los dos"
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.categorias'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%grupo%'
  loop
    execute format('alter table public.categorias drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.categorias add constraint categorias_grupo_v2
  check (grupo in ('casa', 'imprevisto', 'dos', 'personal'));
alter table public.categorias add constraint categorias_persona_v2
  check ((grupo = 'personal') = (persona is not null));

insert into public.categorias (id, grupo, persona, nombre, orden) values
  ('dos-salidas', 'dos', null, 'Salidas', 1),
  ('dos-regalos', 'dos', null, 'Regalos', 2),
  ('dos-viajes', 'dos', null, 'Viajes', 3)
on conflict (id) do nothing;

-- 5) Quién puede escribir movimientos: quien los anotó.
drop policy if exists "cada uno lo suyo" on public.movimientos;
drop policy if exists "quien anota edita" on public.movimientos;
create policy "quien anota edita" on public.movimientos for all to authenticated
  using (anotado_por = public.mi_persona())
  with check (anotado_por = public.mi_persona());
