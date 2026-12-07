-- Testes do inventario.sql. Dados INVENTADOS. Rode num banco de teste depois de supabase-simulado.sql, schema.sql,
-- produtos.sql, vendas.sql, mapa.sql e inventario.sql. NÃO rode no Supabase de produção.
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

insert into produtos (codigo, descricao, unidade, preco_centavos, estoque, ean) values
  (201, 'SHAMPOO TESTE', 'UN', 1490, 6, '7890000000201'), (202, 'CONDICIONADOR TESTE', 'UN', 1290, -2, '7890000000202'),
  (203, 'TINTURA TESTE', 'UN', 2190, 10, '7890000000203'), (204, 'PARADO TESTE', 'UN', 500, 0, null)
on conflict (codigo) do update set estoque = excluded.estoque;
insert into vendas_mensais (mes, codigo, descricao, quantidade, total_centavos, lucro_centavos, classe)
values ('2026-11-01', 201, 'SHAMPOO TESTE', 10, 14900, 4900, 'A'), ('2026-11-01', 203, 'TINTURA TESTE', 2, 4380, null, 'C')
on conflict do nothing;
insert into mapa_produtos (codigo, local, modulo, prateleira) values (201, 'G1-a', 3, 2), (203, 'G1-a', 1, 0), (202, 'G1-a', 3, 1)
on conflict (codigo, local) do update set modulo = excluded.modulo, prateleira = excluded.prateleira;
insert into acesso_funcionarios (email, nome) values ('func@x.com', 'Func'), ('outro@x.com', 'Outro') on conflict do nothing;

select pg_temp.ok((select array_agg(codigo) from inventario_sugerir('lugar', 'G1-a')) = array[203, 202, 201], 'lugar na ordem módulo/prateleira (base por último)');
select pg_temp.ok((select array_agg(codigo) from inventario_sugerir('lugar', 'G1-a', 3, 3)) = array[202, 201], 'só os módulos escolhidos');
select pg_temp.ok((select array_agg(codigo) from inventario_sugerir('curva_a')) = array[201], 'curva A');
select pg_temp.ok((select array_agg(codigo) from inventario_sugerir('negativo')) = array[202], 'estoque negativo');
select pg_temp.ok((select count(*) from inventario_sugerir('sem_contar') where codigo = 204) = 0, 'parado sem estoque não entra');

select pg_temp.espera_erro($q$select inventario_criar('x', '', 'func@x.com', null, array[]::int[])$q$, 'Escolha');
select inventario_criar('Perfumaria teste', 'G1', 'func@x.com', now() + interval '1 day', array[201, 202, 203]) is not null;
select pg_temp.ok((select custo_centavos from inventario_itens where codigo = 201) = 1000, 'custo estimado = (venda − lucro)/qtd');
select pg_temp.ok((select custo_centavos from inventario_itens where codigo = 203) is null, 'sem custo fica null');
select pg_temp.ok((select estoque_sistema from inventario_itens where codigo = 202) = -2, 'guarda o estoque de agora');
select pg_temp.ok((select array_agg(codigo order by ordem) from inventario_itens) = array[203, 202, 201], 'ordem do corredor');

-- funcionário
set request.jwt.claims = '{"email":"func@x.com"}';
select pg_temp.ok((select nome from inventario_quem_sou()) = 'Func', 'quem sou');
select pg_temp.ok((select count(*) from inventarios) = 0, 'funcionário não lê a tabela');
select pg_temp.ok((select count(*) from produtos) = 0, 'funcionário não lê produtos');
select pg_temp.ok((select contados from inventario_minhas()) = 0 and (select total from inventario_minhas()) = 3, 'minhas contagens');
select inventario_contar((select id from inventario_minhas()), 201, 4, false);
select inventario_contar((select id from inventario_minhas()), 203, null, true);
select pg_temp.ok((select contados from inventario_minhas()) = 2, 'contou 2');
select pg_temp.ok((select contado from inventario_itens_meus((select id from inventario_minhas())) where codigo = 201) = 4, 'vê o que contou');
select pg_temp.espera_erro($q$select inventario_contar((select id from inventario_minhas()), 202, -1, false)$q$, 'inválida');
create temp table t_inv as select id from inventario_minhas();
grant select on t_inv to authenticated;

set request.jwt.claims = '{"email":"outro@x.com"}';
select pg_temp.ok((select count(*) from inventario_minhas()) = 0, 'outro não vê');
select pg_temp.ok((select count(*) from inventario_itens_meus((select id from t_inv))) = 0, 'outro não vê os itens');
select pg_temp.espera_erro($q$select inventario_contar((select id from t_inv), 202, 1, false)$q$, 'não está aberta');

set request.jwt.claims = '{"email":"func@x.com"}';
select inventario_terminar((select id from t_inv));
select pg_temp.ok((select count(*) from inventario_minhas()) = 0, 'terminada some da lista');
select pg_temp.espera_erro($q$select inventario_contar((select id from t_inv), 202, 1, false)$q$, 'não está aberta');

-- funcionário desativado perde o acesso
set request.jwt.claims = '{"email":"dono@x.com"}';
select pg_temp.ok((select situacao from inventarios) = 'terminada', 'dono vê terminada');
select pg_temp.ok((select contado from inventario_itens where codigo = 201) = 4 and (select nao_achou from inventario_itens where codigo = 203), 'dono vê o resultado');
update acesso_funcionarios set ativo = false where email = 'func@x.com';
set request.jwt.claims = '{"email":"func@x.com"}';
select pg_temp.ok((select count(*) from inventario_quem_sou()) = 0, 'desativado');

-- usuário (criado em Funcionários): formato e um por pessoa
set request.jwt.claims = '{"email":"dono@x.com"}';
select pg_temp.espera_erro($q$insert into acesso_funcionarios (email, nome, usuario) values ('a@func.italods.com.br', 'A', 'Com Espaço')$q$, 'check');
insert into acesso_funcionarios (email, nome, usuario) values ('joao.s@func.italods.com.br', 'João', 'joao.s');
select pg_temp.espera_erro($q$insert into acesso_funcionarios (email, nome, usuario) values ('b@func.italods.com.br', 'B', 'joao.s')$q$, 'duplicate');
update acesso_funcionarios set email = 'joao.silva@func.italods.com.br', usuario = 'joao.silva' where usuario = 'joao.s';
select pg_temp.ok((select count(*) from acesso_funcionarios where usuario = 'joao.silva') = 1, 'trocar o usuário');

set request.jwt.claims = '{"email":"intruso@x.com"}';
select pg_temp.espera_erro($q$select inventario_criar('x', '', 'func@x.com', null, array[201])$q$, 'row-level security');
reset role;
\echo TODOS_OS_TESTES_PASSARAM
