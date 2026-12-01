"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Package, Plus, RefreshCw, Search, ShoppingCart, X } from "lucide-react";
import { brl } from "@/lib/brand";
import type { ProposalItem } from "@/lib/proposal/types";
import "./catalog-modal.css";

export type CatalogProduct = {
  id: string; kind: string; category: string; description: string;
  spec: string | null; unit: string; priceCents: number; active?: boolean;
};
export type CatalogSelection = { product: CatalogProduct; qty: number };

export function catalogSelectionItems(selection: CatalogSelection[]): ProposalItem[] {
  return selection.map(({ product, qty }) => ({
    id: `catalog-${crypto.randomUUID()}`, catalogId: product.id,
    kind: product.kind === "servico" ? "servico" : "equipamento",
    desc: product.description, spec: product.spec ?? "", unit: product.unit,
    qty, price: product.priceCents / 100, scope: product.category,
  }));
}
const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const PAGE_SIZE = 30;

/** Modal nativo: foco contido, Escape, retorno ao acionador e seleção preservada ao filtrar. */
export function CatalogModal({ products, onAdd, onClose, onRefresh, refreshing = false, failed = false }: {
  products: CatalogProduct[];
  onAdd: (items: CatalogSelection[]) => void;
  onClose: () => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  failed?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [kind, setKind] = useState("");
  const [page, setPage] = useState(0);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const active = useMemo(() => products.filter((p) => p.active !== false), [products]);
  const categories = useMemo(() => [...new Set(active.map((p) => p.category))].sort((a, b) => a.localeCompare(b, "pt-BR")), [active]);
  const filtered = active.filter((p) => (!category || p.category === category) && (!kind || p.kind === kind) && normalize(`${p.description} ${p.spec ?? ""} ${p.category}`).includes(normalize(query.trim())));
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages - 1);
  const visible = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const selected = active.filter((p) => quantities[p.id] > 0).map((product) => ({ product, qty: quantities[product.id] }));
  const totalCents = selected.reduce((sum, row) => sum + Math.round(row.product.priceCents * row.qty), 0);

  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    element?.showModal();
    return () => {
      element?.close();
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, []);

  const toggle = (id: string) => setQuantities((prev) => {
    const next = { ...prev };
    if (next[id]) delete next[id]; else next[id] = 1;
    return next;
  });

  if (typeof document === "undefined") return null;
  return createPortal(
    <dialog ref={dialog} className="catalog-dialog no-print" aria-labelledby={titleId}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return;
        const rect = e.currentTarget.getBoundingClientRect();
        if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) onClose();
      }}>
      <header className="catalog-dialog-header">
        <div className="catalog-dialog-symbol"><Package size={23} /></div>
        <div className="catalog-dialog-heading">
          <div className="label-mono text-signal">Catálogo técnico · {active.length} itens disponíveis</div>
          <h2 id={titleId}>Produtos e serviços</h2>
          <p>Confira especificações e preços. Selecione os itens e ajuste as quantidades antes de incluir.</p>
        </div>
        <button type="button" className="catalog-dialog-close" onClick={onClose} aria-label="Fechar catálogo"><X size={20} /></button>
      </header>
      <div className="catalog-dialog-filters">
        <label className="catalog-dialog-search"><Search size={17} />
          <input autoFocus aria-label="Buscar no catálogo" value={query} placeholder="Buscar descrição, especificação ou categoria…" onChange={(e) => { setQuery(e.target.value); setPage(0); }} />
        </label>
        <select className="field" aria-label="Categoria do catálogo" value={category} onChange={(e) => { setCategory(e.target.value); setPage(0); }}>
          <option value="">Todas as categorias</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select className="field" aria-label="Tipo do item" value={kind} onChange={(e) => { setKind(e.target.value); setPage(0); }}>
          <option value="">Todos os tipos</option><option value="equipamento">Equipamentos</option><option value="servico">Serviços</option>
        </select>
        {onRefresh ? <button type="button" className="btn" title="Atualizar catálogo" aria-label="Atualizar catálogo" onClick={onRefresh} disabled={refreshing}><RefreshCw size={16} className={refreshing ? "animate-spin" : ""} /></button> : null}
      </div>
      {failed ? <p role="alert" className="catalog-dialog-warning">Não foi possível atualizar. Exibindo o último catálogo carregado; tente novamente.</p> : null}
      <div className="catalog-dialog-results"><span>{filtered.length} {filtered.length === 1 ? "resultado" : "resultados"}</span><span>Preços de venda do catálogo · editáveis na proposta</span></div>
      <div className="catalog-dialog-table scroll-thin">
        <table>
          <thead><tr><th className="catalog-check-col">Incluir</th><th>Produto / serviço</th><th>Unitário</th><th>Quantidade</th><th className="catalog-right">Subtotal</th></tr></thead>
          <tbody>{visible.map((product) => {
            const qty = quantities[product.id];
            const checked = Boolean(qty);
            return <tr key={product.id} data-selected={checked}>
              <td><button type="button" className="catalog-check" aria-label={`Selecionar ${product.description}`} aria-pressed={checked} onClick={() => toggle(product.id)}>{checked ? <Check size={16} /> : <Plus size={16} />}</button></td>
              <td className="catalog-description"><div className="catalog-category">{product.category} <span>· {product.kind === "servico" ? "Serviço" : "Equipamento"}</span></div><strong>{product.description}</strong>{product.spec ? <p>{product.spec}</p> : null}</td>
              <td className="catalog-unit"><strong>{brl(product.priceCents / 100)}</strong><small>por {product.unit}</small>{product.priceCents === 0 ? <small className="catalog-zero">Informar preço</small> : null}</td>
              <td><div className="catalog-quantity"><input type="number" aria-label={`Quantidade de ${product.description}`} min={0.001} max={100000} step="any" value={qty ?? 1}
                onChange={(e) => { const n = Number(e.target.value); setQuantities((prev) => ({ ...prev, [product.id]: Number.isFinite(n) ? Math.max(0, Math.min(100000, n)) : 0 })); }} /><span>{product.unit}</span></div></td>
              <td className="catalog-right catalog-subtotal">{checked ? brl(Math.round(product.priceCents * qty) / 100) : "—"}</td>
            </tr>;
          })}</tbody>
        </table>
        {!visible.length ? <div className="catalog-dialog-empty"><Package size={34} /><h3>Nenhum item encontrado</h3><p>{active.length ? "Tente outro termo ou remova os filtros." : "Cadastre produtos na página Catálogo ou atualize a lista."}</p></div> : null}
      </div>
      <div className="catalog-dialog-pagination"><span>Página {currentPage + 1} de {pages}</span><div><button type="button" className="btn" disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>Anterior</button><button type="button" className="btn" disabled={currentPage >= pages - 1} onClick={() => setPage(currentPage + 1)}>Próxima</button></div></div>
      <footer className="catalog-dialog-footer">
        <div className="catalog-dialog-selection"><ShoppingCart size={19} /><div><strong>{selected.length} {selected.length === 1 ? "item selecionado" : "itens selecionados"}</strong><span>Total do catálogo: <b>{brl(totalCents / 100)}</b></span></div></div>
        <div className="catalog-dialog-actions"><button type="button" className="btn" onClick={() => setQuantities({})} disabled={!selected.length}>Limpar seleção</button><button type="button" className="btn btn-primary" disabled={!selected.length} onClick={() => { onAdd(selected); onClose(); }}><Plus size={16} /> Incluir {selected.length || ""} {selected.length === 1 ? "item" : "itens"} na proposta</button></div>
      </footer>
    </dialog>, document.body,
  );
}
