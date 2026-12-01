"use client";

import { brl } from "@/lib/brand";
import { InlineArea, InlineNumber, InlineText } from "@/components/ui/Inline";
import type { Totals, ValueBlockConfig } from "@/lib/proposal/types";
import type { ResolvedValueBlock } from "@/lib/proposal/value-block";
import { MAX_INSTALLMENTS } from "@/lib/proposal/value-block";

/** Resumo comercial do cliente: valores calculados, nunca placeholders em branco. */
export function FinancialSummary({ totals, block, discountPct, maintenance = false, monthlyCents = 0, onChange }: {
  totals: Totals;
  block: ResolvedValueBlock;
  discountPct: number;
  maintenance?: boolean;
  monthlyCents?: number;
  onChange?: (patch: Partial<ValueBlockConfig>) => void;
}) {
  const editable = Boolean(onChange);
  const percent = discountPct.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  return (
    <div className="cip-financial" aria-label="Resumo do investimento">
      <div className="cip-financial-main">
        <InlineText className="cip-financial-eyebrow" editable={editable} value={block.primaryLabel} onChange={onChange && ((v) => onChange({ primaryLabel: v }))} />
        <div className="cip-financial-amount">
          {brl((maintenance ? monthlyCents : totals.totalCents) / 100)}
          {maintenance ? <small> / mês</small> : null}
        </div>
        <InlineArea className="cip-financial-note" editable={editable} value={block.primaryNote} onChange={onChange && ((v) => onChange({ primaryNote: v }))}>
          <p>{block.primaryNote}</p>
        </InlineArea>
      </div>
      <div className="cip-financial-breakdown">
        <div className="cip-financial-line">
          <InlineText editable={editable} value={block.subtotalLabel} onChange={onChange && ((v) => onChange({ subtotalLabel: v }))} />
          <strong>{brl(totals.subtotalCents / 100)}</strong>
        </div>
        <div className="cip-financial-line">
          <span className="cip-financial-discount-label">
            <InlineText editable={editable} value={block.discountLabel} onChange={onChange && ((v) => onChange({ discountLabel: v }))} />
            <span>({percent}%)</span>
          </span>
          <strong>− {brl(totals.offCents / 100)}</strong>
        </div>
        <div className="cip-financial-line cip-financial-cash">
          <InlineText editable={editable} value={block.cashLabel} onChange={onChange && ((v) => onChange({ cashLabel: v }))} />
          <strong>{brl(totals.totalCents / 100)}</strong>
        </div>
      </div>
      {!maintenance ? (
        <div className="cip-financial-payment">
          <span className="cip-financial-payment-label">Opção de parcelamento</span>
          <span className="cip-financial-payment-value">
            <InlineNumber editable={editable} value={block.installments} min={1} max={MAX_INSTALLMENTS} suffix="x" onChange={onChange && ((v) => onChange({ installments: Math.round(v) }))} />
            <span>de <strong>{brl(totals.installmentCents / 100)}</strong></span>
            <span className="cip-financial-interest">sem juros</span>
          </span>
        </div>
      ) : null}
    </div>
  );
}
