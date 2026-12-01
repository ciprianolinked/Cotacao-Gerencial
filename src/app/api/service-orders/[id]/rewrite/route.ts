import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { serviceOrders } from "@/db/schema";
import { ensureSchema } from "@/lib/db-migrations";
import { maybePolishWithLLM } from "@/lib/ai";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const MARK = "@@@BLOCO@@@";

const PARTS = [
  { key: "description", label: "SOLICITAÇÃO", hint: "descreva a solicitação, o defeito informado pelo cliente ou a necessidade de serviço, mantendo todos os fatos, datas e valores." },
  { key: "diagnosis", label: "DIAGNÓSTICO TÉCNICO", hint: "descreva o que foi identificado em campo, com o mesmo detalhe técnico que você escreveu." },
  { key: "solution", label: "SOLUÇÃO EXECUTADA / PROPOSTA", hint: "descreva o serviço executado e/ou a solução proposta, mantendo peças, quantidades e procedimentos." },
  { key: "notes", label: "OBSERVAÇÕES", hint: "redija os combinados e avisos para o cliente com tom formal." },
] as const;

type PartKey = (typeof PARTS)[number]["key"];

/** Reescreve os textos da OS com linguagem formal, preservando TODOS os fatos escritos pelo usuário. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  await ensureSchema();
  const { id } = await params;
  const [os] = await db.select().from(serviceOrders).where(eq(serviceOrders.id, id)).limit(1);
  if (!os) return NextResponse.json({ error: "OS não encontrada." }, { status: 404 });

  const source: [PartKey, string][] = [
    ["description", os.description],
    ["diagnosis", os.diagnosis],
    ["solution", os.solution],
    ["notes", os.notes],
  ];
  const originals: Record<PartKey, string> = {
    description: String(os.description ?? "").trim(),
    diagnosis: String(os.diagnosis ?? "").trim(),
    solution: String(os.solution ?? "").trim(),
    notes: String(os.notes ?? "").trim(),
  };
  const relevant = source.filter(([, text]) => String(text ?? "").trim().length >= 8);
  if (!relevant.length) {
    return NextResponse.json({ error: "Escreva pelo menos a solicitação ou o diagnóstico antes de reescrever." }, { status: 400 });
  }

  const sections = relevant
    .map(([key, text]) => {
      const part = PARTS.find((p) => p.key === key)!;
      return `${part.label} (${part.hint}):\n${String(text ?? "").trim()}`;
    })
    .join("\n\n");

  const systemPrompt =
    "Você é um engenheiro de segurança eletrônica redigindo documentos formais de trabalho (ordem de serviço) em português formal e objetivo, no padrão de uma engenharia de serviços técnicos prestados em campo. Reescreva CADA bloco para substituir o texto de origem por um texto formal e profissional, em português, mantendo os mesmos fatos: números, datas, valores, modelos, quantidades, procedimentos, nomes e localidades. O texto de origem pode ser informal ou abreviado: faça a redação adequada (verbos no passado para o já executado, linguagem institucional). NÃO invente nada que não conste no texto de origem. NÃO acrescente itens, NÃO prometa resultados, NÃO promova resultados temporários. Se um bloco precisar ser mantido igual porque já está formal, devolva-o com o mesmo conteúdo. Responda APENAS com JSON puro, sem markdown, sem blocos de código e sem comentários.";

  const prompt = `OS ${os.number} · Cliente ${os.clientName} · Local ${os.site ?? "—"} · Tipo: ${os.kind} · Status: ${os.status}\n\nEscreva um JSON com EXATAMENTE um campo por bloco, use as chaves: description, diagnosis, solution, notes. Escreva os textos EXCLUDINDO o aviso "(vazio)": se o bloco original estiver vazio, use string vazia para ele.\n\n${relevant.map(([key, text]) => `## ${key.toUpperCase()}\n${text}`).join("\n\n")}`;

  const raw = await maybePolishWithLLM({
    system: systemPrompt,
    prompt,
    jsonResponse: true,
  });

  if (!raw) {
    // fallback: marcador do modelo antigo
    const fallback = await maybePolishWithLLM({
      system: systemPrompt,
      prompt: `OS ${os.number} · Cliente ${os.clientName} · Tipo: ${os.kind}\n\n${sections}\n\nReescreva cada bloco formalmente, em português, preservando fatos e números. Separe os blocos com a linha exata ${MARK}, sem títulos.`,
    });
    if (!fallback || !fallback.includes(MARK)) {
      return NextResponse.json(
        { error: "IA generativa indisponível no momento (sem OPENAI_API_KEY no servidor) ou a resposta veio em formato inesperado. O texto atual foi preservado." },
        { status: 503 },
      );
    }
    const parts = fallback.split(MARK).map((p) => p.trim());
    const blocks: Record<PartKey, string> = { description: "", diagnosis: "", solution: "", notes: "" };
    relevant.forEach(([key], index) => {
      const text = parts[index] ?? "";
      if (text) blocks[key] = text;
    });
    return finalize(blocks, originals, relevant);
  }

  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(raw);
  } catch {
    // manchete do modelo sem JSON puro: tenta isolar o primeiro objeto JSON da resposta
    const match = raw.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        parsed = JSON.parse(match[0]);
      } catch {
        parsed = {};
      }
    }
  }
  const blocks: Record<PartKey, string> = { description: "", diagnosis: "", solution: "", notes: "" };
  for (const part of PARTS) {
    const value = parsed[part.key];
    if (typeof value === "string" && value.trim().length >= 8) blocks[part.key] = value.trim();
    else if (value !== undefined) blocks[part.key] = String(value ?? "").trim();
  }
  // Se JSON falhou/veio vazio, devolve mensagem clara em vez de sobrescrever com lixo
  const hasAny = (Object.keys(blocks) as PartKey[]).some((key) => blocks[key]);
  if (!hasAny) {
    return NextResponse.json(
      { error: "A IA não retornou blocos de texto utilizáveis. O texto atual foi preservado." },
      { status: 503 },
    );
  }
  return finalize(blocks, originals, relevant);
}

function finalize(blocks: Record<PartKey, string>, originals: Record<PartKey, string>, relevant: [PartKey, string][]) {
  const text: Record<PartKey, string> = { ...originals };
  const changed: PartKey[] = [];
  for (const [key] of relevant) {
    const rewritten = (blocks[key] ?? "").trim();
    // Só aplica se a IA realmente produziu um texto diferente e coerente.
    if (rewritten.length >= 8 && rewritten !== originals[key]) {
      text[key] = rewritten;
      changed.push(key);
    }
  }
  return NextResponse.json({
    blocks: text,
    changed,
    unchanged: relevant.map(([k]) => k).filter((k) => !changed.includes(k)),
    source: "llm",
    message:
      changed.length === 0
        ? "A IA entendeu que seu texto já está formal: nada foi alterado."
        : `Reescrito por IA: ${changed.map((k) => PARTS.find((p) => p.key === k)?.label.toLowerCase()).join(", ")}. Revise e salve.`,
  });
}
