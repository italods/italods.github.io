-- Testes do vendas.sql. Dados INVENTADOS. Rode num banco de teste depois de supabase-simulado.sql, schema.sql,
-- produtos.sql e vendas.sql. NÃO rode no Supabase de produção.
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

insert into produtos (codigo, descricao, unidade, preco_centavos, estoque) values
  (1, 'ARROZ TESTE 5KG', 'UN', 2500, 10), (2, 'FEIJAO TESTE 1KG', 'UN', 800, 50),
  (3, 'SABAO TESTE', 'UN', 300, 0), (4, 'OLEO TESTE', 'UN', 900, -2), (5, 'CAFE TESTE', 'UN', 1500, 4)
on conflict (codigo) do update set estoque = excluded.estoque;

insert into vendas_mensais (mes, codigo, descricao, unidade, quantidade, total_centavos, lucro_centavos, classe, estoque)
values ('2026-11-01', 1, 'ARROZ TESTE 5KG', 'UN', 3, 7500, 1500, 'A', 10),
       ('2026-11-01', 3, 'SABAO TESTE', 'UN', 1, 300, null, 'C', 0);
select pg_temp.espera_erro($q$insert into vendas_mensais (mes, codigo, descricao, total_centavos) values ('2026-11-02', 9, 'X', 1)$q$, 'check');
select pg_temp.ok((select importado_por from vendas_mensais where codigo = 1) = 'dono@x.com', 'grava quem importou');

-- parados: com estoque e sem venda no mês (2 e 5), maior valor primeiro
select pg_temp.ok((select array_agg(codigo order by valor_centavos desc) from vendas_parados('2026-11-01')) = array[2, 5], 'parados do mês');
select pg_temp.ok((select max(total) from vendas_parados('2026-11-01', 1)) = 2, 'total de parados mesmo com limite');
select pg_temp.ok((select max(valor_total) from vendas_parados('2026-11-01')) = 50 * 800 + 4 * 1500, 'valor total parado');
select pg_temp.ok((select count(*) from vendas_parados('2026-10-01')) = 3, 'mês sem vendas: todos com estoque');

-- sem autorização não lê nem grava
set request.jwt.claims = '{"email":"intruso@x.com"}';
select pg_temp.ok((select count(*) from vendas_mensais) = 0, 'intruso não lê');
select pg_temp.ok((select count(*) from vendas_parados('2026-11-01')) = 0, 'intruso não vê parados');
select pg_temp.espera_erro($q$insert into vendas_mensais (mes, codigo, descricao, total_centavos) values ('2026-11-01', 9, 'X', 1)$q$, 'row-level security');
reset role;
set role anon;
select pg_temp.espera_erro($q$select * from vendas_mensais$q$, 'permission denied');
reset role;
\echo TODOS_OS_TESTES_PASSARAM
