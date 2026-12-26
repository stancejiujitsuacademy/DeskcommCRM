/** A trava de dados da aula experimental, com os casos que falharam no teste real. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const deps = vi.hoisted(() => ({ marcar: vi.fn() }));

vi.mock("@/app/api/v1/agenda/agendamentos/_handler", () => ({
  marcarAgendamentoHandler: deps.marcar,
  horariosLivresHandler: vi.fn(),
  alterarAgendamentoHandler: vi.fn(),
  cancelarAgendamentoHandler: vi.fn(),
}));

import { datasNoTexto } from "@/lib/agenda/trava-de-dados";
import { crmBookAppointment } from "./agendamento";

type Msg = ["inbound" | "outbound", string];

function ctx(nomeDoTipo: string, msgs: Msg[], { ator = "ai_agent", conversa = true, erro = false } = {}) {
  return {
    supabase: {
      from: (tabela: string) => {
        const q: Record<string, unknown> = {};
        q.select = () => q;
        q.eq = () => q;
        q.order = () => q;
        q.maybeSingle = async () => ({ data: { id: "tipo-1", name: nomeDoTipo }, error: null });
        q.limit = async () => {
          if (tabela !== "messages") return { data: [], error: null };
          if (erro) return { data: null, error: { message: "x" } };
          // o banco devolve da mais nova para a mais antiga
          return { data: [...msgs].reverse().map(([direction, body]) => ({ direction, body })), error: null };
        };
        return q;
      },
    },
    organizationId: "11111111-1111-4111-8111-111111111111",
    actor: { type: ator, id: "a" },
    requestId: "r",
    ...(conversa ? { conversaDoTurno: "c" } : {}),
  } as never;
}

const PERGUNTA: Msg = [
  "outbound",
  "To get your son booked in, I just need his full name and date of birth, your full name and email, and is this the best number for your confirmation?",
];
const BASE = { event_type_slug: "t", starts_at: "2027-01-05T17:15:00.000Z", contact_id: "22222222-2222-4222-8222-222222222222" };
const CRIANCA = {
  ...BASE,
  attendee_full_name: "Pedro Pascal",
  attendee_date_of_birth: "2019-03-10",
  contact_email: "teste@teste.com",
};
const ADULTO = {
  ...BASE,
  attendee_full_name: "Maria Silva",
  attendee_date_of_birth: "1990-07-21",
  contact_email: "maria@x.com",
};
const RESPOSTA_ADULTO: Msg[] = [PERGUNTA, ["inbound", "Maria Silva, 21/07/1990, Maria@x.com"], ["inbound", "Yes it is"]];

const marcar = async (entrada: object, c: never) =>
  (await crmBookAppointment.handler(entrada as never, c)) as { marcado?: boolean; faltam?: string[] };

beforeEach(() => {
  vi.stubEnv("TRAVA_DADOS_EXPERIMENTAL", "Trial");
  deps.marcar.mockReset();
  deps.marcar.mockResolvedValue({
    id: "c1", status: "confirmed", starts_at: BASE.starts_at, ends_at: BASE.starts_at,
    time_zone: "Europe/London", meeting_state: "not_requested",
  });
});
afterEach(() => vi.unstubAllEnvs());

describe("trava de dados da aula experimental", () => {
  const filho: Msg[] = [PERGUNTA, ["inbound", "Pedro Pascal\n10-03-2019\nTeste@teste.com"], ["inbound", "Yes this is my number"]];

  it("caso real: sem o nome do responsável NÃO marca", async () => {
    const r = await marcar(CRIANCA, ctx("Trial - Kids BJJ 7-10", filho));
    expect(r.marcado).toBe(false);
    expect(r.faltam).toEqual(["nome completo do pai, mãe ou responsável"]);
    expect(deps.marcar).not.toHaveBeenCalled();
  });

  it("nome do cadastro (que o cliente não escreveu) não vale como responsável", async () => {
    const r = await marcar({ ...CRIANCA, guardian_full_name: "Sam Contact" }, ctx("Trial - Kids BJJ 7-10", filho));
    expect(r.marcado).toBe(false);
  });

  it("o nome da criança não serve de responsável", async () => {
    const r = await marcar({ ...CRIANCA, guardian_full_name: "Pedro Pascal" }, ctx("Trial - Kids BJJ 7-10", filho));
    expect(r.marcado).toBe(false);
  });

  it("com tudo escrito marca, e guarda os dados na nota interna", async () => {
    const r = await marcar(
      { ...CRIANCA, guardian_full_name: "Ana Pascal" },
      ctx("Trial - Kids BJJ 7-10", [...filho, ["inbound", "my name is Ana Pascal"]]),
    );
    expect(r.marcado).toBe(true);
    const corpo = deps.marcar.mock.calls[0]![2];
    expect(corpo.participant_name).toBe("Pedro Pascal");
    expect(corpo.notes).toContain("Responsável: Ana Pascal");
  });

  it("caso real: só os nomes, sem nascimento e e-mail, NÃO marca", async () => {
    const r = await marcar(
      { ...BASE, attendee_full_name: "Tom Baker" },
      ctx("Trial - Kids BJJ 7-10", [PERGUNTA, ["inbound", "Tom Baker"]]),
    );
    expect(r.faltam).toHaveLength(4);
  });

  it("dado inventado pelo modelo não passa", async () => {
    const r = await marcar(
      { ...ADULTO, attendee_date_of_birth: "1991-01-01", contact_email: "outro@x.com" },
      ctx("Trial - Adults Gi", RESPOSTA_ADULTO),
    );
    expect(r.faltam).toEqual(["data de nascimento de quem vai treinar (dia, mês e ano)", "e-mail"]);
  });

  it("adulto completo marca", async () => {
    expect((await marcar(ADULTO, ctx("Trial - Adults Gi", RESPOSTA_ADULTO))).marcado).toBe(true);
  });

  it("sem resposta sobre o número NÃO marca", async () => {
    const r = await marcar(ADULTO, ctx("Trial - Adults Gi", RESPOSTA_ADULTO.slice(0, 2)));
    expect(r.marcado).toBe(false);
    expect(r.faltam).toHaveLength(1);
  });

  it("um 'yes' de antes da pergunta não confirma o número", async () => {
    const r = await marcar(
      ADULTO,
      ctx("Trial - Adults Gi", [["inbound", "yes"], PERGUNTA, ["inbound", "Maria Silva 21/07/1990 maria@x.com"]]),
    );
    expect(r.marcado).toBe(false);
  });

  it("aula infantil com data de adulto NÃO marca", async () => {
    const r = await marcar(
      { ...ADULTO, guardian_full_name: "Joao Silva" },
      ctx("Trial - Kids BJJ 7-10", [...RESPOSTA_ADULTO, ["inbound", "Joao Silva"]]),
    );
    expect(r.marcado).toBe(false);
  });

  it("sem conversa ou com erro de leitura, o agente não marca", async () => {
    expect((await marcar(ADULTO, ctx("Trial - Adults Gi", RESPOSTA_ADULTO, { conversa: false }))).marcado).toBe(false);
    expect((await marcar(ADULTO, ctx("Trial - Adults Gi", RESPOSTA_ADULTO, { erro: true }))).marcado).toBe(false);
  });

  it("a equipe (não IA), outros tipos e a trava desligada seguem como antes", async () => {
    expect((await marcar(BASE, ctx("Trial - Adults Gi", [], { ator: "user" }))).marcado).toBe(true);
    expect((await marcar(BASE, ctx("Reunião", []))).marcado).toBe(true);
    vi.stubEnv("TRAVA_DADOS_EXPERIMENTAL", "");
    expect((await marcar(BASE, ctx("Trial - Adults Gi", []))).marcado).toBe(true);
  });

  it("lê os formatos de data mais comuns", () => {
    for (const t of ["10/03/2019", "10.03.19", "10 3 2019", "10th of March 2019", "March 10, 2019", "10 de março de 2019", "2019-03-10"]) {
      expect(datasNoTexto(t).has("2019-03-10"), t).toBe(true);
    }
  });
});
