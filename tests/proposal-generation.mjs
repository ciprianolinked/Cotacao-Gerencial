import assert from "node:assert/strict";
const base = process.env.TEST_BASE_URL || "http://127.0.0.1:3000";
const briefing = {
  purpose: "projeto", segment: "Escritório", cameras: 0, doors: 0, fenceMeters: 0,
  monitoring: false, network: false, alarm: false, intercom: false, maintenance: false,
  priority: "tecnica", notes: "Validação sem gravação", miscPct: 8, infraPct: 10, marginPct: 5, laborValue: 300,
};
const customItems = [{ id: "catalog-qa", kind: "equipamento", desc: "Equipamento selecionado", spec: "PoE", unit: "un", qty: 3, price: 1000 }];
for (const type of ["simples", "completa", "produtos_servicos"]) {
  const response = await fetch(`${base}/api/generate`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type, clientName: "Validação de cálculo", artIncluded: false, customItems, briefing }),
  });
  const data = await response.json();
  assert.ok(response.ok, JSON.stringify(data));
  assert.equal(data.draft.briefing.valueBlock.installments, 3);
  assert.equal(data.totals.installments, 3);
  const items = data.draft.items;
  assert.equal(items.some((i) => /margem de segurança/i.test(i.desc)), false);
  const included = items.find((i) => i.desc === customItems[0].desc);
  assert.equal(included.qty, 3);
  assert.equal(included.price, 1050);
  assert.equal(items.reduce((sum, i) => sum + (i.internalPricing?.safetyCents ?? 0), 0), 15000);
  assert.equal(items.filter((i) => i.pricingRole === "misc").length, 1);
  assert.equal(items.filter((i) => i.pricingRole === "infrastructure").length, 1);
  assert.equal(items.reduce((sum, i) => sum + Math.round(i.price * i.qty * 100), 0), data.totals.subtotalCents);
  console.log(`PASS: geração ${type} · catálogo + margem interna única + padrão 3x`);
}
const plan = { preventive: true, corrective: true, visitsPerMonth: 1, correctiveVisitsPerMonth: 1,
  responseHours: 24, serviceHours: "Dias úteis", coveredEquipment: "CFTV existente", partsCoverage: "Orçadas à parte",
  monthlyPrice: 2500, termMonths: 12, dueDay: 10, startDate: "", indexName: "IPCA" };
const response = await fetch(`${base}/api/generate`, { method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ type: "completa", clientName: "Validação de manutenção", briefing: { ...briefing, purpose: "manutencao_mensal", maintenancePlan: plan } }),
});
const data = await response.json();
assert.ok(response.ok, JSON.stringify(data));
assert.equal(data.draft.items.some((i) => i.internalPricing || /margem de segurança/i.test(i.desc)), false);
assert.equal(data.totals.totalCents, 3000000);
console.log("PASS: manutenção mensal sem adicionais/margem de projeto");
