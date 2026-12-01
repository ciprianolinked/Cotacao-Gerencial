# Propostas: financeiro, matriz e catálogo

## Quadro do cliente

- Investimento total líquido em destaque, com observação do desconto aplicado.
- Resumo separado: subtotal, desconto com percentual e valor, total à vista/1x.
- Parcelamento padrão de 3x, editável de 1 a 60. Propostas com parcelas explicitamente definidas preservam o valor salvo.
- A mesma origem de dados alimenta tela, impressão e PDF. Valores em reais usam centavos no cálculo e arredondamento do total por linha.

## Margem de segurança (interna)

A margem não é uma linha de equipamento ou de serviço para o cliente. É incorporada proporcionalmente aos preços dos equipamentos. O editor mantém internamente a base, a parcela de margem e a base de rateio por item, permitindo recalcular sem aplicar margem sobre margem.

Linhas antigas chamadas “Margem de segurança…” são incorporadas preservando o total em centavos ao abrir/exportar. A transformação é persistida ao salvar a proposta; não há atualização em lote de propostas antigas. Alterar apenas textos, rótulos ou desconto não recalcula a reserva antiga. Alterar a base de equipamentos ou aplicar um percentual novo recalcula a composição.

Preços unitários podem exibir casas decimais adicionais quando o rateio não é divisível pela quantidade. Totais de linha e da proposta permanecem em centavos. Nenhum detalhe da composição interna é renderizado no documento ou no PDF.

## Matriz de responsabilidade

No documento e em Documento → Blocos → Matriz: editar cabeçalhos/células, adicionar, excluir e reordenar linhas. As alterações usam o mesmo estado do editor e ficam salvas na proposta e suas revisões. Matriz vazia não volta ao padrão automaticamente. Controles de edição não são impressos.

## Catálogo em popup

Acessível no wizard e no editor (botão Catálogo no cabeçalho ou Abrir catálogo completo em Itens & valores). Busca sem acentos, categoria, tipo, seleção múltipla, quantidades fracionárias, subtotal e paginação. A seleção persiste ao filtrar. Fechar ou Escape cancela sem incluir. Atualizar catálogo relê a API sem apagar a seleção. Preço zero é sinalizado, nunca inventado.

## Validação

- Unitários: `npx tsx --test tests/proposal-pricing.test.ts`
- APIs de geração, sem gravar: `node tests/proposal-generation.mjs`
- Navegador/PDF: `node tests/proposal-browser.mjs` (servidor de teste em localhost:3000; requer Chromium do Playwright). O teste cria apenas propostas temporárias e as remove no bloco finally. Capturas ficam em `.test-artifacts/`, fora do pacote de publicação.

Estas alterações usam os campos JSON existentes. Não exigem novas tabelas nem reset do banco.
