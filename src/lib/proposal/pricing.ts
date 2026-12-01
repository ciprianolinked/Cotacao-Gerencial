import type { ProposalItem, ProposalSection } from "@/lib/proposal/types";

const norm = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const safe = (value: unknown) => Math.max(0, Number.isFinite(Number(value)) ? Number(value) : 0);
export const moneyCents = (value: number) => Math.round((value + Number.EPSILON) * 100);
export const lineTotalCents = (item: Pick<ProposalItem, "price" | "qty">) => moneyCents(safe(item.price) * safe(item.qty));

/** Reconhece inclusive linhas da versão antiga, sem metadados. */
export function isSafetyLine(item: ProposalItem): boolean {
  return item.pricingRole === "safety" || /^(margem de seguranca|reserva tecnica|contingencia tecnica)/.test(norm(item.desc));
}
export function isIndirectLine(item: ProposalItem): boolean {
  return item.auto === "indirect" || isSafetyLine(item) || item.pricingRole === "misc" || item.pricingRole === "infrastructure" || /^(miscelaneas|infraestrutura seca)/.test(norm(item.desc));
}
export function baseUnitPrice(item: ProposalItem): number {
  return safe(item.internalPricing?.basePrice ?? item.price);
}
export function withoutSafety(items: ProposalItem[]): ProposalItem[] {
  return items.filter((item) => !isSafetyLine(item)).map((item) => {
    const { internalPricing, ...rest } = item;
    return internalPricing ? { ...rest, price: baseUnitPrice(item) } : rest;
  });
}
export function equipmentBaseCents(items: ProposalItem[]): number {
  return items.filter((item) => item.kind === "equipamento" && !isIndirectLine(item))
    .reduce((sum, item) => sum + moneyCents(baseUnitPrice(item) * safe(item.qty)), 0);
}
export function safetyAmountCents(items: ProposalItem[]): number {
  return items.reduce((sum, item) => sum + (isSafetyLine(item) ? lineTotalCents(item) : safe(item.internalPricing?.safetyCents)), 0);
}
export function safetyPercent(items: ProposalItem[], briefing?: unknown): number {
  const b = (briefing && typeof briefing === "object" ? briefing : {}) as { marginPct?: number };
  if (typeof b.marginPct === "number" && Number.isFinite(b.marginPct)) return Math.min(100, safe(b.marginPct));
  const legacy = items.find(isSafetyLine);
  const specPercent = legacy?.spec.match(/(\d+(?:[.,]\d+)?)\s*%/);
  if (specPercent) return Math.min(100, Number(specPercent[1].replace(",", ".")));
  const base = equipmentBaseCents(items);
  return base ? Math.min(100, safetyAmountCents(items) / base * 100) : 0;
}

/**
 * Distribui a reserva em centavos pelo peso de cada equipamento.
 * Usa maiores restos para preservar exatamente o total (inclusive documentos antigos).
 * Nunca adiciona uma linha de custo ao documento. A base é guardada internamente,
 * portanto aplicar/recalcular duas vezes não aplica margem sobre margem.
 */
function distribute(items: ProposalItem[], amountCents: number, percent: number): ProposalItem[] {
  const base = withoutSafety(items);
  const amount = Math.round(safe(amountCents));
  if (!amount) return base;
  let eligible = base.map((item, index) => ({ item, index, cents: lineTotalCents(item) }))
    .filter(({ item, cents }) => item.kind === "equipamento" && !isIndirectLine(item) && cents > 0);
  // Compatibilidade: uma reserva antiga sem equipamentos pode ser incorporada ao serviço existente.
  if (!eligible.length) eligible = base.map((item, index) => ({ item, index, cents: lineTotalCents(item) })).filter((row) => row.cents > 0);
  if (!eligible.length) throw new Error("Inclua um equipamento ou serviço com valor para incorporar a margem de segurança.");
  const weight = eligible.reduce((sum, row) => sum + row.cents, 0);
  const shares = eligible.map((row) => ({ ...row, allocation: Math.floor(amount * row.cents / weight), remainder: amount * row.cents / weight % 1 }));
  let remaining = amount - shares.reduce((sum, row) => sum + row.allocation, 0);
  const order = [...shares].sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const row of order) {
    if (remaining-- <= 0) break;
    row.allocation += 1;
  }
  const map = new Map(shares.map((row) => [row.index, row]));
  return base.map((item, index) => {
    const row = map.get(index);
    if (!row) return item;
    return {
      ...item,
      // Precisão unitária extra só quando necessária; a linha e o total sempre são centavos.
      price: Number(((row.cents + row.allocation) / (item.qty * 100)).toFixed(8)),
      internalPricing: { basePrice: item.price, safetyCents: row.allocation, quantity: item.qty, percent, basisCents: equipmentBaseCents(base) },
    };
  });
}

export function applySafetyMargin(items: ProposalItem[], percent: number): ProposalItem[] {
  const base = withoutSafety(items);
  const rate = Math.min(100, safe(percent));
  const amount = Math.round(equipmentBaseCents(base) * rate / 100);
  return distribute(base, amount, rate);
}

/** Migra uma linha antiga SEM mudar o total acordado e SEM modificar o banco só por abrir. */
export function normalizeSafetyPricing(items: ProposalItem[], briefing?: unknown): ProposalItem[] {
  const legacy = items.filter(isSafetyLine);
  if (!legacy.length) return items;
  const amount = safetyAmountCents(items);
  return distribute(items, amount, safetyPercent(items, briefing));
}

/** Recalcula apenas em propostas com margem explicitamente ativada. */
export function recalculateSafetyPricing(items: ProposalItem[], briefing?: unknown): ProposalItem[] {
  const b = (briefing && typeof briefing === "object" ? briefing : {}) as { purpose?: string; safetyMarginEnabled?: boolean };
  if (b.purpose === "manutencao_mensal") return withoutSafety(items);
  if (items.some(isSafetyLine)) return normalizeSafetyPricing(items, briefing);
  if (!b.safetyMarginEnabled && !items.some((item) => item.internalPricing)) return items;
  const rate = safetyPercent(items, briefing);
  const basis = equipmentBaseCents(items);
  const eligible = items.filter((item) => item.kind === "equipamento" && !isIndirectLine(item) && item.qty > 0 && baseUnitPrice(item) > 0);
  // Texto, rótulos e desconto não alteram a margem acordada. Só itens/base/percentual mudados a recalculam.
  if (eligible.length && eligible.every((item) => {
    const meta = item.internalPricing;
    return meta && meta.quantity === item.qty && meta.percent === rate && meta.basisCents === basis &&
      lineTotalCents(item) === moneyCents(meta.basePrice * item.qty) + meta.safetyCents;
  })) return items;
  return applySafetyMargin(items, rate);
}

/** Preço unitário público. Casas adicionais evitam divergência de centavos no rateio. */
export function formatUnitPrice(price: number): string {
  const extra = Math.abs(price - Math.round(price * 100) / 100) > 0.00000001;
  return price.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: extra ? 6 : 2 });
}

/** Notas de custo antigas não devem vazar para parágrafos, tabelas ou memoriais. */
export function clientSections(sections: ProposalSection[]): ProposalSection[] {
  const internal = (text: string) => /margem de seguranca|reserva tecnica para adequacoes|contingencia tecnica/.test(norm(text));
  return sections.filter((section) => !internal(section.title)).map((section) => ({
    ...section,
    body: section.body.split(/\r?\n/).filter((line) => !internal(line)).join("\n"),
    ...(section.rows ? { rows: section.rows.filter((row) => !internal(row.label)) } : {}),
  }));
}
