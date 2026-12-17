-- Testes do coletor.sql. Dados INVENTADOS. Rode num banco de teste depois de supabase-simulado.sql, schema.sql,
-- produtos.sql, cupons-drive.sql e coletor.sql. NÃO rode no Supabase de produção.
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

insert into coletas (id, nome, tipo, itens, produtos, unidades, criada_em)
values ('11111111-1111-1111-1111-111111111111', 'Balanço teste', 'balanco', '[{"ean":"789","qtd":2}]', 1, 2, now());
select pg_temp.ok((select enviada_por from coletas) = 'dono@x.com', 'grava quem enviou');
select pg_temp.espera_erro($q$insert into coletas (id, nome, tipo, criada_em) values (gen_random_uuid(), 'x', 'outro', now())$q$, 'check');
insert into coletor_pendentes (id, coleta_id, coleta_nome, ean, quantidade, foto)
values ('22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111', 'Balanço teste', '7899999000017', 3,
        'pendentes/22222222-2222-2222-2222-222222222222.jpg');
select pg_temp.espera_erro($q$insert into coletor_pendentes (id, ean, quantidade) values (gen_random_uuid(), '78A', 1)$q$, 'check');
select pg_temp.espera_erro($q$insert into coletor_pendentes (id, ean, quantidade) values (gen_random_uuid(), '789', 0)$q$, 'check');
select pg_temp.espera_erro($q$insert into coletor_pendentes (id, ean, quantidade, foto) values (gen_random_uuid(), '789', 1, '../x.jpg')$q$, 'check');
update coletor_pendentes set resolvido_em = now(), resolvido_por = 'dono@x.com', foto = null;
select pg_temp.ok((select count(*) from coletor_pendentes where resolvido_em is null) = 0, 'resolvido');

set request.jwt.claims = '{"email":"intruso@x.com"}';
select pg_temp.ok((select count(*) from coletas) = 0, 'intruso não lê');
select pg_temp.espera_erro($q$insert into coletas (id, nome, criada_em) values (gen_random_uuid(), 'x', now())$q$, 'row-level security');
reset role;

-- ---------- arquivo para o Drive ----------
insert into segredos_internos (nome, valor) values ('cupons_drive_cron', repeat('a', 64))
  on conflict (nome) do update set valor = excluded.valor;
set role authenticated; set request.jwt.claims = '{"email":"dono@x.com"}';
insert into coletas (id, nome, tipo, itens, produtos, unidades, criada_em, drive_pedido, arquivo_nome, arquivo_texto)
values ('33333333-3333-3333-3333-333333333333', 'Bala', 'balanco', '[]', 2, 77, now(), true, 'bala-15112026_150319.txt',
        E'00000078921481;70,0000\r\n07899320355258;7,0000\r\n');
select pg_temp.espera_erro($q$update coletas set arquivo_nome = '../x.txt' where id = '33333333-3333-3333-3333-333333333333'$q$, 'check');
select pg_temp.espera_erro($q$update coletas set arquivo_texto = 'oi' where id = '33333333-3333-3333-3333-333333333333'$q$, 'check');
reset role;

set role anon; reset request.jwt.claims;
select pg_temp.espera_erro($q$select coletor_drive_pendentes('errada-errada-errada-errada-errada-x')$q$, 'Sem permissão');
select pg_temp.espera_erro($q$select coletor_drive_pendentes(null)$q$, 'Sem permissão');
select pg_temp.espera_erro($q$select coletor_drive_senha_ok(repeat('a', 64))$q$, 'permission denied');
select pg_temp.espera_erro($q$select * from coletas$q$, 'permission denied');
select pg_temp.ok(jsonb_array_length(coletor_drive_pendentes(repeat('a', 64))) = 1, 'script vê só a coleta pedida para o Drive');
select pg_temp.ok(coletor_drive_pendentes(repeat('a', 64)) -> 0 ->> 'arquivo' = 'bala-15112026_150319.txt', 'nome do arquivo');
select pg_temp.ok(coletor_drive_pendentes(repeat('a', 64)) -> 0 ->> 'texto' like E'00000078921481;70,0000\r\n%', 'texto do arquivo');
select pg_temp.espera_erro($q$select coletor_drive_feito('errada-errada-errada-errada-errada-x', '33333333-3333-3333-3333-333333333333', '1AbCdEfGhIjKlMn')$q$, 'Sem permissão');
select pg_temp.ok(coletor_drive_feito(repeat('a', 64), '33333333-3333-3333-3333-333333333333', '1AbCdEfGhIjKlMn'), 'confirma a ida');
select pg_temp.ok(not coletor_drive_feito(repeat('a', 64), '33333333-3333-3333-3333-333333333333', '1AbCdEfGhIjKlMn'), 'não confirma duas vezes');
select pg_temp.ok(jsonb_array_length(coletor_drive_pendentes(repeat('a', 64))) = 0, 'já foi: sai da fila');
reset role;
select pg_temp.ok((select drive_em is not null and drive_arquivo = '1AbCdEfGhIjKlMn' from coletas where id = '33333333-3333-3333-3333-333333333333'), 'gravou quando e o arquivo');
\echo TODOS_OS_TESTES_PASSARAM
