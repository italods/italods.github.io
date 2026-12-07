// Cópia de segurança: texto da última cópia. Rodar com: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const F = require("../sistema/js/formatos.js");

test("situação da cópia de segurança", () => {
  const agora = new Date("2026-12-07T18:00:00Z");
  assert.deepEqual(F.situacaoCopia("", agora), { texto: "Nenhuma cópia feita ainda.", atrasada: true });
  assert.deepEqual(F.situacaoCopia("{quebrado", agora).atrasada, true);
  const r = F.situacaoCopia(JSON.stringify({ quando: "2026-12-07T12:00:00Z", origem: "drive", kb: 898 }), agora);
  assert.equal(r.texto, "Última cópia: hoje (07/12), guardada no Drive, 898 KB.");
  assert.equal(r.atrasada, false);
  const v = F.situacaoCopia(JSON.stringify({ quando: "2026-11-27T12:00:00Z", origem: "baixada", kb: 2048 }), agora);
  assert.equal(v.texto, "Última cópia: há 10 dias (27/11), baixada neste sistema, 2,0 MB.");
  assert.equal(v.atrasada, true);
});
