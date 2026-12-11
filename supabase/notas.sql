-- =====================================================================
-- Sistema Veneza — Notas do dia por forma de pagamento
-- (do "Relatório de Vendas - Notas Fiscais" do Diamante, agrupado por forma de pagamento)
-- Rode DEPOIS do schema.sql. Cole no SQL Editor e clique em "Run". Pode rodar de novo: não apaga dados.
-- Uma linha por nota e forma (nota paga com duas formas tem duas linhas). Valores em CENTAVOS.
-- valor_centavos = "Vl.Pgto" (o que foi pago naquela forma); valor_nf_centavos = valor da nota inteira.
-- Série da nota = caixa (série 1 = Caixa 1, série 3 = Caixa 2; config.js CAIXAS[].serie).
-- Cliente: só o nome abreviado ("MARIA A."), vazio para consumidor (DIVERSOS1). Enviar o dia de novo substitui.
-- =====================================================================

create table if not exists public.vendas_notas (
  data               date not null,
  serie              text not null check (length(serie) between 1 and 5),
  nota               integer not null check (nota > 0),
  forma              text not null check (forma in ('dinheiro', 'debito', 'credito', 'pix', 'pix_delivery', 'carteira')),
  caixa              text check (caixa is null or length(caixa) <= 30),
  valor_centavos     bigint not null check (valor_centavos >= 0),
  valor_nf_centavos  bigint check (valor_nf_centavos is null or valor_nf_centavos >= 0),
  cliente            text,
  importado_em       timestamptz not null default now(),
  importado_por      text not null default public.email_atual(),
  primary key (data, serie, nota, forma)
);

-- o banco abrevia o nome do cliente de novo (nunca guarda o nome inteiro)
create or replace function public.vendas_notas_limpar()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.cliente := nullif(left(public.abreviar_nome(new.cliente), 30), '');
  return new;
end;
$$;
drop trigger if exists vendas_notas_limpar on public.vendas_notas;
create trigger vendas_notas_limpar before insert or update on public.vendas_notas
  for each row execute function public.vendas_notas_limpar();

alter table public.vendas_notas enable row level security;
revoke all on public.vendas_notas from anon;
grant select, insert, update, delete on public.vendas_notas to authenticated;
drop policy if exists "autorizados podem tudo" on public.vendas_notas;
create policy "autorizados podem tudo" on public.vendas_notas
  for all to authenticated
  using (public.autorizado())
  with check (public.autorizado());
