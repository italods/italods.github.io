/*
 * Configuração do Sistema Veneza.
 * O repositório é PÚBLICO: aqui só podem ficar a URL do projeto e a chave "anon" (pública).
 * Nunca coloque aqui a chave "service_role" nem senhas.
 */
window.VENEZA_CONFIG = {
  // Supabase > Project Settings > API (ou "Connect")
  SUPABASE_URL: "https://ywpdngjtqostisqoehzi.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inl3cGRuZ2p0cW9zdGlzcW9laHppIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMyMzA4OTksImV4cCI6MjEwODgwNjg5OX0.e3eqA44Ze_Nj1wkxhqC7RGbGbk9-GmpJsCZLZuKU9qI",

  // Caixas da loja. Para incluir um novo, copie uma linha e troque o id e os nomes.
  // O "id" fica gravado no banco: depois de usar, não mude o id de um caixa.
  // "terminal" = número do terminal no cupom do Diamante (escolhe o caixa ao importar o PDF).
  // "serie" = série das notas desse caixa no "Relatório de Vendas - Notas Fiscais" do Diamante.
  CAIXAS: [
    { id: "caixa1", nome: "Caixa 1 (Terminal 1)", curto: "Caixa 1", terminal: "1", serie: "1" },
    { id: "caixa2", nome: "Caixa 2 (Terminal 3)", curto: "Caixa 2", terminal: "3", serie: "3" }
  ],

  // Nome e cidade da loja (aparecem na advertência, suspensão e aviso de férias). O CNPJ fica só no banco.
  EMPRESA: { nome: "Supermercado Veneza", cidade: "Paes Landim - PI" },

  // Sugestões no campo Operador / Responsável (pode digitar outro nome)
  OPERADORES: ["Italo", "Irmã", "Cida"],

  // Veneza Escuta (sugestões e reclamações dos clientes)
  ESCUTA: {
    // Endereço que vai dentro dos QR codes: URL_PUBLICA + "/q/" + token da plaquinha.
    // italods.com.br é o domínio definitivo (decisão do Italo, 03/11/2026). Os QR impressos dependem dele.
    // Com DOMINIO_DEFINITIVO: false as plaquinhas saem marcadas "TESTE" (para não pendurar na loja).
    URL_PUBLICA: "https://italods.com.br",
    DOMINIO_DEFINITIVO: true,
    // Logo oficial (PNG com fundo transparente). Enquanto o arquivo não existir, aparece o nome em texto.
    LOGO: "/assets/logo-veneza.png",
    // Sugestões no cadastro de plaquinhas (pode digitar outro setor)
    SETORES: ["Açougue", "Bebidas", "Caixas", "Frios e laticínios", "Higiene e perfumaria", "Hortifruti",
      "Limpeza", "Mercearia", "Padaria", "Perfumaria"]
  },

  // Sugestões de motivo para sangria e suprimento
  MOTIVOS: ["Levado ao cofre", "Pagamento fornecedor", "Reforço de moedas", "Reforço de troco", "Despesa da loja"]
};
