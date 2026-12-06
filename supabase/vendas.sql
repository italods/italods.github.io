-- =====================================================================
-- Sistema Veneza — Vendas do mês por produto (da "Curva ABC de Produtos - Vendas" do Diamante)
-- Rode DEPOIS do schema.sql e do produtos.sql. Cole no SQL Editor e clique em "Run".
-- Pode rodar de novo: não apaga dados. Valores em CENTAVOS.
-- Uma linha por produto e mês (mes = dia 1). Importar o mesmo mês de novo substitui os números do mês.
-- lucro_centavos = null quando o produto não tem custo no Diamante (aparece com 100% de lucro).
-- =====================================================================

create table if not exists public.vendas_mensais (
  mes            date not null check (extract(day from mes) = 1),
  codigo         integer not null check (codigo > 0),             -- código do produto no Diamante
  descricao      text not null check (length(btrim(descricao)) between 1 and 120),
  unidade        text check (unidade is null or length(unidade) <= 6),
  quantidade     numeric(14,4) not null default 0,
  total_centavos bigint not null,
  lucro_centavos bigint,                                          -- null = sem custo cadastrado
  classe         char(1) check (classe is null or classe in ('A', 'B', 'C')),
  estoque        numeric(14,4),                                  -- estoque no dia do relatório
  importado_em   timestamptz not null default now(),
  importado_por  text not null default public.email_atual(),
  primary key (mes, codigo)
);
create index if not exists vendas_mensais_codigo on public.vendas_mensais (codigo);

alter table public.vendas_mensais enable row level security;
revoke all on public.vendas_mensais from anon;
grant select, insert, update, delete on public.vendas_mensais to authenticated;
drop policy if exists "autorizados podem tudo" on public.vendas_mensais;
create policy "autorizados podem tudo" on public.vendas_mensais
  for all to authenticated
  using (public.autorizado())
  with check (public.autorizado());

-- Produtos com estoque que não venderam nada no mês (os "parados"), maior valor parado primeiro.
-- security invoker: respeita o RLS de quem chama.
create or replace function public.vendas_parados(p_mes date, p_limite integer default 60)
returns table (codigo integer, descricao text, unidade text, estoque numeric, preco_centavos bigint,
               valor_centavos bigint, total bigint, valor_total bigint)
language sql
stable
security invoker
set search_path = public
as $$
  with parados as (
    select p.codigo, p.descricao, p.unidade, p.estoque, p.preco_centavos,
           round(p.estoque * coalesce(p.preco_centavos, 0))::bigint as valor_centavos
    from public.produtos p
    where p.estoque > 0
      and not exists (select 1 from public.vendas_mensais v where v.mes = p_mes and v.codigo = p.codigo)
  )
  select codigo, descricao, unidade, estoque, preco_centavos, valor_centavos, count(*) over () as total,
         (sum(valor_centavos) over ())::bigint as valor_total
  from parados
  order by valor_centavos desc, descricao
  limit greatest(1, least(coalesce(p_limite, 60), 500));
$$;
revoke all on function public.vendas_parados(date, integer) from anon, public;
grant execute on function public.vendas_parados(date, integer) to authenticated;
