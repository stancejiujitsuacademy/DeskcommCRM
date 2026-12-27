import { afterEach, describe, expect, it, vi } from "vitest";

import { confirmouOTelefone } from "./confirmacao-do-telefone";
import type { MensagemDaConversa } from "./trava-de-dados";

const conversa = (...respostas: string[]): MensagemDaConversa[] => [
  { direction: "outbound", texto: "Is this the best number to send your confirmation to?" },
  ...respostas.map((texto) => ({ direction: "inbound", texto })),
];
const jev = (noul: number) =>
  vi.fn(async (_url: unknown, _init?: RequestInit) =>
    new Response(JSON.stringify({ answers: { aceitou: { type: "noul", noul } } }), { status: 200 }),
  );
const ligado = () => vi.stubEnv("TRAVA_DADOS_JEV_CHAVE", "chave-de-teste");
afterEach(() => vi.unstubAllEnvs());

describe("confirmação do telefone", () => {
  it.each(["No, don't use this one", "Not sure, use another one", "sim, mas não neste número"])(
    "sem Jev, a negativa não confirma: %s",
    async (t) => expect(await confirmouOTelefone(conversa(t))).toBe(false),
  );
  it("sem Jev, o sim de sempre continua valendo", async () => {
    expect(await confirmouOTelefone(conversa("Yes this is my number"))).toBe(true);
  });
  it.each([[0.98, true], [0.62, false], [0.05, false]])("com Jev em %s", async (noul, esperado) => {
    ligado();
    expect(await confirmouOTelefone(conversa("👍"), { fetchImpl: jev(noul) as never })).toBe(esperado);
  });
  it("não manda e-mail nem data ao fornecedor", async () => {
    ligado();
    const f = jev(0.9);
    await confirmouOTelefone(conversa("Ana, 10/03/2019, ana@x.com, ok"), { fetchImpl: f as never });
    const corpo = String(f.mock.calls[0]![1]!.body);
    expect(corpo).not.toMatch(/ana@x\.com|2019/);
  });
  it("Jev fora do ar: só um sim sozinho", async () => {
    ligado();
    const caiu = vi.fn(async () => new Response("", { status: 503 })) as never;
    expect(await confirmouOTelefone(conversa("Yes"), { fetchImpl: caiu })).toBe(true);
    expect(await confirmouOTelefone(conversa("that works"), { fetchImpl: caiu })).toBe(false);
  });
});
