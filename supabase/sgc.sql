-- =====================================================================
-- Sistema Veneza — Vendas antigas do SGC (sistema da loja antes do Diamante, até set/2026)
-- Rode DEPOIS do schema.sql, produtos.sql, vendas.sql e cupons-drive.sql. Cole no SQL Editor e clique em "Run".
-- Pode rodar de novo: não apaga dados. Valores em CENTAVOS.
--
-- Os PDFs do "Relatorio de Itens Vendidos" ficam na pasta "Vendas-Mes-a-Mes" do Drive da loja. O Apps Script
-- (supabase/apps-script/sgc.gs, uma vez) manda cada PDF para a função sgc-vendas, que lê (sgc.js) e grava aqui com a
-- service_role. A tela só lê (autorizados). Um mês importado de novo substitui o mês inteiro.
-- O produto do SGC liga ao do Diamante pelo código de barras sem os zeros da frente (8 dígitos ou mais).
-- =====================================================================

create table if not exists public.vendas_sgc (
  mes            date not null check (extract(day from mes) = 1),
  codigo         text not null check (codigo ~ '^\d{1,14}$'),        -- código de barras (ou código interno do SGC)
  chave          text generated always as (
                   case when length(ltrim(codigo, '0')) >= 8 then ltrim(codigo, '0') end) stored,
  descricao      text not null check (length(btrim(descricao)) between 1 and 120),
  unidade        text check (unidade is null or length(unidade) <= 6),
  quantidade     numeric(14,4) not null default 0,
  total_centavos bigint not null,
  arquivo        text,                                              -- nome do PDF de onde veio
  importado_em   timestamptz not null default now(),
  primary key (mes, codigo)
);
create index if not exists vendas_sgc_chave on public.vendas_sgc (chave);

-- Arquivos já lidos (para não ler de novo o que não mudou)
create table if not exists public.sgc_arquivos (
  arquivo_id   text primary key check (arquivo_id ~ '^[A-Za-z0-9_-]{10,100}$'),
  nome         text not null,
  modificado   timestamptz,
  situacao     text not null check (situacao in ('gravado', 'sem_meses', 'nao_e_sgc', 'erro')),
  meses        text,                                                -- "2026-08, 2026-09"
  produtos     integer,
  vendido_centavos bigint,
  detalhe      text,
  lido_em      timestamptz not null default now()
);

alter table public.vendas_sgc enable row level security;
alter table public.sgc_arquivos enable row level security;
revoke all on public.vendas_sgc, public.sgc_arquivos from anon, authenticated;
grant select on public.vendas_sgc, public.sgc_arquivos to authenticated;
drop policy if exists "autorizados leem" on public.vendas_sgc;
create policy "autorizados leem" on public.vendas_sgc for select to authenticated using (public.autorizado());
drop policy if exists "autorizados leem" on public.sgc_arquivos;
create policy "autorizados leem" on public.sgc_arquivos for select to authenticated using (public.autorizado());

-- Grava um mês inteiro (substitui o que havia). Só a função sgc-vendas chama (service_role).
create or replace function public.sgc_gravar_mes(p_mes date, p_arquivo text, p_itens jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare n integer;
begin
  delete from public.vendas_sgc where mes = p_mes;
  insert into public.vendas_sgc (mes, codigo, descricao, unidade, quantidade, total_centavos, arquivo)
  select p_mes, i->>'codigo', left(btrim(i->>'descricao'), 120), nullif(left(i->>'unidade', 6), ''),
         (i->>'quantidade')::numeric, (i->>'total_centavos')::bigint, left(p_arquivo, 200)
  from jsonb_array_elements(p_itens) i
  where (i->>'codigo') ~ '^\d{1,14}$' and length(btrim(coalesce(i->>'descricao', ''))) > 0;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.sgc_gravar_mes(date, text, jsonb) from public, anon, authenticated;
grant execute on function public.sgc_gravar_mes(date, text, jsonb) to service_role;

-- Venda mês a mês de um produto do Diamante: { chave, meses_sgc, meses_diamante, sgc: [{mes,q,t}], diamante: [{mes,q,t}] }
create or replace function public.produto_historico(p_codigo integer)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with p as (
    select codigo, case when length(ltrim(ean, '0')) >= 8 then ltrim(ean, '0') end as chave
    from public.produtos where codigo = p_codigo
  )
  select jsonb_build_object(
    'chave', (select chave from p),
    'meses_sgc', coalesce((select jsonb_agg(m order by m) from (select distinct mes as m from public.vendas_sgc) x), '[]'),
    'meses_diamante', coalesce((select jsonb_agg(m order by m) from (select distinct mes as m from public.vendas_mensais) x), '[]'),
    'sgc', coalesce((select jsonb_agg(jsonb_build_object('mes', s.mes, 'q', s.quantidade, 't', s.total_centavos) order by s.mes)
                     from public.vendas_sgc s, p where p.chave is not null and s.chave = p.chave), '[]'),
    'diamante', coalesce((select jsonb_agg(jsonb_build_object('mes', v.mes, 'q', v.quantidade, 't', v.total_centavos) order by v.mes)
                          from public.vendas_mensais v where v.codigo = p_codigo), '[]'));
$$;
revoke all on function public.produto_historico(integer) from anon, public;
grant execute on function public.produto_historico(integer) to authenticated;

-- Resumo do SGC de vários produtos (lista de parados): última venda, meses com venda e média por mês
create or replace function public.sgc_resumo(p_codigos integer[])
returns table (codigo integer, ultima date, meses_com_venda integer, quantidade numeric, meses_sgc integer)
language sql
stable
security invoker
set search_path = public
as $$
  select p.codigo, max(s.mes) filter (where s.quantidade > 0), count(s.mes) filter (where s.quantidade > 0)::integer,
         coalesce(sum(s.quantidade), 0), (select count(distinct mes) from public.vendas_sgc)::integer
  from public.produtos p
  left join public.vendas_sgc s on s.chave = ltrim(p.ean, '0') and length(ltrim(p.ean, '0')) >= 8
  where p.codigo = any(p_codigos)
  group by p.codigo;
$$;
revoke all on function public.sgc_resumo(integer[]) from anon, public;
grant execute on function public.sgc_resumo(integer[]) to authenticated;

-- Comparativo completo para a planilha (um json só, sem o limite de linhas da API):
-- produtos do Diamante em uso (estoque <> 0, vendidos no Diamante ou achados no SGC) e os do SGC que não acharam par.
create or replace function public.vendas_comparativo()
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with p as (
    select codigo, descricao, unidade, estoque, preco_centavos,
           case when length(ltrim(ean, '0')) >= 8 then ltrim(ean, '0') end as chave
    from public.produtos
  ),
  s as (select chave, jsonb_object_agg(to_char(mes, 'YYYY-MM'), quantidade) as m from public.vendas_sgc where chave is not null group by chave),
  d as (select codigo, jsonb_object_agg(to_char(mes, 'YYYY-MM'), quantidade) as m from public.vendas_mensais group by codigo),
  usados as (select chave from p where chave is not null)
  select jsonb_build_object(
    'meses_sgc', coalesce((select jsonb_agg(m order by m) from (select distinct mes as m from public.vendas_sgc) x), '[]'),
    'meses_diamante', coalesce((select jsonb_agg(m order by m) from (select distinct mes as m from public.vendas_mensais) x), '[]'),
    'produtos', coalesce((select jsonb_agg(jsonb_build_array(p.codigo, p.chave, p.descricao, p.unidade, p.estoque, p.preco_centavos,
                                   coalesce(s.m, '{}'), coalesce(d.m, '{}')) order by p.descricao)
                          from p left join s on s.chave = p.chave left join d on d.codigo = p.codigo
                          where coalesce(p.estoque, 0) <> 0 or s.m is not null or d.m is not null), '[]'),
    'so_sgc', coalesce((select jsonb_agg(jsonb_build_array(x.codigo, x.descricao, x.unidade, x.m) order by x.descricao) from (
                          select max(codigo) as codigo, max(descricao) as descricao, max(unidade) as unidade,
                                 jsonb_object_agg(to_char(mes, 'YYYY-MM'), quantidade) as m
                          from (select distinct on (coalesce(chave, codigo), mes) coalesce(chave, codigo) as k, codigo, descricao, unidade, mes, quantidade
                                from public.vendas_sgc where chave is null or chave not in (select chave from usados)) y
                          group by k) x), '[]'));
$$;
revoke all on function public.vendas_comparativo() from anon, public;
grant execute on function public.vendas_comparativo() to authenticated;
