/**
 * O Jev (TypeSafe) lê se o cliente ACEITOU o número, no lugar da regra de texto, que aceitava
 * "No, don't use this one". Desligado por padrão: liga com TRAVA_DADOS_JEV_CHAVE no `.env`.
 *
 * Desvio consciente, só nesta cópia: aqui a resposta do Jev pesa numa trava de marcação.
 * E-mail e números são apagados antes de sair; nomes podem ir junto.
 */
import { allowlistedFetch, buildAllowlist } from "@/lib/agent-engine/edge/egress";
import { baseDaApiDoJev, decidir } from "@/lib/ai/decisao/cliente";
import { logger } from "@/lib/logger";

import { telefoneConfirmado, trocaSobreONumero, type MensagemDaConversa } from "./trava-de-dados";

const PERGUNTA =
  "Did the client accept this same phone number for the booking confirmation? Yes if they agree in any form, " +
  "such as yes, ok, that works or a thumbs up. No if they reject it, are unsure, ask to use another number, " +
  "or never answered about the number.";

const semDadosPessoais = (t: string) => t.replace(/\S+@\S+/g, "[email]").replace(/\d+/g, "[n]");

export async function confirmouOTelefone(
  mensagens: MensagemDaConversa[],
  deps: { fetchImpl?: typeof fetch } = {},
): Promise<boolean> {
  const chave = process.env.TRAVA_DADOS_JEV_CHAVE?.trim();
  if (!chave) return telefoneConfirmado(mensagens);
  const troca = trocaSobreONumero(mensagens);
  if (!troca) return false;
  if (troca.mandouNumero) return true;

  const base = baseDaApiDoJev();
  const allowlist = buildAllowlist([base]);
  const r = await decidir(
    {
      chave,
      tetoMs: 3_000,
      estado: {
        agent_asked: semDadosPessoais(troca.pergunta),
        messages_after_that: troca.depois.map((m) => ({
          from: m.direction === "inbound" ? "client" : "agent",
          text: semDadosPessoais(m.texto),
        })),
      },
      perguntas: { aceitou: { tipo: "noul", instrucao: PERGUNTA } },
    },
    {
      baseUrl: base,
      fetchImpl: (input, init) =>
        allowlistedFetch(typeof input === "string" || input instanceof URL ? input : input.url, init, {
          allowlist,
          ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
          log: logger,
        }),
    },
  );
  const resposta = r.ok ? r.respostas.aceitou : undefined;
  if (resposta?.tipo === "noul") return resposta.noul > 0.7;
  logger.warn("Jev não respondeu sobre o telefone; só vale um sim sozinho", { motivo: r.ok ? "sem_resposta" : r.motivo });
  return telefoneConfirmado(mensagens, true);
}
