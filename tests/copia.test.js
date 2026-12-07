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

test("períodos rápidos (semana começa na segunda)", () => {
  // 07/12/2026 é segunda-feira
  assert.deepEqual(F.periodo("semana", "2026-12-09"), { de: "2026-12-07", ate: "2026-12-09" });
  assert.deepEqual(F.periodo("semana_passada", "2026-12-07"), { de: "2026-11-30", ate: "2026-12-06" });
  assert.deepEqual(F.periodo("mes", "2026-12-07"), { de: "2026-12-01", ate: "2026-12-07" });
  assert.deepEqual(F.periodo("mes_passado", "2026-03-15"), { de: "2026-02-01", ate: "2026-02-28" });
  assert.deepEqual(F.periodo("mes_passado", "2026-01-10"), { de: "2025-12-01", ate: "2025-12-31" });
  assert.deepEqual(F.periodo("30dias", "2026-12-07"), { de: "2026-11-08", ate: "2026-12-07" });
});
