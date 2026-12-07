-- =====================================================================
-- Sistema Veneza — Mapa da loja (rode DEPOIS do schema.sql, produtos.sql e vendas.sql)
-- Cole no SQL Editor e clique em "Run". Pode rodar de novo: não apaga dados.
-- A planta (posição e tamanho das gôndolas) fica em sistema/js/mapa.js. Aqui ficam só:
--   mapa_locais   → o que o Italo anota em cada lugar (setor, prateleiras, observação)
--   mapa_produtos → que produto fica em que lugar (um produto pode estar em mais de um)
-- Id do lugar: "G1-a", "G1-b", "G1-p" (faces e ponta da gôndola), "G6", "H1", "FZ2", "CX1"...
-- =====================================================================

create table if not exists public.mapa_locais (
  id           text primary key check (id ~ '^[A-Z0-9]{1,6}(-[abp])?$'),
  setor        text not null default '' check (length(setor) <= 60),
  prateleiras  smallint check (prateleiras is null or prateleiras between 0 and 20),
  observacao   text not null default '' check (length(observacao) <= 300),
  editado_em   timestamptz not null default now(),
  editado_por  text not null default public.email_atual()
);

create table if not exists public.mapa_produtos (
  codigo     integer not null references public.produtos(codigo) on delete cascade,
  local      text not null check (local ~ '^[A-Z0-9]{1,6}(-[abp])?$'),
  criado_em  timestamptz not null default now(),
  criado_por text not null default public.email_atual(),
  primary key (codigo, local)
);
create index if not exists mapa_produtos_local on public.mapa_produtos (local);

-- Módulos e prateleiras (dez/2026). Cada lado da gôndola é dividido em módulos (1 = o mais perto da entrada) e cada
-- módulo em prateleiras (1 = a de cima; 0 = a base, no chão). "prateleiras" = quantas cada módulo tem, sem a base;
-- "excecoes" = módulos diferentes, {"12": 5}. O produto pode estar no lado sem prateleira (modulo/prateleira null).
alter table public.mapa_locais add column if not exists modulos smallint check (modulos is null or modulos between 0 and 40);
alter table public.mapa_locais add column if not exists base boolean not null default true;
alter table public.mapa_locais add column if not exists excecoes jsonb not null default '{}'::jsonb
  check (jsonb_typeof(excecoes) = 'object');
alter table public.mapa_produtos add column if not exists modulo smallint check (modulo is null or modulo between 1 and 40);
alter table public.mapa_produtos add column if not exists prateleira smallint check (prateleira is null or prateleira between 0 and 20);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'mapa_produtos_posicao_inteira') then
    alter table public.mapa_produtos add constraint mapa_produtos_posicao_inteira check ((modulo is null) = (prateleira is null));
  end if;
end $$;

create or replace function public.mapa_marcar_edicao()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.editado_em  := now();
  new.editado_por := coalesce(nullif(public.email_atual(), ''), 'sistema');
  return new;
end;
$$;
drop trigger if exists mapa_locais_edicao on public.mapa_locais;
create trigger mapa_locais_edicao before insert or update on public.mapa_locais
  for each row execute function public.mapa_marcar_edicao();

alter table public.mapa_locais enable row level security;
alter table public.mapa_produtos enable row level security;
revoke all on public.mapa_locais, public.mapa_produtos from anon;
grant select, insert, update, delete on public.mapa_locais, public.mapa_produtos to authenticated;
drop policy if exists "autorizados podem tudo" on public.mapa_locais;
create policy "autorizados podem tudo" on public.mapa_locais for all to authenticated
  using (public.autorizado()) with check (public.autorizado());
drop policy if exists "autorizados podem tudo" on public.mapa_produtos;
create policy "autorizados podem tudo" on public.mapa_produtos for all to authenticated
  using (public.autorizado()) with check (public.autorizado());

-- Vendas do mês por lugar (soma das vendas dos produtos ligados). security invoker: respeita o RLS.
create or replace function public.mapa_vendas(p_mes date)
returns table (local text, produtos bigint, vendidos bigint, total_centavos bigint, lucro_centavos bigint)
language sql
stable
security invoker
set search_path = public
as $$
  select m.local, count(*) as produtos, count(v.codigo) as vendidos,
         coalesce(sum(v.total_centavos), 0)::bigint, coalesce(sum(v.lucro_centavos), 0)::bigint
  from public.mapa_produtos m
  left join public.vendas_mensais v on v.codigo = m.codigo and v.mes = p_mes
  group by m.local;
$$;
revoke all on function public.mapa_vendas(date) from anon, public;
grant execute on function public.mapa_vendas(date) to authenticated;

-- Produtos de um lugar com as vendas do mês (maior venda primeiro) e a posição (módulo/prateleira)
drop function if exists public.mapa_produtos_do_local(text, date);
create or replace function public.mapa_produtos_do_local(p_local text, p_mes date)
returns table (codigo integer, descricao text, unidade text, preco_centavos bigint, estoque numeric,
               quantidade numeric, total_centavos bigint, lucro_centavos bigint, classe char(1),
               modulo smallint, prateleira smallint)
language sql
stable
security invoker
set search_path = public
as $$
  select p.codigo, p.descricao, p.unidade, p.preco_centavos, p.estoque,
         v.quantidade, v.total_centavos, v.lucro_centavos, v.classe, m.modulo, m.prateleira
  from public.mapa_produtos m
  join public.produtos p on p.codigo = m.codigo
  left join public.vendas_mensais v on v.codigo = m.codigo and v.mes = p_mes
  where m.local = p_local
  order by coalesce(v.total_centavos, 0) desc, p.descricao
  limit 3000;
$$;
revoke all on function public.mapa_produtos_do_local(text, date) from anon, public;
grant execute on function public.mapa_produtos_do_local(text, date) to authenticated;
