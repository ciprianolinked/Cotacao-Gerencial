import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { deliveryTerms } from "@/db/schema";
import { ensureSchema } from "@/lib/db-migrations";
import { maybePolishWithLLM } from "@/lib/ai";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

type Context = { params: Promise<{ id: string }> };

const MARK = "@@@BLOCO@@@";

/** Refina a redação do termo com IA sem salvar — o editor aplica e o usuário confirma. */
export async function POST(request: Request, { params }: Context) {
  await ensureSchema();
  const { id } = await params;
  const [row] = await db.select().from(deliveryTerms).where(eq(deliveryTerms.id, id)).limit(1);
  if (!row) return NextResponse.json({ error: "Termo não encontrado." }, { status: 404 });

  const body = (await request.json().catch(() => ({}))) as { fields?: string[] };
  const fields = (Array.isArray(body.fields) ? body.fields : ["intro", "scopeSummary", "tests"]).filter((f) =>
    ["intro", "scopeSummary", "tests", "pendencies", "warranty", "observations"].includes(String(f)),
  ) as ("intro" | "scopeSummary" | "tests" | "pendencies" | "warranty" | "observations")[];
  if (!fields.length) return NextResponse.json({ error: "Nenhum campo para refinar." }, { status: 400 });

  const labels: Record<string, string> = {
    intro: "IDENTIFICAÇÃO",
    scopeSummary: "ESCOPO ENTREGUE",
    tests: "TESTES EXECUTADOS",
    pendencies: "PENDÊNCIAS",
    warranty: "GARANTIA",
    observations: "OBSERVAÇÕES",
  };
  const valid = fields.filter((f) => String(row[f] ?? "").trim().length >= 8);
  if (!valid.length) {
    return NextResponse.json({ error: "Escreva pelo menos um bloco antes de refinar com IA." }, { status: 400 });
  }

  const prompt =
    `Termo ${row.termNumber} · Cliente ${row.clientName} · Local ${row.site ?? "—"}.\n\n` +
    `Reescreva cada bloco em português formal, preservando TODOS os fatos, números, quantidades, modelos, locais e condições exatamente como estão. Explique a redação formal; NÃO invente nada que não conste no texto. Responda APENAS com JSON puro, sem markdown, com EXATAMENTE um campo por bloco:\n\n` +
    `{ "intro":"...","scopeSummary":"...","tests":"...","pendencies":"...","warranty":"...","observations":"..." }\n\n` +
    valid.map((f) => `## ${f}\n${row[f]}`).join("\n\n");

  const polished = await maybePolishWithLLM({
    system:
      "Você é um engenheiro de segurança eletrônica redigindo termos de entrega e comissionamento em português formal e objetivo. Responda APENAS com JSON puro, sem markdown, sem blocos de código e sem comentários. Não use markdown bold/itens; escreva os parágrafos diretamente.",
    prompt,
    jsonResponse: true,
  });
  if (!polished) {
    return NextResponse.json(
      { error: "IA generativa indisponível no momento (sem OPENAI_API_KEY no servidor) ou a resposta veio em formato inesperado. O texto atual foi preservado." },
      { status: 503 },
    );
  }

  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(polished);
  } catch {
    const match = polished.match(/\{[\s\S]*\}/);
    if (match) {
      try { parsed = JSON.parse(match[0]); } catch { parsed = {}; }
    }
  }
  const blocks: Record<string, string> = {};
  for (const f of fields) {
    const v = parsed[f];
    if (typeof v === "string" && v.trim().length >= 8 && v.trim() !== String(row[f] ?? "").trim()) {
      blocks[f] = v.trim();
    }
  }
  return NextResponse.json({ blocks, source: "llm", message: Object.keys(blocks).length ? `Reescrito: ${Object.keys(blocks).join(", ")}.` : "A IA entendeu que seu texto já está formal: nada foi alterado." });
}
