import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { chromium, request } from "@playwright/test";

const baseURL = process.env.TEST_BASE_URL || "http://127.0.0.1:3000";
const api = await request.newContext({ baseURL });
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, acceptDownloads: true });
const page = await context.newPage();
const created = [];
const artifacts = ".test-artifacts";
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));
await mkdir(artifacts, { recursive: true });

async function json(response) {
  const payload = await response.json();
  assert.equal(response.ok(), true, `HTTP ${response.status()}: ${JSON.stringify(payload)}`);
  return payload;
}
const briefing = {
  purpose: "projeto", segment: "Teste", cameras: 0, doors: 0, fenceMeters: 0,
  monitoring: false, alarm: false, intercom: false, network: false, maintenance: false,
  notes: "Validação temporária", priority: "tecnica", miscPct: 0, infraPct: 0, marginPct: 0,
};
const fixture = {
  type: "completa", clientName: "VALIDAÇÃO TEMPORÁRIA · PROPOSTA", contact: "Equipe de teste",
  clientEmail: "", site: "Ambiente local de validação", validityDays: 15, discountPct: 7,
  items: [{ id: "equipment", kind: "equipamento", desc: "Sistema de segurança IP", spec: "Equipamento de teste", unit: "un", qty: 1, price: 4027.2 }],
  sections: [
    { id: "valor", title: "Investimento", body: "Valores finais e condições comerciais para conferência.", kind: "totals", enabled: true },
    { id: "items", title: "Equipamentos", body: "", kind: "items", enabled: true },
    { id: "matrix", title: "Matriz de responsabilidade", body: "Frentes de trabalho acordadas.", kind: "table", enabled: true,
      rows: [
        { label: "Projeto executivo", cipriano: "Responsável", client: "Aprovação" },
        { label: "RESPONSABILIDADE EXCLUÍDA NO TESTE", cipriano: "Não contratado", client: "Responsável" },
        { label: "Testes de entrega", cipriano: "Executa", client: "Acompanha" },
      ] },
    { id: "aceite", title: "Aceite", body: "Documento de teste sem validade comercial.", enabled: true },
  ],
  paymentTerms: "40% na assinatura e 60% na entrega técnica (ou 3x no cartão corporativo)",
  deliveryTime: "15 dias úteis", warranty: "Conforme proposta", artIncluded: false, briefing,
};
try {
  const { proposal } = await json(await api.post("/api/proposals", { data: { type: "completa", draft: fixture } }));
  created.push(proposal.id);
  await page.goto(`${baseURL}/propostas/${proposal.id}`);
  await page.locator(".cip-financial").waitFor();
  await page.evaluate(() => document.fonts.ready);
  const financial = page.locator(".cip-financial");
  const values = await financial.innerText();
  assert.match(values, /3\.745,30/);
  assert.match(values, /4\.027,20/);
  assert.match(values, /281,90/);
  assert.match(values, /1\.248,43/);
  assert.equal(await financial.locator("input[type=number]").inputValue(), "3");
  assert.equal(await financial.locator(".cip-financial-line > strong").first().evaluate((el) => getComputedStyle(el).color), "rgb(255, 255, 255)");
  await financial.screenshot({ path: `${artifacts}/financial-card.png` });
  console.log("PASS: quadro completo, contraste branco e padrão 3x");

  await page.getByRole("button", { name: "Remover linha 2 da matriz", exact: true }).click();
  const matrix = page.locator("#proposal-document table").filter({ has: page.locator(".cip-matrix-actions") });
  assert.equal(await matrix.locator("tbody tr").count(), 2);
  await matrix.locator("tbody tr").first().locator("input").nth(1).fill("Executa conforme projeto");
  const savedResponse = page.waitForResponse((res) => res.url().endsWith(`/api/proposals/${proposal.id}`) && res.request().method() === "PATCH");
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  await json(await savedResponse);
  await page.reload();
  await page.locator(".cip-financial").waitFor();
  assert.equal(await matrix.locator("tbody tr").count(), 2);
  assert.equal(await matrix.locator("tbody tr").first().locator("input").nth(1).inputValue(), "Executa conforme projeto");
  console.log("PASS: linha excluída/edição da matriz persistem após recarregar");

  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 30000 }),
    page.getByRole("button", { name: "Baixar PDF", exact: true }).first().click({ timeout: 15000 }),
  ]);
  const pdfPath = `${artifacts}/financial-proposal.pdf`;
  await download.saveAs(pdfPath);
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await readFile(pdfPath)), verbosity: 0 }).promise;
  let pdfText = "";
  for (let p = 1; p <= pdf.numPages; p++) pdfText += (await (await pdf.getPage(p)).getTextContent()).items.map((i) => i.str).join(" ") + " ";
  for (const value of ["3.745,30", "4.027,20", "281,90", "1.248,43", "TOTAL À VISTA / 1X"]) assert.ok(pdfText.includes(value), `PDF contém ${value}`);
  assert.ok(!pdfText.includes("RESPONSABILIDADE EXCLUÍDA NO TESTE"));
  assert.ok(pdfText.includes("Executa conforme projeto"));
  console.log(`PASS: PDF de ${pdf.numPages} páginas com valores e matriz corretos`);

  await financial.locator("input[type=number]").fill("60");
  const save60 = page.waitForResponse((res) => res.url().endsWith(`/api/proposals/${proposal.id}`) && res.request().method() === "PATCH");
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  await json(await save60);
  const p60 = await json(await api.get(`/api/proposals/${proposal.id}`));
  assert.equal(p60.proposal.briefing.valueBlock.installments, 60);
  console.log("PASS: parcelamento permanece editável até 60x");

  await page.getByRole("button", { name: "Catálogo", exact: true }).click();
  const modal = page.getByRole("dialog");
  await modal.waitFor();
  const active = (await json(await api.get("/api/catalog"))).items.filter((p) => p.active !== false);
  assert.ok(active.length >= 2, "Catálogo local tem dois itens para testar");
  const search = modal.getByRole("textbox", { name: "Buscar no catálogo" });
  await search.fill(active[0].description);
  await modal.getByRole("button", { name: `Selecionar ${active[0].description}`, exact: true }).click();
  await modal.getByRole("spinbutton", { name: `Quantidade de ${active[0].description}`, exact: true }).fill("2");
  await search.fill(active[1].description);
  await modal.getByRole("button", { name: `Selecionar ${active[1].description}`, exact: true }).click();
  await search.fill("");
  await modal.screenshot({ path: `${artifacts}/catalog-modal.png` });
  await modal.getByRole("button", { name: "Incluir 2 itens na proposta", exact: true }).click();
  await modal.waitFor({ state: "detached" });
  const addResponse = page.waitForResponse((res) => res.url().endsWith(`/api/proposals/${proposal.id}`) && res.request().method() === "PATCH");
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  const added = await json(await addResponse);
  assert.equal(added.proposal.items.filter((i) => i.catalogId === active[0].id)[0].qty, 2);
  assert.equal(added.proposal.items.filter((i) => i.catalogId === active[1].id).length, 1);
  console.log("PASS: seleção entre filtros e inclusão de 2 produtos em lote");

  await page.goto(`${baseURL}/propostas/nova`);
  await page.getByRole("button", { name: "Abrir catálogo completo", exact: true }).click();
  await page.getByRole("dialog").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
  console.log("PASS: catálogo também abre no wizard e fecha com Escape");

  // Margem legada é convertida sem perda de valor e sem aparecer na proposta/PDF.
  const legacy = { ...fixture, clientName: "VALIDAÇÃO TEMPORÁRIA · MARGEM", discountPct: 0, briefing: { ...briefing, marginPct: 5 },
    items: [fixture.items[0], { id: "old-margin", kind: "equipamento", desc: "Margem de segurança e contingência técnica", spec: "5% sobre equipamentos", unit: "vb", qty: 1, price: 201.36, auto: "indirect" }],
  };
  const marginCreated = await json(await api.post("/api/proposals", { data: { type: "completa", draft: legacy } }));
  created.push(marginCreated.proposal.id);
  assert.equal(marginCreated.proposal.totalCents, 422856);
  assert.equal(marginCreated.proposal.items.length, 1);
  await page.goto(`${baseURL}/propostas/${marginCreated.proposal.id}`);
  await page.locator(".cip-financial").waitFor();
  const publicValues = await page.locator("#proposal-document").evaluate((el) => [...el.querySelectorAll("input,textarea")].map((node) => node.value).join(" ") + el.innerText);
  assert.ok(!/margem de segurança|reserva técnica/i.test(publicValues));
  const [marginDownload] = await Promise.all([
    page.waitForEvent("download", { timeout: 30000 }),
    page.getByRole("button", { name: "Baixar PDF", exact: true }).first().click({ timeout: 15000 }),
  ]);
  await marginDownload.saveAs(`${artifacts}/margin-proposal.pdf`);
  const mpdf = await pdfjs.getDocument({ data: new Uint8Array(await readFile(`${artifacts}/margin-proposal.pdf`)), verbosity: 0 }).promise;
  let marginText = "";
  for (let p = 1; p <= mpdf.numPages; p++) marginText += (await (await mpdf.getPage(p)).getTextContent()).items.map((i) => i.str).join(" ");
  assert.ok(!/margem de segurança|reserva técnica/i.test(marginText));
  assert.ok(marginText.includes("4.228,56"));
  console.log("PASS: margem incluída no valor, ausente na proposta e no PDF");
  assert.deepEqual(pageErrors, [], `Sem erros de JavaScript: ${pageErrors.join(", ")}`);
  console.log("PASS: nenhuma exceção de JavaScript no navegador");
} catch (error) {
  console.error("BROWSER FAILURE:", error);
  console.error("PAGE ERRORS:", pageErrors);
  console.error("ALERTS:", await page.locator('[role="alert"]').allTextContents());
  await page.screenshot({ path: `${artifacts}/failure.png`, fullPage: true });
  throw error;
} finally {
  for (const id of created) {
    const response = await api.delete(`/api/proposals/${id}`);
    console.log(`Limpeza proposta temporária ${id}: ${response.status()}`);
  }
  await browser.close();
  await api.dispose();
}
