# Site do Italo / Sistema Veneza

Site pessoal do Italo Pereira, hospedado na **Vercel** (projeto ligado a este repositório; a
branch `main` vai para produção e as outras branches geram uma prévia). A Vercel serve os arquivos
estáticos da raiz como estão; o `vercel.json` só tem a regra `/q/:token` → `/escuta/index.html`
(QR codes) e cabeçalhos noindex. Domínio: https://italods.com.br/ (sistema em https://italods.com.br/sistema/). Dentro dele fica o **Sistema Veneza**, o sistema gerencial do
Supermercado Veneza (Paes Landim - PI), usado só pelo Italo e pela irmã (sócia). O sistema tem duas
áreas: **Conferência de caixa**, **Veneza Escuta** (sugestões, reclamações, elogios e produtos em
falta enviados pelos clientes por QR codes nas plaquinhas da loja), **Cartões** (conciliação dos
pagamentos da Cielo e taxas do contrato) e **RH** (funcionários, escala, ocorrências, resumo do mês).

Tudo é HTML/CSS/JS puro, sem framework e sem etapa de build. O que estiver no `main` vai ao ar.

## Estrutura

```
index.html        ← página inicial do Supermercado Veneza: cartões para cada ferramenta,
                    link discreto para o Sistema no rodapé
styles/veneza.css ← visual comum do site (cores, topo "‹ Supermercado Veneza", cartões, campos,
                    botões, rodapé). Mesmas cores do sistema/css/sistema.css: mudou uma, mude a outra
calculadora_precos.html, Cheques.html, conversor-extenso.html
                  ← ferramentas (não quebrar). Usam styles/veneza.css + um <style> próprio; o
                    <script> de cada uma é o original. Ferramenta nova: copiar o topo/rodapé de uma
                    delas e incluir um cartão em index.html
js/extenso.js     ← valor em reais por extenso (centavos), usado por Cheques e Conversor, com testes
styles/style.css, avatar.svg, 2.png, .melhorias.html ← restos do site antigo, não usados
(compras.html e linkwhatsapp.html foram removidas a pedido do Italo)
sistema/
  index.html        ← app de página única: login + área "Conferência de caixa" (Caixa, Histórico,
                      Sangrias, Relatório) + área "Veneza Escuta" (Visão geral, Mensagens,
                      Plaquinhas, Catálogo). Rotas por hash (#caixa, #escuta-mensagens...)
  plaquinhas.html   ← impressão das plaquinhas (A6, 4 por A4), QR em SVG; exige login
  config.js         ← URL do Supabase, chave anon, CAIXAS, OPERADORES, MOTIVOS e ESCUTA
                      (URL_PUBLICA dos QR codes, DOMINIO_DEFINITIVO, LOGO, SETORES)
  css/sistema.css   ← visual (celular primeiro, claro/escuro por prefers-color-scheme)
  js/calculos.js    ← contas puras em centavos (navegador + Node)
  js/formatos.js    ← texto do WhatsApp e CSV (puras, navegador + Node)
  js/diamante.js    ← cupom "Fechamento de turno" do ERP Diamante: lê o texto do PDF (pdf.js) ou
                      colado, confere as somas, esperado por forma, nome abreviado (puras + testes)
  js/cielo.js       ← CSV de vendas detalhado da Cielo: leitura (colunas pelo nome, Windows-1252),
                      totalizador, chave anti-duplicação, caixa da venda (máquina + troca), cupom × Cielo
  js/banco.js       ← extrato CSV do Banco do Brasil: data real da descrição, categorias (repasse
                      Cielo, PIX da maquininha, PIX de cliente, outro), chave, PIX Delivery do dia
  js/investigar.js  ← "Investigar diferença": explica a diferença de uma forma (venda exata, forma
                      trocada, outro caixa, não aprovada, PIX na chave, combinação, repetida), casa
                      PIX da maquininha × BB (taxa/atraso) e recebimentos PIX Delivery × BB
  js/notas.js       ← "Relatório de Vendas - Notas Fiscais" por forma do Diamante (puras + testes): lê o .xlsx de um dia
                      (Produtos.lerXlsx), série → caixa (CAIXAS[].serie), Vl.Pgto por forma, casa nota a nota com a Cielo
                      (casarComCielo) e o PIX Externo com o BB (casarPixExterno)
  js/notas-tela.js  ← Enviar arquivo > "Notas do dia" (prévia forma × caixa e gravar)
  js/feriados.js    ← feriados nacionais (com Carnaval, dia sem banco) e dias úteis (prazo; depois RH)
  js/recebiveis.js  ← conciliação: CSV de Recebíveis da Cielo, taxa do contrato × cobrada (1 centavo
                      de tolerância), prazo em dias úteis, vendas sem pagamento, repasse no BB
  js/produtos.js    ← cadastro de produtos (puras + testes): abre o .xlsx do "Relatório de Produtos" do Diamante
                      no aparelho (zip + XML, sem biblioteca), corrige os acentos (CP850 lido como Windows-1252)
  js/vendas.js      ← vendas do mês (puras + testes): lê a "Curva ABC de Produtos - Vendas" do Diamante (.xlsx, por
                      Produtos.lerXlsx), resumo (vendido, lucro, margem, curva) e listas da tela
  js/vendas-tela.js ← tela "Vendas do mês" (#vendas) e o envio "Vendas do mês" em Enviar arquivo
  js/sgc.js         ← vendas antigas do SGC (puras + testes): lê o PDF "Relatorio de Itens Vendidos" (um mês inteiro por período),
                      liga ao Diamante pelo código de barras, venda mês a mês (Sgc.historico) e a planilha do comparativo (CSV).
                      CÓPIA em supabase/functions/sgc-vendas/ (o teste confere)
  js/historico-tela.js ← tocar num produto (Produtos e Parados) abre a venda mês a mês (barras SGC cinza + Diamante verde)
  js/coletor.js     ← coletor de código de barras (puras + testes): achar pelo código de barras/código, somar bipes, quantidade,
                      resumo, TXT do Diamante (código de barras 14 dígitos;quantidade 4 casas, CRLF), nome <nome>-DDMMAAAA_HHMMSS.txt
  js/coletor-tela.js ← tela "Coletor" (#coletor, Dia a dia): câmera/leitor Bluetooth/digitar, coleta guardada no celular
                      (localStorage "veneza.coletas", cadastro em "veneza.catalogo"), fora do cadastro = foto + quantidade
  js/inventario.js  ← inventário rotativo (puras + testes): resultado (bateu, diferente em unidades e R$ pelo custo estimado ou
                      preço, não achou, falta contar), lugar no mapa em texto, progresso, arquivo de ajuste (provisório)
  js/inventario-tela.js ← tela "Inventário" (#inventario, Gestão): montar a contagem, mandar para alguém, resultado, "Quem pode contar"
  js/acesso-tela.js ← "Acesso ao inventário" no painel da pessoa (Funcionários): usuário + senha + liga/desliga, pela função
                      acesso-funcionario
  js/contagens-tela.js ← tela do FUNCIONÁRIO ("Minhas contagens", #tela-funcionario fora do app): digitar/bipar, não achei,
                      terminar; o que não salvou fica em "veneza.contagens.fila" e é mandado de novo
  js/compras.js     ← lista de compras (puras + testes): venda por dia (Curva ABC do mês), dias que o estoque dura (estoque do
                      cadastro menos a venda desde a data dele), quanto comprar para 7/15/30 dias, custo estimado, estoque negativo
  js/compras-tela.js ← tela "Lista de compras" (#compras): Vai acabar, Acabou, Estoque negativo; filtro de curva; WhatsApp/Copiar
  js/mapa.js        ← mapa da loja (puras + testes): planta em escala (cm, da "Planta-Baixa-Veneza"), lugares (faces a/b e
                      ponta das gôndolas, paredes, horti, freezers, caixas...), SVG em pé (celular) ou deitado (tela larga)
  js/mapa-tela.js   ← tela "Mapa da loja" (#mapa): cores pelas vendas do mês, anotação do lugar e ligar produtos
  js/prateleira.js  ← foto da prateleira → produtos (puras + testes): índice do cadastro, código de barras (sem zeros à
                      esquerda), texto das etiquetas (palavras raras valem mais, 1 letra errada, preço que confere)
  js/prateleira-tela.js ← "Fotografar a prateleira" (Tesseract psm 11 + BarcodeDetector) e "Bipar os produtos" (câmera
                      ao vivo) no lugar do mapa; sugestões marcadas, o Italo confirma em "Ligar"
  js/cartoes.js     ← área "Cartões": abas Conciliação (#cartoes) e Taxas (#cartoes-taxas)
  js/rh.js          ← RH (puras + testes): escala rotativa (com almoço), dia do funcionário (férias, suspensão),
                      resumo do mês, escala da semana para o WhatsApp
  js/rh-folha.js    ← RH (puras + testes): férias (CLT), banco de horas, custo e reserva (13º, férias, FGTS),
                      rescisão estimada, passo a passo do desligamento, advertência/suspensão/aviso de férias, avisos, CSV
  js/rh-admin.js    ← área "RH": Funcionários (#rh, ficha completa, histórico, rescisão), Escala, Ocorrências, Resumo
  js/rh-gestao.js   ← área "RH": Banco de horas (#rh-banco), Férias (#rh-ferias), Custos (#rh-custos), Saúde (#rh-saude)
  js/painel.js      ← Visão geral (puras + testes): indicadores, "O que precisa de atenção", diferença por dia
  js/visao.js       ← tela "Visão geral" (#visao, a primeira depois do login)
  js/pendencias-tela.js ← Caixa > "Pendências do caixa" (uma por ocorrência, Ignorar, busca do Drive) e a faixa
                      "N pendências neste módulo" no alto dos outros módulos (itens do Início que levam para lá)
  js/importar.js    ← "Enviar arquivo" (escolha do tipo, prévias do CSV da Cielo, do extrato do BB e dos produtos),
                      "Configurações" (CNPJ da loja, máquinas, trocas) e a busca de produtos
  js/avisos.js      ← lembrete da noite (puras + testes): caixa sem fechamento, fechamento sem cupom, Cielo/extrato
                      atrasados. CÓPIA em supabase/functions/avisos/ (o teste confere)
  js/avisos-tela.js ← Configurações > "Avisos no celular": liga/desliga (Web Push), prévia e aviso de teste
  sw.js             ← service worker (só recebe as notificações e abre o sistema; sem cache)
  js/conferir.js    ← aba "Conferir": caixas do dia lado a lado (dinheiro, débito, crédito, PIX, coluna
                      Dia) + PIX Delivery do dia × BB + "Investigar" (conta em Investigar.quadroDoDia)
  js/resumo.js      ← resumo do dia para o WhatsApp (puras + testes): vendido por forma (cupons), caixas, dinheiro,
                      Cielo × Diamante, PIX Delivery × BB e o que falta; botão no Conferir e no início do Caixa
  js/troco.js       ← troco de amanhã: pergunta depois do fechamento, separação gaveta × cofre e oferta
                      na abertura seguinte (conta em Calculos.separarTroco)
  js/foto-cupom.js  ← foto do cupom: prepara a imagem (cinza, contraste, limiar adaptativo) e lê o texto no
                      aparelho com Tesseract.js; o texto passa por Diamante.lerCupomFoto (correção de OCR)
  js/cupons.js      ← aba "Importar" > "Cupons do Diamante": vários PDFs de uma vez, cada um no seu
                      fechamento (terminal + dia, de preferência o "falta o cupom")
  js/db.js          ← acesso ao Supabase + modo demonstração (?demo=1, guarda no localStorage)
  js/app.js         ← telas e eventos do caixa, login e troca de áreas
  js/escuta-db.js   ← Veneza Escuta: chamadas às funções do banco + demonstração (?demo=1)
  js/escuta-admin.js← Veneza Escuta: telas do painel
escuta/             ← formulário PÚBLICO dos clientes (sem login): index.html, escuta.css,
                      escuta.js, privacidade.html. Fundo branco, verde #123E30/#267357, dourado
                      da logo. Endereço: /q/<token> (QR) ou /escuta/ (sem plaquinha)
assets/logo-veneza.png ← logo oficial (preta, fundo transparente, versão sem a onda). No topo verde do
                    formulário ela aparece branca (filtro no escuta.css); nas plaquinhas, preta
icones/, favicon.ico ← ícone do site (versão verde-escuro #0D5530, letra branca): favicon, apple-touch-icon,
                    icon-192/512 (+ maskable). Todas as páginas têm os <link rel="icon">; o sistema tem
                    sistema/manifest.webmanifest ("Adicionar à tela inicial" abre o Sistema Veneza)
supabase/schema.sql ← caixa: tabelas, gatilhos e RLS (colar no SQL Editor; pode rodar de novo)
supabase/rh.sql   ← RH: rh_funcionarios, rh_turmas, rh_horarios, rh_ocorrencias, rh_feriados, rh_holerites,
                      rh_banco_horas, rh_ferias, rh_historico, rh_exames, rh_treinamentos, rh_entregas
                      (rodar depois do schema.sql; pode rodar de novo)
supabase/cupons-drive.sql ← cupons vindos do Google Drive: tabela cupons_drive e a senha do script
                      (segredos_internos). Rodar depois do schema.sql
supabase/functions/cupons-drive/ ← função do Supabase (Deno): recebe os PDFs do script, lê (unpdf + diamante.js)
                      e grava no fechamento. diamante.js aqui é CÓPIA de sistema/js/diamante.js (o teste
                      confere): mudou um, copie e publique a função de novo (verify_jwt = false)
supabase/apps-script/cupons-drive.gs ← Google Apps Script que roda na conta da loja (script.google.com) e manda
                      os PDFs da pasta. No repositório a SENHA fica "COLE_AQUI_A_SENHA" (a verdadeira só no Google)
supabase/apps-script/coletor.gs ← no MESMO projeto dos cupons (usa a SENHA de lá): a cada minuto chama
                      coletor_drive_pendentes/coletor_drive_feito (RPC com a chave anon) e grava os .txt do coletor na
                      pasta "Coletor Veneza" do Drive (instalarColetor uma vez; o instalar() dos cupons recria o gatilho)
supabase/avisos.sql ← avisos no celular: push_inscricoes (aparelhos de cada usuário) e o pg_cron "avisos-noite"
                      (00:00 UTC = 21h do Piauí) que chama a função supabase/functions/avisos (verify_jwt = false;
                      chaves VAPID criadas pela função em segredos_internos; mesma senha x-cron do cupons-drive)
supabase/notas.sql ← vendas_notas (data + série + nota + forma; cliente abreviado pelo banco; rodar depois do schema.sql)
supabase/produtos.sql ← cadastro de produtos (tabela produtos, chave = código do Diamante; rodar depois do schema.sql)
supabase/vendas.sql ← vendas_mensais (mês + código do produto) e a função vendas_parados (com estoque e sem venda no mês)
supabase/sgc.sql  ← vendas_sgc (mês + código do SGC, chave = código de barras sem zeros), sgc_arquivos (PDFs já lidos) e as funções
                      produto_historico, sgc_resumo e vendas_comparativo (rodar depois do vendas.sql). Só a função sgc-vendas grava
supabase/functions/sgc-vendas/ ← função (Deno, verify_jwt = false, senha x-cron dos cupons): recebe os PDFs do SGC do script e grava
supabase/apps-script/sgc.gs ← no MESMO projeto dos cupons: enviarVendasSGC() (à mão) manda os PDFs da pasta "Vendas-Mes-a-Mes"
supabase/mapa.sql ← mapa_locais (setor, módulos, prateleiras, observação de cada lugar), mapa_produtos (produto × lugar, com
                      módulo e prateleira) e as funções
                      mapa_vendas e mapa_produtos_do_local (rodar depois do vendas.sql)
supabase/coletor.sql ← coletas (enviadas pelo celular) e coletor_pendentes (código fora do cadastro + foto na pasta privada
                      coletor-fotos, ~60 KB, apagada quando o Italo marca "Já lancei")
supabase/inventario.sql ← acesso_funcionarios, inventarios, inventario_itens; inventario_sugerir/criar (Italo, RLS) e as funções
                      do funcionário (inventario_quem_sou/minhas/itens_meus/contar/terminar, security definer, só as dele)
supabase/functions/acesso-funcionario/ ← função (Deno, verify_jwt = false; confere autorizado()): cria/atualiza o login do
                      funcionário no Supabase Auth com o e-mail interno <usuario>@func.italods.com.br (já confirmado), troca senha,
                      bloqueia (ban) quando o acesso é desligado e grava acesso_funcionarios
supabase/functions/copia/ ← cópia de segurança (Deno, verify_jwt = false): todas as tabelas do public (menos segredos_internos,
                      push_inscricoes, escuta_limites) em .json.gz, pela conexão direta (SUPABASE_DB_URL). Chamada pelo Apps Script
                      (x-cron, domingo 23h, guarda as 12 últimas em "Cópias do Sistema Veneza" no Drive) ou pelo Italo em
                      Configurações > "Baixar uma cópia agora" (js/copia-tela.js). Script: supabase/apps-script/copia.gs em projeto próprio com copia-appsscript.json (só drive.file: mexe só na pasta que criou). Resumo em configuracoes.copia_ultima
supabase/escuta.sql ← Veneza Escuta: tabelas, funções, RLS e pasta privada de fotos (rodar
                      depois do schema.sql; pode rodar de novo)
supabase/testes/    ← Supabase simulado + testes SQL (caixa.test.sql, escuta.test.sql; só para
                      Postgres local, nunca no Supabase)
tests/*.test.js     ← testes em Node dos cálculos, formatos e extenso
```

## Regras do projeto

- **Repositório público.** Nenhum dado do caixa no código. Só podem estar no código a URL do
  projeto Supabase e a chave pública `anon`. Nunca a `service_role`, senhas ou e-mails reais de
  autorizados (eles vão direto no banco).
- **Segurança no banco**: RLS ligado em todas as tabelas; só quem está em `usuarios_autorizados`
  lê ou grava (`public.autorizado()`). Visitante sem login (`anon`) não tem acesso a nada (exceções: as funções
  públicas do Veneza Escuta e `coletor_drive_pendentes/feito`, que só respondem com a senha de `segredos_internos`).
- **Dinheiro sempre em centavos inteiros** (`bigint` no banco, inteiros no JS). Nada de float nas
  contas; `toLocaleString("pt-BR", {style:"currency", currency:"BRL"})` só para mostrar.
- Fórmulas: `Esperado = Fundo + Vendas dinheiro + Recebimentos dinheiro + Suprimentos − Sangrias`;
  `Diferença = Contado − Esperado` (positivo = Sobra, negativo = Falta, zero = Caixa bateu).
  O banco recalcula totais/esperado/diferença por gatilho (`conferencia_calcular`) e refaz os
  fechamentos quando uma sangria/suprimento muda. Se mudar uma fórmula, mude em `calculos.js`,
  no `schema.sql` e nos testes.
- **Tela do Caixa** (nov/2026): abre no início (situação de cada caixa no dia + "Nova contagem"); a
  contagem só começa depois de escolher o caixa e Abertura/Fechamento. Caixa aberto não abre de novo
  (`C.podeRegistrar` na tela e gatilho `conferencia_regras` no banco: duas aberturas seguidas no mesmo
  caixa e dia são recusadas); fechar sem abertura só avisa. Fechamento sem cupom fica `pendente`
  ("Falta o cupom": sem esperado/diferença, fora do Relatório) e já conta como caixa fechado; o cupom
  entra depois em Importar > Cupons do Diamante (`db.anexarCupom`) ou editando. Aviso quando a abertura
  não bate com o fundo do cupom. Contagem não salva aparece no início ("Contagem em andamento").
- **Troco de amanhã**: depois de salvar um fechamento, "Quer separar o troco de amanhã agora?".
  `C.separarTroco` deixa exatamente o valor do troco do caixa (`configuracoes.troco_caixas`, JSON
  {"caixa1": 50000}; padrão `C.TROCO_PADRAO` = R$ 500,00; "Usar como padrão" na tela). Regras do Italo:
  moedas ficam (só saem os centavos que não fecham o valor redondo), 2 notas de R$ 50, R$ 100/200 sempre
  no cofre, cédulas pequenas perto da abertura do dia. Guardado em `conferencias.troco_separado` (o banco
  recusa mais notas do que o contado). Na abertura seguinte do caixa: "Usar essas quantidades" (ou a
  sugestão, se não separou) e aviso quando a contagem fica diferente. Não cria a abertura sozinho.
- **Histórico de edições**: tabela `versoes` (gatilho `guardar_versao`) guarda como cada conferência ou
  sangria/suprimento estava antes de editar/apagar; Histórico > "Últimas alterações" > Desfazer.
  Recálculo por outro gatilho não conta como edição. Só o banco grava em `versoes`.
- Contas novas vão em `calculos.js`/`formatos.js`/`diamante.js` (funções puras) com teste, não em `app.js`.
- **Cupom do Diamante** (Conferência 2.0, nov/2026): no Fechamento, "Importar PDF do cupom" lê o PDF
  no aparelho (pdf.js; o arquivo não é enviado) ou "Digitar o cupom". O cupom vai na coluna
  `conferencias.cupom` (jsonb, centavos). Com cupom, o gatilho tira dele fundo, vendas/recebimentos
  em dinheiro, PIX/débito/crédito/carteira e as **sangrias** (decisão do Italo: valem as do cupom);
  as lançadas no sistema ficam em `sangrias_lancadas_centavos` só para comparar. O banco
  (`cupom_normalizar`) aceita só os campos conhecidos e **abrevia o nome** dos clientes dos
  recebimentos ("MARIA A."). O terminal do cupom escolhe o caixa (`CAIXAS[].terminal` no config.js).
  **Devolução** (dez/2026): linha "DEVOLUÇÃO" do resumo do caixa vai em `cupom.devolucao` (centavos) e sai do esperado
  (dinheiro devolvido ao cliente; o Diamante põe em TOTAL SAIDAS e tira do total líquido). Quando o total líquido do cupom NÃO
  desconta a devolução (troca, carteira), ela não foi em dinheiro: `devolucao` = 0 e `devolucao_fora` guarda o valor.
  Outras linhas do resumo (dez/2026): **CANCELAMENTONF** (nota cancelada: está na venda bruta e não nas formas; a venda bruta fica
  sem ela, `cancelamento_nf`), **SUPRIMENTO** (entra no total líquido; o esperado continua com os suprimentos lançados no sistema)
  e a forma **BOLETO** (soma na carteira).
  Nunca colocar cupons, CSVs ou extratos reais no repositório: amostras ficam em `privado/`.
  **Foto do cupom** (nov/2026): "Fotografar o cupom" no fechamento (câmera de trás) e fotos em Importar >
  Cupons. Lida no aparelho (Tesseract.js, a foto nunca é enviada); `Diamante.textoDeFoto` corrige erros de
  leitura (valores, letras no lugar de números, rótulos com 1–2 letras erradas, títulos das listas) e o cupom
  fica com `origem = "foto"`. As somas do cupom e a foto ao lado ("Ver a foto para conferir") servem para
  conferir; o que não foi lido vira aviso, nunca passa calado.
- **Cupons pelo Google Drive** (dez/2026): o caixa salva o PDF do cupom na pasta "ConfereniaCaixa" do Drive da loja.
  Um **Google Apps Script** na conta da loja roda a cada 5 min: manda a lista de PDFs (`acao: verificar`); a
  função responde se é hora (19h–23h59 no horário do Piauí, ou até 15 min depois do botão "Buscar no Drive
  agora", que grava `configuracoes.drive_pedido`) e quais arquivos ainda não leu (5 por vez); o script manda cada
  um em base64 (`acao: pdf`, cabeçalho `x-cron` = senha de `segredos_internos`). A função decide com
  `Diamante.destinoAutomatico`: grava sozinho só se o cupom foi lido inteiro, as somas batem e há fechamento livre
  do caixa/dia; senão `sem_fechamento` (tenta de novo nas próximas rodadas), `conferir` ("Gravar assim mesmo"/
  "Ignorar" na tela) ou `erro`. Resumo em `configuracoes.drive_ultima_busca`. O PDF não é guardado. Sem conta de
  serviço nem Google Cloud (decisão do Italo). Desde meados de nov/2026 o Diamante escreve "PIX EXTERNO" =
  PIX Delivery.
- **Cielo**: aba Importar lê o CSV no aparelho e grava em `cielo_vendas` só data, hora, forma,
  bandeira, valor, status, máquina, NSU, autorização, ID/TxID do PIX e o pagador abreviado (o banco
  abrevia de novo). Sem número de cartão, CPF/CNPJ nem instituições. `chave` única: reimportar não
  duplica (`upsert ... ignoreDuplicates`). Números de máquina ficam só no banco (`maquinas`, com o
  caixa padrão); `maquina_trocas` = máquina em outro caixa num dia (horário opcional). No fechamento
  com cupom, o quadro "Conferência por forma" compara débito, crédito e PIX da maquininha do cupom
  (vendas + recebimentos) com a Cielo do caixa e dia. Na tela, mostrar só o final da máquina.
  Desde 04/11/2026 a Cielo manda o PIX da maquininha como "QR Code Dinâmico" com bandeira "Pix": `Cielo.formaDe` olha a bandeira,
  as já gravadas como "outro" são corrigidas na leitura (`Cielo.corrigirForma` em `db.listarCielo`) e a `chave` continua pela regra
  antiga (forma escrita) para reimportar não duplicar.
- **Banco do Brasil**: aba Importar lê o extrato CSV e grava em `banco_lancamentos` só as
  **entradas** (saídas e saldos são descartados no aparelho). A data/hora vem da descrição
  ("DD/MM HH:MM DOC NOME"), não do lançamento. CPF/CNPJ dos pagadores nunca são gravados (só
  `pagador_tipo` pf/pj e o nome abreviado); `documento` é o nº do documento do BB. O PIX da
  maquininha é reconhecido pelo **CNPJ da loja**, guardado só em `configuracoes.cnpj_loja` (o
  sistema sugere o CNPJ que mais aparece e o Italo confirma). O repasse da Cielo é reconhecido pelo
  nome "CIELO". No fechamento, o PIX Delivery é conferido por **dia** (cupons de todos os caixas ×
  PIX de clientes no BB), porque o BB não diz o caixa. Ainda falta OFX/Excel (sem amostra).
- **Conferir** (aba própria desde nov/2026, fora da contagem): por dia, cada caixa e a coluna Dia;
  dinheiro = diferença dos fechamentos com cupom; cartões/PIX = Cielo − Diamante (+ = Cielo tem a mais).
  Diferenças que se anulam entre caixas viram nota ("venda passada na máquina do outro caixa"). O
  fechamento só mostra um link para o Conferir. No celular o topo usa nomes curtos (Caixa, Escuta...).
- **Resumo do dia no WhatsApp** (dez/2026): "Resumo do dia no WhatsApp" no Conferir e no início do Caixa abre o texto
  (`Resumo.textoDoDia`, usa `Investigar.quadroDoDia`) com Copiar e WhatsApp (`wa.me/?text=`, a pessoa escolhe o contato).
  Caixa sem movimento no dia não aparece; o vendido só soma caixas com cupom (e diz qual ficou de fora).
- **Notas do dia** (dez/2026, pedido do Italo): Enviar arquivo > "Notas do dia" lê o "Relatório de Vendas - Notas Fiscais"
  do Diamante por forma de pagamento (.xlsx de UM dia) e grava em `vendas_notas` (reenviar o dia substitui). Vale o **Vl.Pgto**
  (nota paga com duas formas aparece nas duas, cada uma com a sua parte). Série 1 = Caixa 1, série 3 = Caixa 2 (`CAIXAS[].serie`).
  Consumidor (DIVERSOS1) fica sem nome; outros clientes só abreviados. A linha de subtotal (sem série) traz na coluna Nota a soma
  dos números: é ignorada (só confere a soma). No Conferir: caixa sem cupom usa as notas como Diamante (célula com *, só vendas,
  sem recebimentos de fiado); "Nota por nota" mostra cada nota de débito/crédito/PIX sem venda na Cielo (e vendas sem nota) com a
  explicação (outra forma, outro caixa, duas passadas, não aprovada, PIX na chave, recebimento do cupom, notas pagas juntas) e o PIX
  Externo × PIX de clientes no BB; cupom × notas que não batem viram aviso. Sem a tabela (notas.sql não rodado), `listarNotas` = [].
- **Pendências nos módulos** (dez/2026, pedido do Italo): Caixa (início) tem "Pendências do caixa": caixa que ficou aberto, fechamento
  sem cupom e cupom do Drive que não entrou sozinho, um por ocorrência (`Painel.pendenciasDoCaixa`, 45 dias), com "Buscar cupons no
  Drive agora" (saiu de Configurações). "Ignorar" (dia que não dá mais para ajustar) não apaga nada: guarda a chave curta
  ("a:caixa1:20261218" aberto, "c:..." sem cupom) em `configuracoes.pendencias_ignoradas` (`Painel.gravarIgnoradas`, some depois de
  60 dias) e some também do Início; cupom do Drive usa o "Ignorar" da função. Nos outros módulos, faixa "N pendências neste módulo"
  (#pendencias-modulo) com os itens do Início cujo link é daquele módulo (`Visao.itens`).
- **Investigar diferença**: toque num valor com diferença no Conferir.
  Só sugere (não muda nada sozinho) e, sem explicação, diz que não achou. No PIX Delivery, o Italo
  marca cada PIX de cliente que sobrou como de um caixa ou "Não é venda" (`banco_lancamentos.caixa`
  = id do caixa ou `fora`; `fora` sai da conta do PIX Delivery).
- **Cartões (conciliação)**: taxas do contrato só no banco (`cielo_taxas`; nunca no código nem nos
  testes, que usam taxas inventadas), em centésimos de % (1,23% = 123) e sempre mostradas/digitadas como
  "1,23%". Recebíveis em `cielo_recebiveis` (sem cartão, banco, agência, conta, estabelecimento). Taxa
  esperada = arredondar(bruto × taxa) por lançamento. O repasse "CIELO S.A" no BB é só de cartões (o
  PIX da maquininha cai um por venda). "Vendas sem pagamento" só olha o período coberto pelos
  recebíveis importados. Parcelado (contrato atual): todas as parcelas pagas no dia útil seguinte.
  **Tela (dez/2026, modelo A escolhido pelo Italo)**: períodos Esta semana, Semana passada, Este mês, Mês passado, Últimos 30
  dias e Personalizado (`Formatos.periodo`, semana começa na segunda); 4 números (Cielo pagou, Taxas pagas, Taxas do contrato,
  Caiu no BB) + calendário (`RC.calendario`, tocar no dia abre o detalhe) + "Para olhar". PIX da maquininha vem na Cielo com a
  bandeira PIX: `RC.corrigirPix` separa na leitura (sem mudar o banco). **Taxas** ("quanto pagou + quadro"): mesmos períodos,
  quanto pagou por forma/bandeira (`RC.usoTaxas`) e o contrato num quadro forma × bandeira na ordem de uso (`RC.quadroTaxas`),
  editável na célula; 4x–12x escondidos; lista completa com prazos num "ver".
- **Visual (nov/2026, a partir da referência "painel")**: letra Manrope (Google Fonts), verde #1d7247,
  fundo #f3f5f4, cartões brancos (raio 14px), indicadores grandes (.kpi), etiquetas (.etiqueta), caixas
  de resultado (ok/aviso/erro). Barra lateral no computador (≥1024px) e barra de baixo no celular
  (5 áreas: Início, Caixa, Cartões, Escuta, RH, com números de pendências). Tema automático (segue o
  aparelho) ou escolhido em "Tema" (claro/escuro), guardado em `localStorage` "veneza.tema"
  (`html[data-theme]`). Cores só por variáveis em `:root` (claro) e no bloco escuro: nada de cor fixa.
  Visão geral só com dados reais (sem faturamento/ticket/margem enquanto não houver dados do ERP).
- **Celular primeiro**: botões de no mínimo 48px, sem rolagem lateral em 360–390px de largura.
- Tudo em **português do Brasil**, visual limpo, sem gradientes.
- Páginas do sistema com `<meta name="robots" content="noindex">`.
- Fonte Manrope pelo Google Fonts (única exceção à regra abaixo). Bibliotecas só por CDN com versão exata (jsDelivr/cdnjs): supabase-js 2.109.0, jsPDF 2.5.2,
  Chart.js 4.5.1, pdf.js (pdfjs-dist) 4.10.38 (build "legacy", módulo carregado com `import()`),
  Tesseract.js 5.1.1 (+ tesseract.js-core 5.1.1 e @tesseract.js-data/por 1.0.0, ~5,5 MB na primeira foto),
  barcode-detector 3.2.5 (só quando o navegador não tem BarcodeDetector, ex.: iPhone; baixa o zxing-wasm 3.1.8).
  jsPDF, Chart.js, pdf.js e Tesseract.js são carregados só quando usados.
- Não apagar nem renomear as páginas antigas. Para incluir um caixa, editar `CAIXAS` em
  `sistema/config.js` (não mudar o `id` de um caixa já usado).
- Erros devem ser claros (sem internet, sessão expirada, sem permissão) e nunca apagar o que foi
  digitado: a contagem fica em rascunho no `localStorage` até salvar.
- **Login e senha** (Supabase Auth, e-mail + senha): o login tem "Esqueci minha senha"
  (`resetPasswordForEmail`, o link volta para `/sistema/`) e o topo tem "Trocar senha"
  (`updateUser`). O link do e-mail chega como `#access_token=...&type=recovery`; o `app.js` lê com
  `Formatos.lerRetornoSenha`, chama `setSession`, limpa o endereço e mostra "Criar senha nova"
  (o cliente usa `detectSessionInUrl: false` porque as abas usam o `#`). Se o link cair na página
  inicial, o `index.html` da raiz repassa para `/sistema/`. No Supabase: Authentication > URL
  Configuration com Site URL `https://italods.com.br` e `https://italods.com.br/sistema/` nas
  Redirect URLs. Limite do plano gratuito: o e-mail padrão do Supabase só chega a membros da equipe
  do projeto e a poucos envios por hora; para outra pessoa, criar o usuário em Authentication >
  Users > Add user (senha provisória, "Auto Confirm") e ela troca em "Trocar senha".

- **Menu e áreas** (dez/2026, escolhido pelo Italo num quadro de modelos): menu lateral em grupos — Dia a dia (Início,
  Caixa, Enviar arquivo), Gestão (Cartões, Produtos, Veneza Escuta, Funcionários), Outros (Histórico, Configurações). No
  celular o mesmo menu fica escondido e abre pelo ☰ (sem barra de baixo; o ☰ mostra a soma das pendências). Início com 4
  atalhos em quadrados pequenos. Caixa = abas Contar e Conferir o dia; Histórico = Contagens, Sangrias, Relatório.
  "Enviar arquivo" (#importar): primeiro escolhe o tipo (cupom, Cielo, extrato, produtos; lembra o último) e só aparece
  aquele bloco. Máquinas, troca de máquina, Drive e "Já importado" ficam em Configurações (#configuracoes).
  Produtos (#produtos): busca por nome (todas as palavras), código ou código de barras.
  **Ordem do menu** (dez/2026): Configurações > "Ordem do menu" (`js/menu-ordem.js`, ↑/↓, passa de grupo pelo título) em
  `configuracoes.menu_ordem` (máx. 500 caracteres) + cópia no aparelho ("veneza.menu.ordem"). Item novo no menu entra sozinho.
- **Início** (dez/2026, mistura dos modelos A e B que o Italo escolheu): atalhos (Contar o caixa, Enviar arquivo, Conferir o dia,
  Lista de compras); números: Vendido no último dia com cupom (`Painel.vendidoNoDia`), Dinheiro, Vendido no mês (vendas_mensais) e
  Vai acabar (curva A, `Compras.calcular` com 15 dias); "O que fazer" = `Painel.atencao` + compras + aniversário, separado por
  `Painel.tarefas` em Agora (caixa/arquivos do dia) e Quando der, cada linha com o botão que resolve; "Feito hoje"
  (`Painel.feitosHoje`); gráfico da diferença por dia ao lado.
  Contagem do inventário terminada pelo funcionário entra em Agora (`Painel.contagensTerminadas`, abre o resultado dela).
  Cada item tem três pontinhos: "<ação> agora", "Lembrar amanhã" e "Ocultar" (`Painel.filtrarAdiados`, guardado no aparelho em
  "veneza.inicio.adiados"; "Mostrar de novo" desfaz). "Esconder valores" (`Painel.ocultarValores`, "veneza.inicio.ocultar") troca
  os R$ por R$ ••• e esconde o gráfico.
- **Funcionários** (dez/2026, modelo A): abas Pessoas (#rh), Escala, Lançar (#rh-ocorrencias), Resumo do mês. Pessoas = um cartão
  por funcionário com como está hoje (`RHFolha.hojeDoFuncionario`); tocar abre o painel da pessoa (`RHFolha.resumoPessoa`: faltas,
  atestados, folgas no mês, banco de horas, férias, exame; "Lançar" já escolhe a pessoa; "Ficha completa"), Avisos do RH e "Mais"
  (Banco de horas, Férias, Saúde, Custos). Na Escala (modelo A + B): quadro pessoas × dias com cor por horário
  (`RH.celulaEscala`), tocar no dia mostra as barras de quem está na loja e o horário descoberto (`RH.horasDoDia`); horários/turmas/
  sábado/banco ficam em "Ajustar a escala" (aberto se não há horário).
  **Pessoas** (dez/2026, modelo B + janela A): "Novo funcionário" e a lista das pessoas no topo; depois "Quem está na loja" (dias da
  semana, turnos do dia, folga/férias, horário sem ninguém, `RH.quadroDoDia`), avisos e o quadro do mês. Tocar numa pessoa abre uma
  **janela por cima** (#rh-pessoa-veu, modelo A escolhido pelo Italo): Lançar/WhatsApp/Escala, números do mês, hoje/férias/exame,
  o que foi lançado (últimos 8), dados, "Documentos e dados pessoais" e o acesso ao inventário. O lápis no canto abre a edição
  (#rh-ficha também em janela, #rh-ficha-veu); ao salvar volta para a janela da pessoa. Esc ou tocar fora fecha.
- **Troco depois**: se o troco não foi separado no fechamento, o cartão do caixa no início (Caixa) mostra "Separar o troco
  agora" até a próxima abertura (`Troco.separarDe`, mesma conta e mesma tela do fechamento).
- **Avisos no celular** (dez/2026): às 21h, se houver pendência (`Avisos.lembrete`), notificação em todos os aparelhos
  ligados; sem pendência, nada. No iPhone só funciona com o sistema na tela inicial (iOS 16.4+).
- **Cadastro de produtos** (dez/2026, 1ª etapa do ERP Veneza): Importar > "Cadastro de produtos (Diamante)" lê o
  Relatório de Produtos em .xlsx e grava em `produtos` (código, EAN, referência, descrição sem o prefixo "código - ",
  unidade, preço em centavos, estoque com a data/hora do relatório). Reimportar atualiza pelo código (upsert).
  Sem custo nem seção nesse relatório. Próximas etapas: mapa da loja, gôndolas por foto.
- **Vendas do mês** (dez/2026, 2ª etapa): Enviar arquivo > "Vendas do mês" lê a Curva ABC de Produtos (mês inteiro) e grava em
  `vendas_mensais` (reenviar o mês substitui). O "Lucro%" do Diamante é sobre a venda; 100% = sem custo cadastrado →
  `lucro_centavos` null, fora da margem. Produto vendido em duas unidades (UN e KG) vem em duas linhas: soma numa só.
  Tela #vendas (Gestão): Vendido, Lucro bruto, Curva A, Parados + listas Mais vendidos, Mais lucro, Margem baixa (<10%),
  Sem custo e Parados (`vendas_parados`, pelo estoque do último cadastro de produtos).
  **Outubro/2026 foi o mês da implantação do Diamante** (informação do Italo): as vendas de out/2026 estão incompletas
  (R$ 89 mil × R$ 192 mil em nov). Não usar outubro como mês normal em comparações, médias ou "sem venda há N meses".
- **Vendas do SGC** (dez/2026, pedido do Italo): o SGC foi o sistema da loja até set/2026. Os relatórios de itens vendidos (PDF, um mês
  por período, com código de barras) ficam na pasta "Vendas-Mes-a-Mes" do Drive; `sgc.gs` manda, a função `sgc-vendas` lê e grava em
  `vendas_sgc` (mês inteiro; período parcial fica de fora). O Diamante sempre vale mais (mesmo mês nos dois = Diamante). Tocar no
  produto (Produtos, Parados) mostra a venda mês a mês; Parados mostra "SGC: última venda..."; Vendas > "Baixar venda mês a mês
  (Excel)" = CSV com um produto por linha e um mês por coluna (`vendas_comparativo`, inclui os do SGC sem par no Diamante).
  A planilha Base_Vendas_Jan_Ago_2026.xlsx da pasta tem as quantidades ×1000: não usar.
- **Lista de compras** (dez/2026): #compras em Gestão, sem tabela nova (vendas_mensais + produtos). Vai acabar = tem estoque e não
  dá para a cobertura; Acabou = vendeu no mês e estoque ≤ 0; Estoque negativo = nota não lançada no Diamante. Compra arredonda para
  cima (KG de 0,5 em 0,5); custo = (venda − lucro)/quantidade do mês. Tudo estimativa, dita na tela.
- **Mapa da loja** (dez/2026, 3ª etapa): a planta fica em `mapa.js` (medidas da planta baixa que o Italo mandou; mudou a loja,
  mude lá sem reusar ids). Tocar num lugar abre o painel: setor/prateleiras/observação (`mapa_locais`) e produtos ligados
  (`mapa_produtos`; busca + "Ligar os N encontrados"). As cores são as vendas do mês dos produtos ligados (4 níveis pelo maior
  lugar; tracejado = tem produtos e não vendeu). **Fotos** (dez/2026): no lugar, "Fotografar a prateleira" (texto das
  etiquetas + códigos de barras, lido no aparelho, a foto não é enviada nem guardada) ou "Bipar os produtos" (câmera ao vivo);
  nada é ligado sem o Italo confirmar. **Módulos e prateleiras** (dez/2026): em "Ajustar este lado" o Italo diz quantos módulos
  (M1 = o mais perto da entrada, escolha dele), quantas prateleiras por módulo (P1 = a de cima; 0 = Base, no chão) e os módulos
  diferentes (`mapa_locais.modulos/base/excecoes`). A "frente" (`Mapa.frente`) mostra módulos × prateleiras com a cor das vendas;
  tocar numa abre os produtos dela (`mapa_produtos.modulo/prateleira`, null = no lado sem prateleira), as vizinhas e
  foto/bipar/busca que já põem ali (`db.posicionarProdutos`). Depois: mapa de calor por câmera. A ficha do produto
  ficou para o fim (pedido do Italo).

- **Coletor** (dez/2026, no lugar do coletor pago do Diamante): nova coleta (nome, para quê, cada bipe soma 1 ou pergunta a
  quantidade), bipar pela câmera, leitor Bluetooth (funciona como teclado no campo) ou digitando; tudo fica no celular até
  "Enviar para o sistema" (funciona sem internet). Código fora do cadastro: foto do produto (reduzida no aparelho) + quantidade →
  "Fora do cadastro (para lançar)"; "Já lancei" apaga a foto.
  **Arquivo para o Diamante** (dez/2026, exemplo do Italo `bala-15112026_150319.txt`): `Coletor.txt` = uma linha por produto
  `00000078921481;70,0000` (código de barras com 14 dígitos; sem código de barras, o código do Diamante com 14 dígitos;
  quantidade com vírgula e 4 casas), CRLF; fora do cadastro também vai (cadastrar antes de importar). No fim da coleta,
  "Enviar e salvar no Drive" grava a coleta com `arquivo_nome`/`arquivo_texto` prontos e `drive_pedido`; o `coletor.gs` leva
  para a pasta "Coletor Veneza" (o Google Drive para computador leva ao PC do retaguarda) e confirma (`drive_em`,
  `drive_arquivo`). Em "Enviadas": No Drive / Indo para o Drive… (olha de novo a cada 20 s) / "Mandar para o Drive".
  **Tela de bipar** (dez/2026, pedido do Italo: "não ficar arrastando a tela"): o produto da vez (quantidade) fica no TOPO, antes
  da câmera; enquanto digita a quantidade (ou bipa pelo teclado/leitor) a câmera recolhe (`.col-digitando`) e a câmera não lê;
  o OK do teclado (`enterkeyhint="done"`) confirma, inclusive no cartão do item; depois o cursor volta para o código se o bipe veio
  do teclado/leitor (`estado.origem`) ou fecha o teclado se veio da câmera.
  **Teclado da tela** (dez/2026, pedido do Italo): no "Pergunta a quantidade", o iPhone não abre o teclado sozinho depois de um bipe
  da câmera (o Safari só abre com toque) e o teclado de números dele não tem Enter. Por isso a quantidade é digitada num teclado
  desenhado na tela (1–9, vírgula, 0, apagar, Cancelar, OK grande; `Coletor.digitar`), que aparece no lugar da câmera
  (`.col-esperando`), preso EMBAIXO da tela no celular (<1024px, perto do polegar, pedido do Italo) com o fundo levemente
  escurecido (rgba .35, a lista fica apagada mas visível); teclado físico/Bluetooth
  também digita (números, vírgula, Backspace, Enter, Esc).
- **Inventário rotativo** (dez/2026, pedido do Italo): Gestão > Inventário monta a contagem ("Eu escolho os produtos" = busca/bipe e
  "Pôr na lista", bipe com 1 resultado entra sozinho; lugar do mapa com módulos, curva A,
  estoque negativo ou em uso sem contar há 30 dias; `inventario_sugerir`), manda para um funcionário com prazo e guarda o estoque
  e o custo daquele momento (`inventario_criar`). O **funcionário** recebe usuário e senha em Funcionários > pessoa > "Acesso ao
  inventário" (o Italo define; login pela tela normal digitando só o usuário, `Inventario.loginParaEmail`) e
  está só em `acesso_funcionarios`, NUNCA em `usuarios_autorizados`: o app vê que não é autorizado, chama `inventario_quem_sou`
  e mostra só "Minhas contagens" (sem estoque do sistema). Resultado: bateram, diferentes (R$ pelo custo ou preço), não achou,
  recontar, arquivo de ajuste (provisório), fechar/reabrir. Demo do funcionário: `?demo=1&funcionario=1`.

### RH
- Dados dos funcionários **só no banco** (nunca no código nem nos testes: nomes inventados). Ficha completa
  (nov/2026, decisão do Italo: "todos os dados necessários"): nome, função, turma, admissão, nascimento,
  telefone, jornada semanal, salário e gratificação (centavos), CPF (validado), RG, PIS, CTPS, endereço,
  e-mail, PIX, estado civil, escolaridade, dependentes, contato de emergência, uniforme e observações.
  O resumo para o contador não leva salário. Equipe atual: 4 funcionários CLT (1 caixa, 3 serviços gerais),
  gratificação de R$ 200; o Italo e a irmã não entram como funcionários.
- Histórico: o gatilho `rh_funcionario_historico` grava sozinho mudança de função, salário, gratificação e turma.
- Escala: horários (entrada/saída e almoço em minutos, de segunda a sábado; domingo fechado) e turmas que **revezam toda
  semana** (manhã/tarde). Semana de referência em `configuracoes.rh_semana_ref` (segunda-feira): nela a
  turma de ordem 0 faz o horário de ordem 0; a cada semana avançam um horário. Na tela o Italo escolhe
  "nesta semana faz" e o sistema calcula a referência.
- Ocorrências: folga, falta (justificada ou não), atestado (dias corridos a partir da data) e feriado
  trabalhado. Feriados nacionais vêm de `feriados.js`; municipais/estaduais em `rh_feriados`. A loja
  abre em alguns feriados: quem trabalhou é marcado. Carnaval e Corpus Christi = ponto facultativo
  (dia normal no comércio).
- Ocorrências também: advertência e suspensão (até 30 dias; documento para imprimir e assinar) e elogio.
  `rh_ocorrencias.banco`: folga que desconta do banco de horas ou feriado trabalhado que vira crédito.
- Holerite: só o registro de recebimento (mês e data), nunca o arquivo. Funcionário com histórico
  não se apaga (chave estrangeira): preencher o desligamento.
- Resumo do mês: faltas, atestados, folgas, feriados trabalhados, férias, suspensões, banco de horas; WhatsApp + PDF.
- **Banco de horas** (sem registro de ponto, decisão do Italo): lançamentos à mão (+/− minutos) + folgas e
  feriados marcados "do banco" (valem as horas do dia na escala). Créditos mais antigos são usados primeiro;
  aviso quando passam de 6 meses (art. 59 §5, acordo individual escrito).
- **Férias** (`rh_ferias`, ligadas ao período aquisitivo): regras da CLT em `RHFolha.conferirFerias` (art. 130,
  134, 135, 137, 145). Não vendem 1/3; às vezes dividem. Planejamento do ano e aviso de vencimento.
- **Custos**: custo real por mês, quanto guardar (1/12 de 13º, 1/12 de férias + 1/3, FGTS sobre eles, multa de 40%
  opcional), reserva que já devia existir e plano de 12 meses. Encargos em `configuracoes.rh_encargos` (JSON;
  padrão Simples Nacional = só FGTS 8%). Tudo estimado, sem INSS/IR do funcionário: o oficial é do contador.
- **Desligamento**: tipo, aviso prévio (30 + 3 por ano, até 90), estimativa da rescisão (`RHFolha.rescisao`),
  passo a passo em `desligamento_passos` e prazo de 10 dias.
- **Saúde**: exames ASO (`rh_exames`, próximo exame padrão 24 meses), treinamentos e entrega de EPI/uniforme
  (ficha para assinar). Avisos do RH (`RHFolha.avisos`) entram em "O que precisa de atenção".
- Sem acesso dos funcionários ao sistema (exceto "Minhas contagens" do inventário rotativo, dez/2026), sem registro de ponto,
  sem processo de admissão (decisões do Italo).

### Veneza Escuta
- Cliente (papel `anon`) não lê nenhuma tabela. Só chama `escuta_plaquinha`, `escuta_buscar_produtos`
  e `escuta_enviar`, e só **cria** arquivo em `escuta-fotos/envios/<id do envio>/<uuid>.jpg`.
  Toda validação fica no banco (`escuta_enviar`): tipo, tamanhos, telefone, consentimento,
  plaquinha ativa, foto existente, limite de 8 envios/10 min e 40/dia por rede, campo-armadilha e
  tempo mínimo. O `id` do envio vem do aparelho: reenviar não duplica.
- Painel: funções `escuta_*` com `security definer` que chamam `escuta_exigir_admin()`.
  Gravações só por essas funções (tabelas sem insert/update/delete para `authenticated`).
- Fotos: pasta privada; o painel abre com link temporário (`createSignedUrl`, 10 min).
- Token da plaquinha é aleatório e **nunca muda** (editar nome/setor mantém o QR). Plaquinha com
  mensagens não se apaga: desativa. Desativada não aceita envios.
- Imagem de produto só vem do catálogo (nunca de URL enviada pelo navegador).
- Busca do cliente (dez/2026, pedido do Italo): `escuta_buscar_produtos` mostra o catálogo da Escuta primeiro e depois o
  cadastro de produtos (`produtos`: só descrição e código de barras, nunca preço/estoque; com estoque antes; sem repetir EAN do
  catálogo; `fonte` = "cadastro", `id` null). Índice trigram `produtos_escuta_busca_idx`.
- **Fotos dos produtos do cadastro** (dez/2026): Catálogo > "Buscar fotos" (`escuta-admin.js`, `fotosBuscar`) pega os produtos em uso
  (estoque ≠ 0 ou vendidos no último mês) com código de barras real (8/12/13 sem os zeros; começando com 2 = balança, fora),
  pergunta ao Open Food Facts um por vez (~85/min) e, se tem foto, grava no catálogo com o NOME DO CADASTRO e o `codigo_barras`
  igual ao do cadastro (14 dígitos com zeros), para a busca do cliente não repetir. Já procurados ficam em "veneza.escuta.fotos".
- Nome/telefone são apagados 12 meses após o envio (dentro de `escuta_enviar`).
- Open Food Facts: consultado só pelo administrador (aba Catálogo), nunca a cada letra do cliente;
  busca por nome no máximo a cada 7 s (limite da API: 10/min). O cliente busca no catálogo local.
  Mostrar a atribuição "Open Food Facts (ODbL / CC BY-SA)" onde aparecerem dados/fotos deles.
- `ESCUTA.DOMINIO_DEFINITIVO` é `true` desde 03/11/2026 (italods.com.br é o domínio dos QR). Com `false`,
  as plaquinhas saem marcadas "TESTE". Nunca mudar `URL_PUBLICA` depois de pendurar plaquinhas.
- Fora do escopo por enquanto (pedido do Italo): integração com WhatsApp e premiação por sugestões.
- Não mostrar indicadores inventados: sem dados, dizer que ainda não há dados.

## Testes

```bash
node --test tests/*.test.js
```

Inclui o "Esqueci minha senha" (tests/senha.test.js), o texto por extenso (tests/extenso.test.js) e os números reais de 23/10/2026 (Caixa 1: falta R$ 54,38; Caixa 2: sobra R$ 863,92).

Para ver as telas localmente:

```bash
python3 -m http.server 8000
# abrir http://localhost:8000/sistema/?demo=1  (modo demonstração, sem Supabase)
```

Formulário dos clientes em demonstração: `http://localhost:8000/escuta/?demo=1` (crie uma plaquinha
no painel em `?demo=1` e use `?q=<token>&demo=1`). O `/q/<token>` só funciona na Vercel (rewrite).

Banco (Postgres local, nunca no Supabase de produção):

```bash
createdb teste
psql -d teste -f supabase/testes/supabase-simulado.sql
psql -d teste -f supabase/schema.sql
psql -d teste -f supabase/escuta.sql
psql -d teste -f supabase/testes/escuta.test.sql   # termina com TODOS_OS_TESTES_PASSARAM
psql -d teste -f supabase/testes/caixa.test.sql    # idem (cupom do Diamante)
psql -d teste -f supabase/cupons-drive.sql
psql -d teste -f supabase/testes/cupons-drive.test.sql  # idem (cupons do Drive)
psql -d teste -f supabase/rh.sql
psql -d teste -f supabase/testes/rh.test.sql       # idem (RH)
psql -d teste -f supabase/notas.sql
psql -d teste -f supabase/testes/notas.test.sql    # idem (notas do dia)
psql -d teste -f supabase/produtos.sql
psql -d teste -f supabase/vendas.sql
psql -d teste -f supabase/testes/vendas.test.sql   # idem (vendas do mês)
psql -d teste -f supabase/mapa.sql
psql -d teste -f supabase/testes/mapa.test.sql     # idem (mapa da loja)
psql -d teste -f supabase/coletor.sql
psql -d teste -f supabase/testes/coletor.test.sql  # idem (coletor)
psql -d teste -f supabase/inventario.sql
psql -d teste -f supabase/testes/inventario.test.sql  # idem (inventário rotativo)
```

## Publicar

1. Rodar os testes e conferir as telas em `?demo=1` (celular 390px e computador, claro e escuro).
2. Commits pequenos, mensagens em português.
   **Autor dos commits: `Italo Pereira <italopereira007@hotmail.com>`** (configurar com
   `git config user.name "Italo Pereira"` e `git config user.email "italopereira007@hotmail.com"`).
   Para conferir se publicou: o status do commit no GitHub (contexto "Vercel") deve ficar
   `success`; `failure` = não foi ao ar (o motivo aparece na página do deploy na Vercel).
   Em out/2026 todos os deploys falharam porque o projeto na Vercel estava com Node.js 20.x
   (descontinuado): a correção é em Settings > Node.js Version, não no código.
3. Enviar para `main` (a Vercel publica sozinha em 1–2 minutos). Um push em outra branch só gera
   uma prévia na Vercel, que usa o mesmo Supabase: cuidado ao testar lá, os dados são os reais.
4. Mudança no banco: atualizar o `.sql` da área (`schema.sql`, `escuta.sql`, `rh.sql` ou `cupons-drive.sql`) de forma que possa
   rodar de novo sem apagar dados (`if not exists`, `add column if not exists`, `create or
   replace`), atualizar os testes SQL e avisar o Italo para colar o arquivo no SQL Editor.
   Backup: o plano gratuito do Supabase não guarda cópias para baixar; desde dez/2026 a função `copia` guarda uma
   cópia semanal no Drive da loja (fotos do Storage não entram). Tabela nova entra sozinha na cópia.
