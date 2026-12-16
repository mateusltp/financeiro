# Financeiro: contexto do projeto

Responda sempre em português do Brasil. Dono: Mateus. A Nathalia também usa o app. É um app financeiro pessoal e do casal.

## Objetivo
Migrar o app "Financeiro", hoje em Google Apps Script com Google Planilhas como banco, para:
- **Next.js (App Router, TypeScript)** hospedado na **Vercel**
- **Supabase** (Postgres + login com Google) como banco
- Código neste repositório privado do GitHub (`financeiro`), com deploy automático a cada push

Motivos: o Apps Script ficou lento (cada tela abre planilhas), exige gerar versão para publicar e não tem Git.

## Origem (app atual)
Projeto Apps Script, copiado para a pasta `legacy/`:
- `legacy/Codigo.gs`: servidor (funções chamadas pelo navegador via `google.script.run`)
- `legacy/Index.html`: tela inteira (HTML, CSS e JS em um arquivo)
- `legacy/appsscript.json`: manifesto (ainda não copiado)

Leia esses arquivos antes de desenhar qualquer coisa. Eles são a especificação do comportamento.

## Telas e funções do app atual
**Casa**: lê a planilha de contas de casa (arquivo .xlsx histórico), aba `Casa`, blocos por mês. O cabeçalho do bloco é uma data formatada como `mmmm/d`, exibida como "janeiro/27" (o número do dia faz papel de ano). Tem 3 visões:
- *Consolidado*: Casa Mateus, Casa Nathalia, Cartão, Gastos do ano e o total que a Nathalia paga (linha "Pix"). A linha rotulada "Cartão" no topo guarda na verdade o valor da Casa; a do Cartão fica em branco. Por isso identifique as linhas pela posição.
- *Gastos do casal* (no app novo, desde 2026-12-15, fica na guia Nathalia, botão ao lado do mês: o mês M dela mostra as contas de M+1) (abas `Gastos 2026` e `Gastos 2027`): (1) compras divididas por 2; (2) gastos da Nathalia no cartão do Mateus, ela paga 100%; (3) gastos no cartão da Nathalia divididos, subtrai-se metade do total. Total = 1 + 2 − metade do 3. A aba 2026 tem formato antigo (extras positivos = 100% dela, negativos = já divididos).
- *Despesas da casa*: ranking e detalhamento do mês.

**Nathalia** (guia padrão ao abrir): cartões de salário, guardado, fatura atual, despesas da casa + compras conjuntas, parcelas do mês seguinte; planejamento por semana; lançamentos; "Adicionar gasto no cartão" (à vista ou parcelado, dividindo nas semanas do mês ou só na semana atual; apagável) (no app novo o formulário saiu em 2026-12-14: lançar é pelo chat da guia +; a guia Nathalia mostra só a lista do mês com Excluir); "Atualizar fatura atual" manual com histórico; **chat com Gemini** que lê uma frase ("gastei 180 no posto"), mostra o que entendeu e só soma na fatura atual depois de confirmar (só à vista no app antigo; no app novo, desde 2026-12-11, aceita parcelado: entra a 1ª parcela, descontada da semana atual, com botão Desfazer).

**Fatura**: importa PDF da fatura do cartão (leitura no navegador com PDF.js), com filtros, painel de parcelas pendentes com barra de progresso e proteção contra importar o mesmo PDF duas vezes.

## Regras de negócio importantes
- Dinheiro sempre em **centavos inteiros**, nunca float.
- A fatura atual só pode ser alterada no mês corrente; cada mudança grava o histórico (valor anterior, novo, diferença).
- Fatura atual vira fórmula = não sobrescrever.
- O upload de planilha (.xlsx) alimentando o banco é uma etapa futura: chave única por linha, prévia antes de gravar, não apagar lançamentos feitos pelo app.

## Decisões sobre os dados (2026-12-10)
- **O app lê e grava só no Supabase.** As planilhas não são mais lidas a cada tela.
- **O Mateus continua preenchendo a planilha dele.** O app é a parte visual, principalmente para a Nathalia.
- **O banco é atualizado por upload de .xlsx** na tela "Atualizar dados", hoje dentro de **Configurações** (`/configuracoes`, só o Mateus, junto com o botão "Baixar backup" em .json): o arquivo é lido no navegador, comparado com o banco e mostrado em prévia (novo, alterado, removido) antes de gravar. Subir o mesmo arquivo duas vezes não duplica nada.
- **Dono de cada dado:**
  - *Vem da planilha contas de casa (upload ou sincronização):* aba `Casa`, abas `Gastos AAAA`.
  - *Editado direto no Supabase pelo Mateus:* tabela `resumo_mes` (salário, guardado, despesas da casa, fatura atual). Ver a decisão de 2026-12-11 abaixo.
  - *Nasce no app (o upload nunca apaga):* gastos no cartão lançados pela Nathalia, lançamentos do chat Gemini, histórico da fatura atual, faturas importadas do PDF.
- *(Histórico, valia até 2026-12-11)* **Fatura atual: a planilha sempre manda.** No upload, o valor do `Resumo` substitui o valor do app, inclusive no mês corrente. Toda troca grava o histórico (anterior, novo, diferença), e a prévia avisa quanto do que foi lançado no app será substituído.
  - *Como "vale a mais recente" foi implementado (2026-12-11):* `resumo_mes.fatura_planilha` guarda o último valor vindo da planilha. No upload, a fatura atual só é trocada se o valor da planilha mudou desde o último upload; se não mudou, quem mudou depois foi o app (Nathalia), e o valor do app fica.
- **"Atualizar fatura atual" é a verdade** (2026-12-10): o valor digitado substitui a fatura do mês, e a diferença para o valor anterior desconta da semana em que foi feita (origem `manual`, `gasto = 0` no histórico). Isso corrige o app antigo, em que a atualização manual era gravada como gasto e não aparecia em nenhuma semana. Entre o upload da planilha e a atualização manual, vale a mais recente.
- **Sincronização diária (2026-12-11):** a Vercel Cron chama `/api/sincronizar` todo dia (~23h), que baixa só o `contas de casa.xlsx` do Drive com uma conta de serviço (só leitura) e grava abas Casa e Gastos pela mesma `aplicar_planilha`, sem prévia (registro na tabela `importacao`). A base do aplicativo (aba Resumo) **não** sincroniza.
- **Despesas de casa + compras conjuntas vêm da planilha (2026-12-11):** o mês M da Nathalia usa o bloco M+1 da planilha de contas de casa (o bloco de janeiro guarda os gastos de dezembro): `casa_mes.parte_nathalia` + total dos gastos do casal (`secoesGastosCasal`) + extras do Consolidado (Iphone, Viagem, C6..., menos a linha "Gastos AAAA"), ou seja, Pix − Cartão. Calculado na leitura (`src/lib/nathalia/despesas.ts`), sem gravar; quando a planilha muda, as semanas se reequilibram. Sem bloco M+1 na aba Casa, vale o `resumo_mes.despesas_casa` digitado. Conferido: dez/2026 dá R$ 2.857,57 contra R$ 2.857,00 digitado.
  - *Mudança no meio do mês (2026-12-11):* vale o valor do início do mês; a diferença sai só da semana em que a mudança aconteceu e das que faltam (as semanas passadas ficam intactas). A tabela `despesas_historico` guarda o valor do mês atual e do seguinte, gravado por `registrarDespesas` depois de cada sincronização (também sem mudança na planilha, para pegar edições no `resumo_mes`) e de cada upload. Valor atual ainda não registrado conta como mudança de hoje.
  - *Compras divididas no cartão da Nathalia (2026-12-14):* exceção à regra acima. Ela paga a compra cheia na fatura, então a metade (seção "cartão da Nathalia" do Gastos AAAA, `despesas_historico.credito_cartao`) volta inteira na semana em que a compra entra no app pela planilha, sem espalhar. O Mateus precisa lançar na planilha na mesma semana da compra.
- **A planilha de contas de casa foi aposentada de vez (2026-12-14).** Tudo nasce no app; os itens abaixo que falam de upload, sincronização ou "vem da planilha" são histórico.
  - **Tela Contas** (`/contas`; aberta também para a Nathalia por enquanto, desde 2026-12-14: edição e print. Para fechar, trocar `eh_membro()` por `eh_mateus()` em `interno.pode_editar_contas` e voltar as checagens de papel em `contas/page.tsx`, `api/print/route.ts` e no menu): edita o mês (bloco M+1 da Nathalia) inteiro: renda, despesas da casa, compras de mercado, gastos do casal (3 seções) e extras do Consolidado. Valores aceitam contas simples ("32+112"). Grava por `salvar_contas_mes` (uma transação) e depois `registrarDespesas`.
  - **O banco recalcula o que eram fórmulas** (`interno.recalcular_casa`): Mercado = soma das compras (quando houver), custo total, parte de cada um pela renda, Consolidado (Casa = parte da Nathalia, Cartão = fatura atual do mês anterior, Gastos AAAA = total dos gastos do casal, Pix = soma). Conferido: salvar jan/2027 sem mudar nada reproduz os valores da planilha.
  - **Chat e print são só para compras divididas, como um Splitwise** (desde 2026-12-15): cartão da Nathalia dividido (padrão) ou cartão do Mateus dividido (`compras`); botões na prévia. Compra só da Nathalia ela lança pelo "Atualizar fatura atual"; a seção `cartao_mateus` (100% dela) só se edita na tela Contas (o resto deste item fala dela por causa dos lançamentos antigos). O print abre no cartão da Nathalia. Sempre entra em `gastos_casal_item` do mês M+1 por `lancar_gasto_casal` (uma linha por parcela, "Tênis (1/3)", origem `chat`, mesmo `lancamento`); no cartão dela também soma na fatura atual, e o `gasto_cartao.lancamento_casal` liga os dois: o Excluir da guia Nathalia (`excluir_gasto_cartao`) tira também dos gastos do casal. Desfazer: `excluir_gasto_casal` + `excluir_gasto_cartao`. Não existe mais "cartão dela, só dela" (só na fatura). Os do chat no cartão do Mateus não mexem na fatura: a parte dela (metade em `compras`, tudo em `cartao_mateus`) sai inteira da semana do lançamento (entra negativa no `creditoCartao` de `despesas.ts`) e aparecem na lista "Gastos no cartão do mês" da guia Nathalia, com selo e Excluir (`excluir_gasto_casal`). O print segue as mesmas regras (desde 2026-12-15): cartão do Mateus sai da semana em que entra, e tudo que começa nas contas do mês aparece na lista com Excluir. Print do cartão dela não soma na fatura atual (a compra já está no valor do banco, que entra pelo Atualizar); só a metade do Mateus volta. Excluir algo do print apaga também o `print_compra`, então a compra volta como nova no próximo print. Apagar a linha na tela Contas não mexe na fatura atual.
  - **Importar print da fatura** (guia **+**, `/chat`, junto com o chat; até 2026-12-14 ficava na tela Contas): o Mateus sobe prints do app do banco (reduzidos no navegador), `/api/print` manda ao Gemini (mesmo modelo do chat) e mostra a prévia: compra nova, já vista (tabela `print_compra`, guarda até as ignoradas) ou parecida com um gasto do casal de mesmo valor. Ele escolhe o destino (só dele/dela, dividido, 100% Nathalia) ou tira a linha da lista pelo ✕ (não grava nada, então ela volta num próximo print), e `importar_print` lança da parcela do print até a última, uma por mês. Mesma compra = mesmo cartão, data, valor da parcela, nº de parcelas e começo da descrição.
  - **Compras pelas notificações do iPhone** (2026-12-16): no iPhone (iOS 27), uma automação do Atalhos com gatilho "Notificação" do app do banco manda título + corpo para `POST /api/notificacao` com `Authorization: Bearer <NOTIFICACAO_TOKEN>` (variável da Vercel; a rota fica fora do login no `proxy.ts`). O cartão vem do "final XXXX" do texto (`cartaoDaNotificacao`: 3435 Nathalia, 1684 e 8695 Mateus); final desconhecido ou ausente = não faz nada (o `?cartao=` da URL não é mais usado). A rota lê o texto com o Gemini (`src/lib/notificacao/ler-notificacao.ts`): só compra aprovada no crédito vira linha `pendente` em `notificacao_compra` (gravada com a `SUPABASE_SECRET_KEY`); Pix, estorno, pagamento etc. são descartados. A mesma notificação em 15 min entra uma vez. Nada entra nas contas sozinho: na guia **+** a pessoa escolhe "Quem paga?" e grava (`gravarNotificacoes`). **Cartão da Nathalia** (opções *Dividir por 2* e *Só Nathalia*; mesmo caminho do chat, `lancar_gasto_cartao` + `lancar_gasto_casal`): soma a compra na fatura atual do mês corrente (sai da semana) e, se dividido, entra nos gastos do casal do mês seguinte ao da compra (a metade do Mateus volta na semana); aparece na lista "Gastos no cartão do mês", e o Excluir de lá desfaz (fatura e gastos do casal). Parcelado no cartão da Nathalia ainda não é aceito aqui (v2): lançar pelo chat. **Cartão do Mateus** (*Dividir por 2*, *Só Nathalia*, *Só Mateus*; via `importar_print` nas contas do mês seguinte, não mexe na fatura): dividido = gastos do casal, a metade dela sai da semana; só Nathalia = `cartao_mateus` (ela paga 100%); só Mateus = não faz nada, só tira da lista. Não existe "só Mateus" nem "para Mateus" no cartão dela. Só o cartão do Mateus passa por `print_compra`; no da Nathalia o dedupe é a própria tabela `notificacao_compra`. A tela Atualizar da fatura avisa quando há compras do cartão da Nathalia pendentes (o valor do banco já as inclui; gravar depois as somaria de novo). O ✕ só tira da lista (`resolver_notificacoes`). O gatilho do iOS pode pular notificações: o print do fim do mês continua sendo a conferência. O importar print da fatura está comentado na guia **+** por enquanto (a regra "print só dividido" continua em `print-acoes.ts`; as notificações usam `src/lib/importar-compras.ts`, sem essa trava).
  - **Desligados:** cron e rota `/api/sincronizar`, tela Atualizar dados e `aplicar_planilha` (sem permissão de execução), porque substituiriam meses inteiros e apagariam o que nasce no app.
- **A planilha "Meu financeiro - base do aplicativo" foi aposentada (2026-12-11).** O Resumo vive só na tabela `resumo_mes`, que o Mateus edita direto no Supabase (Table Editor). *(Desde 2026-12-15: salário, guardado e fatura inicial se editam na tela Contas, filtro "Resumo do mês", por `salvar_resumo_mes`; o mês M da Nathalia fica nas contas de M+1. A fatura só é editável ali enquanto o mês dela não começou ou está vazia; depois, só pelo Atualizar. `despesas_casa` recebe Pix − Cartão como reserva.)* A tela Atualizar dados recusa arquivo com aba `Resumo`. A fatura atual do mês corrente deve ser mudada pelo botão Atualizar do app, que grava o histórico; editar `fatura_atual` direto no banco não grava histórico, e o plano semanal joga a diferença na semana em que a tela é aberta. `fatura_planilha` e o trecho de Resumo do `aplicar_planilha` ficaram sem uso.

## Plano de migração (nesta ordem)
1. Esqueleto Next.js + login Google (Mateus e Nathalia) + deploy na Vercel.
2. Tabelas no Supabase e importação dos dados atuais (as planilhas serão exportadas em .xlsx pelo Mateus).
3. Telas: Nathalia, depois Casa, depois Fatura.
4. Chat Gemini e upload de planilha.
5. Rodar os dois apps lado a lado alguns dias antes de desligar o Apps Script.

## Ambiente
- Computador de trabalho do Mateus, sem permissão de instalar programas. Node.js portátil em `C:\Users\moes\Downloads\node-v26.15.0-win-x64\node-v26.15.0-win-x64`. A cada terminal novo (Command Prompt): `set PATH=<essa pasta>;%PATH%`. Se alguma biblioteca reclamar do Node 26, trocar por LTS.
- Git e VS Code já instalados. Contas: GitHub, Supabase (plano gratuito) e Vercel.
- **Publicado na Vercel desde 2026-12-10**: cada push no `main` vai direto para produção. Por isso, push continua precisando de autorização, e migrations novas devem ser rodadas no Supabase antes do push que depende delas.
- O Git deste computador tem a credencial da conta do trabalho; o `origin` usa `https://mateusltp@github.com/...` para o push sair pela conta pessoal.

## Regras de trabalho
- **Segredos** (chave do Gemini, chaves do Supabase) só em `.env.local` e nas variáveis da Vercel. Nunca no código, nunca no chat. `.env*` no `.gitignore`.
- A chave do Gemini fica só no servidor. Modelo atual: `gemini-flash-lite-latest` (o `gemini-flash-latest` deu muita fila).
- Nunca publique, faça deploy, apague dados ou rode comandos destrutivos sem pedir antes.
- Antes de gravar no banco algo vindo de IA ou de upload, mostre uma prévia e peça confirmação.
- Teste localmente (`npm run dev`) antes de pedir para publicar.
