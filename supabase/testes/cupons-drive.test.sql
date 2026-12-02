-- Testes do cupons-drive.sql (cupons buscados no Google Drive). Dados INVENTADOS.
-- Rode num banco de teste depois de supabase-simulado.sql, schema.sql e cupons-drive.sql. NÃO rode no Supabase.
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

-- a função grava como service_role (aqui: o dono do banco)
insert into cupons_drive (arquivo_id, arquivo_nome, situacao, caixa, data, cupom) values
  ('arquivoTeste0001', '15 01 2027-Caixa7.pdf', 'sem_fechamento', 'caixa7', '2027-01-15',
   '{"terminal": "7", "data": "2027-01-15", "turno": "12-1", "origem": "pdf",
     "recebimentos": [{"forma": "pix_delivery", "valor": 30000, "codigo": "88", "nome": "ANA DOS TESTES SILVA"}],
     "campo_estranho": "x"}')
on conflict (arquivo_id) do update set situacao = excluded.situacao, cupom = excluded.cupom;
select pg_temp.ok((select cupom #>> '{recebimentos,0,nome}' = 'ANA T.' and not (cupom ? 'campo_estranho')
  from cupons_drive where arquivo_id = 'arquivoTeste0001'), 'cupom do Drive guardado com nome abreviado e só campos conhecidos');
select pg_temp.espera_erro($q$insert into cupons_drive (arquivo_id, situacao) values ('../../etc', 'erro')$q$, 'check');
select pg_temp.espera_erro($q$insert into cupons_drive (arquivo_id, situacao) values ('arquivoTeste0002', 'qualquer')$q$, 'check');
select pg_temp.ok((select length(valor) = 64 from segredos_internos where nome = 'cupons_drive_cron'), 'senha do agendamento gerada no banco');

-- autorizado só lê
set role authenticated; set request.jwt.claims = '{"email":"dono@x.com"}';
select pg_temp.ok((select count(*) from cupons_drive) = 1, 'autorizado vê os cupons do Drive');
select pg_temp.espera_erro($q$insert into cupons_drive (arquivo_id, situacao) values ('arquivoTeste0003', 'erro')$q$, 'permission denied');
select pg_temp.espera_erro($q$update cupons_drive set situacao = 'ignorado'$q$, 'permission denied');
select pg_temp.espera_erro($q$select * from segredos_internos$q$, 'permission denied');
reset role;

-- outro usuário logado e visitante sem login
set role authenticated; set request.jwt.claims = '{"email":"intruso@x.com"}';
select pg_temp.ok((select count(*) from cupons_drive) = 0, 'não autorizado não vê os cupons do Drive');
select pg_temp.espera_erro($q$select * from segredos_internos$q$, 'permission denied');
reset role;
set role anon; set request.jwt.claims = '{}';
select pg_temp.espera_erro($q$select * from cupons_drive$q$, 'permission denied');
select pg_temp.espera_erro($q$select * from segredos_internos$q$, 'permission denied');
reset role;
\echo TODOS_OS_TESTES_PASSARAM
