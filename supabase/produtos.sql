-- =====================================================================
-- Sistema Veneza — Cadastro de produtos (vindo do "Relatório de Produtos" do Diamante)
-- Rode DEPOIS do schema.sql (usa email_atual e autorizado).
-- Cole no SQL Editor do Supabase e clique em "Run". Pode rodar de novo: não apaga dados.
-- Só quem está em usuarios_autorizados lê ou grava. Preço em CENTAVOS.
-- Importar de novo o relatório atualiza descrição, preço, unidade e estoque (chave = código do Diamante).
-- =====================================================================

create table if not exists public.produtos (
  codigo         integer primary key check (codigo > 0),            -- código interno do Diamante
  ean            text check (ean is null or length(ean) between 1 and 20),
  referencia     text check (referencia is null or length(referencia) <= 40),
  descricao      text not null check (length(btrim(descricao)) between 1 and 120),
  unidade        text check (unidade is null or length(unidade) <= 6),
  preco_centavos bigint check (preco_centavos is null or preco_centavos >= 0),
  estoque        numeric(14,4),                                      -- pode ser negativo (como no Diamante)
  estoque_em     timestamptz,                                        -- data e hora do relatório
  importado_em   timestamptz not null default now(),
  importado_por  text not null default public.email_atual()
);

create index if not exists produtos_ean on public.produtos (ean);
create index if not exists produtos_descricao on public.produtos (lower(descricao));

-- Quem importou e quando (também nas atualizações)
create or replace function public.produtos_marcar_importacao()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.importado_em  := now();
  new.importado_por := coalesce(public.email_atual(), 'sistema');
  return new;
end;
$$;

drop trigger if exists produtos_importacao on public.produtos;
create trigger produtos_importacao
  before insert or update on public.produtos
  for each row execute function public.produtos_marcar_importacao();

-- Segurança (RLS): sem login e sem estar autorizado, nada é lido nem gravado
alter table public.produtos enable row level security;
revoke all on public.produtos from anon;
grant select, insert, update, delete on public.produtos to authenticated;

drop policy if exists "autorizados podem tudo" on public.produtos;
create policy "autorizados podem tudo" on public.produtos
  for all to authenticated
  using (public.autorizado())
  with check (public.autorizado());

-- Veneza Escuta: o cliente acha os produtos do cadastro pelo nome (escuta_buscar_produtos, no escuta.sql). Índice da busca:
do $$
begin
  if to_regprocedure('public.escuta_normalizar(text)') is not null then
    execute 'create index if not exists produtos_escuta_busca_idx on public.produtos using gin '
         || '((public.escuta_normalizar(descricao || '' '' || coalesce(ean, ''''))) extensions.gin_trgm_ops)';
  end if;
end $$;
