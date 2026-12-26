import { describe, expect, it } from "vitest";

import { afirmaQueMarcou, avaliarHorarios, colherDaFerramenta, type HorariosDaAgenda } from "./horario-da-agenda";

const agora = new Date("2026-12-26T22:54:00Z");
const MENSAGEM =
  "All booked! Laura's Kids BJJ trial class is confirmed for Tuesday, 5 January at 17:15. See you all then!";
const base: HorariosDaAgenda = {
  ativo: true,
  fuso: "Europe/London",
  livres: [],
  doContato: [],
  marcouNesteTurno: false,
  vetosAnteriores: 0,
};

describe("confirmação de marcação em inglês", () => {
  it.each([
    MENSAGEM,
    "Brilliant! Laura's trial is all booked in for Tuesday.",
    "No problem! You're booked for Thursday.",
    "I've booked your class.",
  ])("reconhece a afirmação: %s", (t) => expect(afirmaQueMarcou(t)).toBe(true));

  it.each([
    "To get Laura booked in for Tuesday, 5 January at 17:15, I just need her date of birth.",
    "Once that's booked I'll send the details.",
    "It is not booked yet.",
    "Is this the best number for your confirmation?",
    "Would you like to book a trial?",
  ])("não confunde pedido com afirmação: %s", (t) => expect(afirmaQueMarcou(t)).toBe(false));

  it("veta sem marcação gravada", () => {
    expect(avaliarHorarios(MENSAGEM, agora, base)).toMatchObject({ pass: false, code: "agenda_confirmou_sem_marcar" });
  });

  it("veta depois de recusa mesmo com outra pessoa do mesmo telefone no mesmo horário", () => {
    const h = { ...base, doContato: ["2027-01-05T17:15:00.000Z"], recusouNesteTurno: true };
    expect(avaliarHorarios(MENSAGEM, agora, h)).toMatchObject({ pass: false, code: "agenda_confirmou_sem_marcar" });
  });

  it("deixa lembrar o que já está marcado, na data certa", () => {
    const h = { ...base, doContato: ["2027-01-05T17:15:00.000Z"] };
    expect(avaliarHorarios(MENSAGEM, agora, h)).toEqual({ pass: true });
  });

  it("veta data diferente da que está na agenda", () => {
    const h = { ...base, doContato: ["2027-01-14T18:30:00.000Z"] };
    expect(avaliarHorarios(MENSAGEM, agora, h)).toMatchObject({ pass: false });
  });

  it("deixa confirmar quando a marcação gravou", () => {
    expect(avaliarHorarios(MENSAGEM, agora, { ...base, marcouNesteTurno: true })).toEqual({ pass: true });
  });

  it("colhe a recusa da ferramenta", () => {
    expect(colherDaFerramenta({ content: [{ type: "text", text: '{"marcado":false}' }] }).recusou).toBe(true);
    expect(colherDaFerramenta({ marcado: true }).recusou).toBe(false);
  });
});
