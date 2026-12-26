/**
 * TRAVA DE DADOS: o agente de IA só marca uma aula experimental quando o CLIENTE
 * escreveu os dados na conversa. Parâmetro obrigatório não basta, porque o modelo
 * pode preencher com o nome do cadastro ou inventar; por isso cada dado é
 * conferido contra as mensagens.
 *
 * Desligada por padrão. Liga com TRAVA_DADOS_EXPERIMENTAL=<começo do nome do tipo
 * de atendimento> (ex.: "Trial"), ou "*" para todos os tipos.
 */
export type DadosInformados = {
  attendee_full_name?: string;
  attendee_date_of_birth?: string;
  contact_email?: string;
  guardian_full_name?: string;
};

export type MensagemDaConversa = { direction: string; texto: string };

export function travaValeParaOTipo(nomeDoTipo: string, regra = process.env.TRAVA_DADOS_EXPERIMENTAL): boolean {
  const r = regra?.trim().toLowerCase();
  if (!r) return false;
  return r === "*" || nomeDoTipo.trim().toLowerCase().startsWith(r);
}

export const ehTipoInfantil = (nomeDoTipo: string): boolean =>
  /\b(kids?|child(ren)?|junior|juniors|infantil|crian[cç]as?|niñ[oa]s?)\b/i.test(nomeDoTipo);

const palavras = (s: string): string[] =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/\p{L}+/gu) ?? [];

/** Nome e sobrenome, em sequência, dentro de UMA mensagem do cliente. */
function nomeFoiEscrito(nome: string | undefined, doCliente: string[]): boolean {
  const alvo = palavras(nome ?? "");
  if (alvo.length < 2) return false;
  const procurado = ` ${alvo.join(" ")} `;
  return doCliente.some((m) => ` ${palavras(m).join(" ")} `.includes(procurado));
}

const MESES: Record<string, number> = {
  jan: 1, feb: 2, fev: 2, mar: 3, apr: 4, abr: 4, may: 5, mai: 5, jun: 6,
  jul: 7, aug: 8, ago: 8, sep: 9, set: 9, oct: 10, out: 10, nov: 11, dec: 12, dez: 12, dic: 12, ene: 1,
};

function iso(ano: number, mes: number, dia: number): string | null {
  const a = ano < 100 ? (ano + 2000 > new Date().getFullYear() ? 1900 + ano : 2000 + ano) : ano;
  const d = new Date(Date.UTC(a, mes - 1, dia));
  if (d.getUTCMonth() !== mes - 1 || d.getUTCDate() !== dia) return null;
  return d.toISOString().slice(0, 10);
}

/** Todas as datas que o texto pode significar (dia/mês e mês/dia). */
export function datasNoTexto(texto: string): Set<string> {
  const t = texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const achadas = new Set<string>();
  const add = (v: string | null) => v && achadas.add(v);
  for (const m of t.matchAll(/(?<!\d)(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/g)) add(iso(+m[1]!, +m[2]!, +m[3]!));
  for (const m of t.matchAll(/(?<!\d)(\d{1,2})\s*[/.\- ]\s*(\d{1,2})\s*[/.\- ]\s*(\d{4}|\d{2})(?!\d)/g)) {
    add(iso(+m[3]!, +m[2]!, +m[1]!));
    add(iso(+m[3]!, +m[1]!, +m[2]!));
  }
  const mes = (s: string) => MESES[s.slice(0, 3)];
  for (const m of t.matchAll(/(?<!\d)(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+|de\s+)?([a-z]{3,}),?\s+(?:de\s+)?(\d{4})/g)) {
    if (mes(m[2]!)) add(iso(+m[3]!, mes(m[2]!)!, +m[1]!));
  }
  for (const m of t.matchAll(/([a-z]{3,})\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/g)) {
    if (mes(m[1]!)) add(iso(+m[3]!, mes(m[1]!)!, +m[2]!));
  }
  return achadas;
}

const PERGUNTOU_DO_NUMERO = /\b(number|phone|whatsapp|n[uú]mero|telefone|tel[eé]fono)\b/i;
const CONFIRMOU =
  /(^|[^\p{L}])(yes|yeah|yea|yep|yup|sure|correct|it is|that'?s (right|fine|correct)|this (one|number)|sim|isso|pode ser|s[ií]|claro|este n[uú]mero|esse n[uú]mero)($|[^\p{L}])/iu;
const TEM_TELEFONE = /(\+?\d[\s()-]?){10,}/;

/** A pergunta sobre o número foi feita e o cliente respondeu que sim, ou mandou outro número. */
function telefoneConfirmado(mensagens: MensagemDaConversa[]): boolean {
  const pergunta = mensagens.findIndex((m) => m.direction === "outbound" && PERGUNTOU_DO_NUMERO.test(m.texto));
  if (pergunta < 0) return false;
  return mensagens
    .slice(pergunta + 1)
    .some((m) => m.direction === "inbound" && (CONFIRMOU.test(m.texto) || TEM_TELEFONE.test(m.texto)));
}

function idadeEm(nascimento: string, quando: string): number {
  const n = new Date(`${nascimento}T00:00:00Z`);
  const q = new Date(quando);
  const antesDoAniversario =
    q.getUTCMonth() < n.getUTCMonth() || (q.getUTCMonth() === n.getUTCMonth() && q.getUTCDate() < n.getUTCDate());
  return q.getUTCFullYear() - n.getUTCFullYear() - (antesDoAniversario ? 1 : 0);
}

/**
 * O que ainda falta. Lista vazia = pode marcar.
 * `mensagens` em ordem cronológica.
 */
export function dadosQueFaltam(
  dados: DadosInformados,
  mensagens: MensagemDaConversa[],
  infantil: boolean,
  inicioDaAula: string,
): string[] {
  const doCliente = mensagens.filter((m) => m.direction === "inbound").map((m) => m.texto);
  const faltam: string[] = [];
  const quem = infantil ? "da criança" : "de quem vai treinar";

  if (!nomeFoiEscrito(dados.attendee_full_name, doCliente)) faltam.push(`nome completo ${quem}`);

  const nasc = dados.attendee_date_of_birth;
  const nascOk =
    !!nasc &&
    doCliente.some((m) => datasNoTexto(m).has(nasc)) &&
    idadeEm(nasc, inicioDaAula) >= 0 &&
    (!infantil || idadeEm(nasc, inicioDaAula) < 18);
  if (!nascOk) faltam.push(`data de nascimento ${quem} (dia, mês e ano)`);

  if (infantil) {
    const g = dados.guardian_full_name;
    const mesmoNome = palavras(g ?? "").join(" ") === palavras(dados.attendee_full_name ?? "").join(" ");
    if (mesmoNome || !nomeFoiEscrito(g, doCliente)) faltam.push("nome completo do pai, mãe ou responsável");
  }

  const email = dados.contact_email?.trim().toLowerCase();
  if (!email || !doCliente.some((m) => m.toLowerCase().includes(email))) faltam.push("e-mail");

  if (!telefoneConfirmado(mensagens)) {
    faltam.push("confirmação de que este número é o melhor para receber a confirmação (pergunte e espere a resposta)");
  }
  return faltam;
}
