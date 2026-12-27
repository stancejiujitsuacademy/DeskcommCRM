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

function ctx(nomeDoTipo: string, msgs: Msg[], { ator = "ai_agent", conversa = true, erro = false, nota = "" } = {}) {
  return {
    supabase: {
      from: (tabela: string) => {
        const q: Record<string, unknown> = {};
        q.select = () => q;
        q.eq = () => q;
        q.order = () => q;
        q.like = () => q;
        q.maybeSingle = async () => ({ data: { id: "tipo-1", name: nomeDoTipo }, error: null });
        q.limit = async () => {
          if (tabela === "calendar_appointments" && nota) {
            return { data: [{ notes: nota, created_at: "2026-12-26T00:00:00Z" }], error: null };
          }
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

  const NOTA = "Dados escritos pelo cliente no chat:\nAluno: Laura Pascal\nNascimento: 2018-05-14\nResponsável: Ana Pascal\nE-mail: teste@teste.com\nTelefone confirmado: sim";

  it("reaproveita responsável e e-mail da marcação anterior, mesmo sem o modelo mandar", async () => {
    const { contact_email: _e, ...semEmail } = CRIANCA;
    const r = await marcar(
      { ...semEmail, guardian_full_name: "Sam Contact" },
      ctx("Trial - Kids BJJ 7-10", [PERGUNTA, ["inbound", "Pedro Pascal 10/03/2019"], ["inbound", "yes"]], { nota: NOTA }),
    );
    expect(r.marcado).toBe(true);
    const notas = deps.marcar.mock.calls[0]![2].notes;
    expect(notas).toContain("Responsável: Ana Pascal");
    expect(notas).toContain("E-mail: teste@teste.com");
  });

  it("um nome novo escrito pelo cliente vale mais que o anterior", async () => {
    await marcar(
      { ...CRIANCA, guardian_full_name: "Carlos Pascal" },
      ctx("Trial - Kids BJJ 7-10", [...filho, ["inbound", "Carlos Pascal"]], { nota: NOTA }),
    );
    expect(deps.marcar.mock.calls[0]![2].notes).toContain("Responsável: Carlos Pascal");
  });

  const comData = (data: string, ...extra: string[]): Msg[] => [
    PERGUNTA,
    ["inbound", `Pedro Pascal, Ana Pascal, teste@teste.com, ${data}`],
    ["inbound", "yes"],
    ...extra.map((t): Msg => ["inbound", t]),
  ];
  const pai = { ...CRIANCA, guardian_full_name: "Ana Pascal" };

  it("data do pai no lugar da criança é apontada", async () => {
    const r = await marcar({ ...pai, attendee_date_of_birth: "1988-03-10" }, ctx("Trial - Kids BJJ 7-10", comData("10/03/1988")));
    expect(r.faltam?.[0]).toContain("adulto de 38 anos");
  });

  it("idade fora da turma NÃO marca, mesmo repetindo a data", async () => {
    const r = await marcar(
      { ...pai, attendee_date_of_birth: "2014-03-10" },
      ctx("Trial - Kids BJJ 7-10", comData("10/03/2014", "10/03/2014")),
    );
    expect(r.faltam?.[0]).toContain("esta turma é de 7 a 10");
  });

  it("idade dita que não bate com a data pede confirmação, e a data repetida libera", async () => {
    const um = await marcar(pai, ctx("Trial - Kids BJJ 7-10", comData("10/03/2019", "he is 9")));
    expect(um.faltam?.[0]).toContain("mas o cliente disse 9");
    const dois = await marcar(pai, ctx("Trial - Kids BJJ 7-10", comData("10/03/2019", "he is 9", "10/03/2019")));
    expect(dois.marcado).toBe(true);
  });

  it("caso real: a mesma data de uma irmã, escrita antes, não confirma a idade que não bate", async () => {
    const r = await marcar(
      pai,
      ctx("Trial - Kids BJJ 7-10", [...comData("10/03/2019"), ["inbound", "Her dob is 10/03/2019"], ["inbound", "Sofia, she is 9, 10/03/2019"]]),
    );
    expect(r.faltam?.[0]).toContain("mas o cliente disse 9");
  });

  it("caso real: 'a data está correta' depois da pergunta confirma; 'não está' não confirma", async () => {
    const pergunta = (resposta: string): Msg[] => [
      ...comData("10/03/2019", "she is 9"),
      ["outbound", "The date of birth given makes her 7, but you mentioned 9. Could you double-check her date of birth?"],
      ["inbound", resposta],
    ];
    for (const sim of ["Her date of birth is correct", "Yes", "that's right"]) {
      expect((await marcar(pai, ctx("Trial - Kids BJJ 7-10", pergunta(sim)))).marcado, sim).toBe(true);
    }
    for (const nao of ["No, it is not correct", "Sorry, that is wrong"]) {
      expect((await marcar(pai, ctx("Trial - Kids BJJ 7-10", pergunta(nao)))).marcado, nao).toBe(false);
    }
  });

  it("replay do teste real de 27/12: pergunta a data, o pai diz que está correta, marca", async () => {
    const nota = "Dados escritos pelo cliente no chat:\nAluno: Sofia Mendes\nResponsável: Carlos Mendes\nE-mail: laura.teste@example.com\nTelefone confirmado: sim";
    const conversa: Msg[] = [
      ["outbound", "Is this the best number for your confirmation?"],
      ["inbound", "Her dob is 14-05-2018\nMy email is laura.teste@example.com and yes that is my number"],
      ["inbound", "Please book my daughter Julia Maria Mendes for the bjj class on Thursday 7. She is 7, date of birth 14/05/2018"],
      ["outbound", "Julia's date of birth given is 14/05/2018, which makes her 8 years old, but you mentioned she is 7. Could you please double-check her date of birth for me?"],
    ];
    const julia = { ...BASE, starts_at: "2027-01-07T17:15:00.000Z", attendee_full_name: "Julia Maria Mendes", attendee_date_of_birth: "2018-05-14" };
    const antes = await marcar(julia, ctx("Trial - Kids BJJ 7-10", conversa, { nota }));
    expect(antes.marcado).toBe(false);
    const depois = await marcar(julia, ctx("Trial - Kids BJJ 7-10", [...conversa, ["inbound", "Her date of birth is correct"]], { nota }));
    expect(depois.faltam).toBeUndefined();
    expect(depois.marcado).toBe(true);
    const emBaloes = await marcar(
      julia,
      ctx("Trial - Kids BJJ 7-10", [...conversa, ["outbound", "Thanks!"], ["inbound", "Yes"]], { nota }),
    );
    expect(emBaloes.marcado).toBe(true);
  });

  it("adolescente não entra em aula de adulto", async () => {
    const r = await marcar(
      { ...ADULTO, attendee_date_of_birth: "2013-07-21" },
      ctx("Trial - Adults Gi", [PERGUNTA, ["inbound", "Maria Silva 21/07/2013 maria@x.com"], ["inbound", "yes"]]),
    );
    expect(r.faltam?.[0]).toContain("turma infantil");
  });

  it("data que vale nas duas ordens é lida como dia/mês", () => {
    expect([...datasNoTexto("05/03/2016")]).toEqual(["2016-03-05"]);
  });

  it("com a ordem americana configurada, lê mês/dia", () => {
    vi.stubEnv("TRAVA_DADOS_ORDEM_DA_DATA", "mes-dia");
    expect([...datasNoTexto("05/03/2016")]).toEqual(["2016-05-03"]);
  });

  it("data que só faz sentido numa ordem é aceita nela", () => {
    expect([...datasNoTexto("03/25/2016")]).toEqual(["2016-03-25"]);
    vi.stubEnv("TRAVA_DADOS_ORDEM_DA_DATA", "mes-dia");
    expect([...datasNoTexto("25/03/2016")]).toEqual(["2016-03-25"]);
  });

  it("recusa a data gravada na ordem trocada e diz qual é a ordem", async () => {
    const r = await marcar(
      { ...ADULTO, attendee_date_of_birth: "1990-03-05" },
      ctx("Trial - Adults Gi", [PERGUNTA, ["inbound", "Maria Silva 03/05/1990 maria@x.com"], ["inbound", "yes"]]),
    );
    expect(r.faltam?.[0]).toContain("dia/mês/ano");
  });

  it("lê os formatos de data mais comuns", () => {
    for (const t of ["10/03/2019", "10.03.19", "10 3 2019", "10th of March 2019", "March 10, 2019", "10 de março de 2019", "2019-03-10"]) {
      expect(datasNoTexto(t).has("2019-03-10"), t).toBe(true);
    }
  });
});
