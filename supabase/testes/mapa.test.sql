-- Testes do mapa.sql. Dados INVENTADOS. Rode num banco de teste depois de supabase-simulado.sql, schema.sql,
-- produtos.sql, vendas.sql e mapa.sql. NÃO rode no Supabase de produção.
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
  (101, 'BISCOITO TESTE', 'UN', 300, 10), (102, 'BOLACHA TESTE', 'UN', 250, 5), (103, 'MACARRAO TESTE', 'UN', 400, 0)
on conflict (codigo) do nothing;
insert into vendas_mensais (mes, codigo, descricao, quantidade, total_centavos, lucro_centavos)
values ('2026-11-01', 101, 'BISCOITO TESTE', 10, 3000, 900), ('2026-11-01', 103, 'MACARRAO TESTE', 5, 2000, null)
on conflict do nothing;

insert into mapa_locais (id, setor, prateleiras) values ('G1-a', 'Biscoitos', 5);
select pg_temp.ok((select editado_por from mapa_locais where id = 'G1-a') = 'dono@x.com', 'grava quem editou');
select pg_temp.espera_erro($q$insert into mapa_locais (id) values ('g1 a')$q$, 'check');
insert into mapa_produtos (codigo, local) values (101, 'G1-a'), (102, 'G1-a'), (103, 'G2-b'), (101, 'G1-p');
select pg_temp.espera_erro($q$insert into mapa_produtos (codigo, local) values (999, 'G1-a')$q$, 'foreign key');

select pg_temp.ok((select total_centavos from mapa_vendas('2026-11-01') where local = 'G1-a') = 3000, 'vendas da face');
select pg_temp.ok((select produtos from mapa_vendas('2026-11-01') where local = 'G1-a') = 2, 'produtos da face');
select pg_temp.ok((select vendidos from mapa_vendas('2026-11-01') where local = 'G1-a') = 1, 'vendidos da face');
select pg_temp.ok((select lucro_centavos from mapa_vendas('2026-11-01') where local = 'G2-b') = 0, 'sem custo não soma lucro');
select pg_temp.ok((select array_agg(codigo) from mapa_produtos_do_local('G1-a', '2026-11-01')) = array[101, 102], 'produtos do lugar, mais vendido primeiro');

-- módulos e prateleiras
update mapa_locais set modulos = 12, prateleiras = 7, excecoes = '{"12": 5}' where id = 'G1-a';
select pg_temp.ok((select base from mapa_locais where id = 'G1-a'), 'base ligada por padrão');
select pg_temp.espera_erro($q$update mapa_locais set excecoes = '[1]' where id = 'G1-a'$q$, 'check');
update mapa_produtos set modulo = 3, prateleira = 2 where codigo = 101 and local = 'G1-a';
update mapa_produtos set modulo = 3, prateleira = 0 where codigo = 102 and local = 'G1-a';
select pg_temp.espera_erro($q$update mapa_produtos set modulo = 3, prateleira = null where codigo = 102 and local = 'G1-a'$q$, 'mapa_produtos_posicao_inteira');
select pg_temp.espera_erro($q$update mapa_produtos set modulo = 0, prateleira = 1 where codigo = 102 and local = 'G1-a'$q$, 'check');
select pg_temp.ok((select prateleira from mapa_produtos_do_local('G1-a', '2026-11-01') where codigo = 102) = 0, 'base = prateleira 0');
select pg_temp.ok((select modulo from mapa_produtos_do_local('G1-a', '2026-11-01') where codigo = 101) = 3, 'devolve o módulo');

set request.jwt.claims = '{"email":"intruso@x.com"}';
select pg_temp.ok((select count(*) from mapa_produtos) = 0, 'intruso não lê');
select pg_temp.espera_erro($q$insert into mapa_locais (id) values ('G3-a')$q$, 'row-level security');
reset role;
set role anon;
select pg_temp.espera_erro($q$select * from mapa_locais$q$, 'permission denied');
reset role;
\echo TODOS_OS_TESTES_PASSARAM
