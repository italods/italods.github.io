// Ordem do menu lateral (Configurações > Ordem do menu)
const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("../sistema/js/menu-ordem.js");

const PADRAO = ["g:Dia a dia", "#visao", "#caixa", "g:Gestão", "#cartoes", "#rh", "g:Outros", "#config"];

test("ordenar junta a ordem salva com a padrão", () => {
  assert.deepEqual(M.ordenar(PADRAO, null), PADRAO);
  assert.deepEqual(M.ordenar(PADRAO, []), PADRAO);
  // item que não existe sai; item novo (#rh) entra depois do vizinho de cima da ordem padrão
  assert.deepEqual(M.ordenar(PADRAO, ["g:Dia a dia", "#caixa", "#visao", "#sumiu", "g:Gestão", "#cartoes", "g:Outros", "#config"]),
    ["g:Dia a dia", "#caixa", "#visao", "g:Gestão", "#cartoes", "#rh", "g:Outros", "#config"]);
  // o primeiro sempre é um título
  assert.equal(M.ordenar(PADRAO, ["#visao", "g:Dia a dia"])[0], "g:Dia a dia");
});

test("mover sobe, desce e troca de grupo", () => {
  assert.deepEqual(M.mover(PADRAO, "#caixa", -1).slice(0, 3), ["g:Dia a dia", "#caixa", "#visao"]);
  // passa pelo título: vai para o fim do grupo de cima
  assert.deepEqual(M.mover(PADRAO, "#cartoes", -1).slice(2, 5), ["#caixa", "#cartoes", "g:Gestão"]);
  // não passa do primeiro título nem do fim; títulos não se mexem
  assert.deepEqual(M.mover(PADRAO, "#visao", -1), PADRAO);
  assert.deepEqual(M.mover(PADRAO, "#config", 1), PADRAO);
  assert.deepEqual(M.mover(PADRAO, "g:Gestão", 1), PADRAO);
  assert.equal(M.ehPadrao(PADRAO.slice(), PADRAO), true);
});
