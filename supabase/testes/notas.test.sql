-- Testes do notas.sql. Dados INVENTADOS. Rode num banco de teste depois de supabase-simulado.sql, schema.sql
-- e notas.sql. NÃO rode no Supabase de produção.
\set ON_ERROR_STOP 1
create or replace function pg_temp.espera_erro(sql text, trecho text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if position(trecho in sqlerrm) = 0 then raise exception 'erro errado: esperava "%" e veio "%"', trecho, sqlerrm; end if;
    return;
  end;
  raise exception 'esperava erro "%" mas funcionou: %', trecho, sql;
end $$;
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FALHOU: %', msg; end if; raise notice 'ok: %', msg; end $$;
grant execute on all functions in schema pg_temp to anon, authenticated;

insert into usuarios_autorizados(email, nome) values ('dono@x.com', 'Dono') on conflict do nothing;
set role authenticated; set request.jwt.claims = '{"email":"dono@x.com"}';

insert into vendas_notas (data, serie, nota, forma, caixa, valor_centavos, valor_nf_centavos, cliente) values
  ('2026-12-01', '1', 100, 'debito', 'caixa1', 1500, 2500, 'MARIA APARECIDA DE CARVALHO'),
  ('2026-12-01', '1', 100, 'dinheiro', 'caixa1', 1000, 2500, ''),
  ('2026-12-01', '3', 7, 'pix', 'caixa2', 990, 990, null);
select pg_temp.ok((select cliente from vendas_notas where nota = 100 and forma = 'debito') = 'MARIA A.', 'abrevia o cliente');
select pg_temp.ok((select cliente from vendas_notas where nota = 100 and forma = 'dinheiro') is null, 'cliente vazio vira null');
select pg_temp.ok((select importado_por from vendas_notas limit 1) = 'dono@x.com', 'grava quem importou');
select pg_temp.espera_erro($q$insert into vendas_notas (data, serie, nota, forma, valor_centavos) values ('2026-12-01', '1', 101, 'cheque', 1)$q$, 'check');
select pg_temp.espera_erro($q$insert into vendas_notas (data, serie, nota, forma, valor_centavos) values ('2026-12-01', '1', 100, 'debito', 1)$q$, 'duplicate');
insert into vendas_notas (data, serie, nota, forma, valor_centavos) values ('2026-12-01', '1', 100, 'debito', 1600)
  on conflict (data, serie, nota, forma) do update set valor_centavos = excluded.valor_centavos;
select pg_temp.ok((select valor_centavos from vendas_notas where nota = 100 and forma = 'debito') = 1600, 'reenviar atualiza');

set request.jwt.claims = '{"email":"intruso@x.com"}';
select pg_temp.ok((select count(*) from vendas_notas) = 0, 'intruso não lê');
select pg_temp.espera_erro($q$insert into vendas_notas (data, serie, nota, forma, valor_centavos) values ('2026-12-01', '1', 5, 'pix', 1)$q$, 'row-level security');
reset role;
set role anon;
select pg_temp.espera_erro($q$select * from vendas_notas$q$, 'permission denied');
reset role;
\echo TODOS_OS_TESTES_PASSARAM
