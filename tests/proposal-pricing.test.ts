import assert from "node:assert/strict";
import test from "node:test";
import { calcTotals } from "../src/lib/proposal/catalog";
import { applySafetyMargin, baseUnitPrice, clientSections, equipmentBaseCents, isSafetyLine, lineTotalCents, normalizeSafetyPricing, recalculateSafetyPricing, safetyAmountCents } from "../src/lib/proposal/pricing";
import { DEFAULT_INSTALLMENTS, resolveValueBlock } from "../src/lib/proposal/value-block";
import type { ProposalItem } from "../src/lib/proposal/types";

const item = (overrides: Partial<ProposalItem> = {}): ProposalItem => ({ id: "camera", kind: "equipamento", desc: "Câmera IP", spec: "PoE", unit: "un", qty: 3, price: 1000, ...overrides });

test("exemplo do usuário: subtotal, desconto de 7% e total líquido exatos", () => {
  const totals = calcTotals([item({ qty: 1, price: 4027.2 })], 7);
  assert.equal(totals.subtotalCents, 402720);
  assert.equal(totals.offCents, 28190);
  assert.equal(totals.totalCents, 374530);
  assert.equal(totals.installments, 3);
  assert.equal(totals.installmentCents, 124843);
});

test("3x é o padrão; edição explícita continua de 1 a 60", () => {
  assert.equal(DEFAULT_INSTALLMENTS, 3);
  const base = { maintenance: false, itemCount: 1, discountPct: 7 };
  assert.equal(resolveValueBlock(base).installments, 3);
  assert.equal(resolveValueBlock({ ...base, briefing: { valueBlock: { installments: 60 } } }).installments, 60);
  assert.equal(resolveValueBlock({ ...base, briefing: { valueBlock: { installments: 1 } } }).installments, 1);
  assert.equal(resolveValueBlock({ ...base, briefing: { valueBlock: { installments: 12 } } }).installments, 12);
  assert.match(resolveValueBlock(base).primaryNote, /7%/);
  assert.match(resolveValueBlock(base).primaryNote, /1 item na proposta/);
  assert.equal(resolveValueBlock(base).cashLabel, "Total à vista / 1x");
});

test("margem compõe os preços sem linha pública nem margem sobre margem", () => {
  const base = [item(), item({ id: "work", kind: "servico", qty: 1, price: 500, desc: "Instalação" })];
  const priced = applySafetyMargin(base, 5);
  assert.equal(priced.length, 2);
  assert.equal(priced.some(isSafetyLine), false);
  assert.equal(safetyAmountCents(priced), 15000);
  assert.equal(equipmentBaseCents(priced), 300000);
  assert.equal(priced[0].price, 1050);
  assert.equal(calcTotals(priced, 0).totalCents, 365000);
  assert.deepEqual(applySafetyMargin(priced, 5), priced);
  assert.equal(calcTotals(applySafetyMargin(priced, 10), 0).totalCents, 380000);
  assert.equal(calcTotals(applySafetyMargin(priced, 0), 0).totalCents, 350000);
});

test("inclusão/quantidade de catálogo recalcula uma única vez", () => {
  const priced = applySafetyMargin([item()], 5);
  const next = recalculateSafetyPricing([...priced.map((i) => ({ ...i, qty: 4 })), item({ id: "reader", qty: 1, price: 400 })], { safetyMarginEnabled: true, marginPct: 5 });
  assert.equal(equipmentBaseCents(next), 440000);
  assert.equal(safetyAmountCents(next), 22000);
  assert.equal(calcTotals(next, 0).totalCents, 462000);
});

test("migração da linha antiga preserva cada centavo sem expor margem", () => {
  const legacy = [item({ qty: 3, price: 10.01 }), item({ id: "safety", qty: 1, price: 1, desc: "Margem de segurança e contingência técnica", auto: "indirect" })];
  const expected = calcTotals(legacy, 7);
  const migrated = normalizeSafetyPricing(legacy);
  assert.equal(migrated.length, 1);
  assert.equal(baseUnitPrice(migrated[0]), 10.01);
  assert.equal(lineTotalCents(migrated[0]), 3103);
  assert.deepEqual(calcTotals(migrated, 7), expected);
  assert.deepEqual(normalizeSafetyPricing(migrated), migrated);
});

test("frações de quantidade e muitos itens mantêm soma pública = total", () => {
  const base = Array.from({ length: 35 }, (_, i) => item({ id: String(i), qty: i % 2 ? 2.5 : 3, price: 10.01 + i * 0.05 }));
  const priced = applySafetyMargin(base, 5);
  const total = equipmentBaseCents(base) + Math.round(equipmentBaseCents(base) * .05);
  assert.equal(priced.reduce((sum, i) => sum + lineTotalCents(i), 0), total);
  assert.equal(calcTotals(priced, 0).totalCents, total);
});

test("manutenção e equalização sem margem ativada permanecem intactas", () => {
  const base = [item({ kind: "servico", qty: 12, price: 2500, unit: "mês" })];
  assert.equal(safetyAmountCents(recalculateSafetyPricing(base, { purpose: "manutencao_mensal", marginPct: 5, safetyMarginEnabled: true })), 0);
  assert.deepEqual(recalculateSafetyPricing([item()], { marginPct: 5 }), [item()]);
});

test("matriz vazia não é recriada e notas de margem não vazam ao cliente", () => {
  const sections = clientSections([
    { id: "matriz", title: "Responsabilidades", kind: "table", body: "Conforme acordo", rows: [], enabled: true },
    { id: "scope", title: "Escopo", body: "• Câmera IP\n• Margem de segurança de 5%\n• Mão de obra", enabled: true },
  ]);
  assert.deepEqual(sections[0].rows, []);
  assert.equal(sections[1].body, "• Câmera IP\n• Mão de obra");
});


test("editar texto de legado com margem arredondada não altera o preço acordado", () => {
  const items = [item({ qty: 1, price: 333.33 }), item({ id: "s", qty: 1, price: 17, desc: "Margem de segurança", spec: "5% sobre equipamentos" })];
  const briefing = { marginPct: 5, safetyMarginEnabled: true };
  const migrated = normalizeSafetyPricing(items, briefing);
  assert.equal(calcTotals(migrated, 0).totalCents, 35033);
  assert.deepEqual(recalculateSafetyPricing(migrated, { ...briefing, notes: "Texto editado" }), migrated);
  const modified = migrated.map((i) => ({ ...i, qty: 2 }));
  assert.equal(calcTotals(recalculateSafetyPricing(modified, briefing), 0).totalCents, 69999);
});
