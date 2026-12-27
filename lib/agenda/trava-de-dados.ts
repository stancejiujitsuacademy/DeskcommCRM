/**
 * TRAVA DE DADOS: o agente de IA só marca uma aula experimental quando o CLIENTE
 * escreveu os dados na conversa. Parâmetro obrigatório não basta, porque o modelo
 * pode preencher com o nome do cadastro ou inventar; por isso cada dado é
 * conferido contra as mensagens.
 *
 * Desligada por padrão. Liga com TRAVA_DADOS_EXPERIMENTAL=<começo do nome do tipo
 * de atendimento> (ex.: "Trial"), ou "*" para todos os tipos.
 */
export const CABECALHO_DOS_DADOS = "Dados escritos pelo cliente no chat:";

export type DadosInformados = {
  attendee_full_name?: string;
  attendee_date_of_birth?: string;
  contact_email?: string;
  guardian_full_name?: string;
};

export type MensagemDaConversa = { direction: string; texto: string; em?: string };

/** Idade mínima numa aula que não é infantil (as turmas infantis da casa vão até 15). */
const IDADE_MINIMA_ADULTO = 16;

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

/** `05/03` é 5 de março (Reino Unido, Europa, Brasil); `mes-dia` para os EUA. */
const mesVemPrimeiro = () => process.env.TRAVA_DADOS_ORDEM_DA_DATA?.trim().toLowerCase() === "mes-dia";

/**
 * As datas escritas no texto. Data só com números segue a ordem configurada; a outra
 * ordem vale apenas quando a configurada não forma data (ex.: 03/25/2016).
 */
export function datasNoTexto(texto: string, mesPrimeiro = mesVemPrimeiro()): Set<string> {
  const t = texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const achadas = new Set<string>();
  const add = (v: string | null) => v && achadas.add(v);
  for (const m of t.matchAll(/(?<!\d)(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/g)) add(iso(+m[1]!, +m[2]!, +m[3]!));
  for (const m of t.matchAll(/(?<!\d)(\d{1,2})\s*[/.\- ]\s*(\d{1,2})\s*[/.\- ]\s*(\d{4}|\d{2})(?!\d)/g)) {
    const [dia, mesNumero] = mesPrimeiro ? [+m[2]!, +m[1]!] : [+m[1]!, +m[2]!];
    add(iso(+m[3]!, mesNumero, dia) ?? iso(+m[3]!, dia, mesNumero));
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
const NEGOU = /(^|[^\p{L}])(no|not|wrong|isn['’]?t|incorrect|n[aã]o|errad[ao])($|[^\p{L}])/iu;
const TEM_TELEFONE = /(\+?\d[\s()-]?){10,}/;

const SIM_SOZINHO = /^\s*(yes|yeah|yep|sim|s[ií])[\s.!]*$/iu;

/**
 * Sem o Jev (`./confirmacao-do-telefone`): a pergunta foi feita e o cliente respondeu que sim sem negar,
 * ou mandou outro número. `soSimSozinho` vale quando o Jev está ligado e não respondeu.
 */
export function telefoneConfirmado(mensagens: MensagemDaConversa[], soSimSozinho = false): boolean {
  const pergunta = mensagens.findIndex((m) => m.direction === "outbound" && PERGUNTOU_DO_NUMERO.test(m.texto));
  if (pergunta < 0) return false;
  const aceita = (t: string) =>
    TEM_TELEFONE.test(t) || (soSimSozinho ? SIM_SOZINHO.test(t) : CONFIRMOU.test(t) && !NEGOU.test(t));
  return mensagens.slice(pergunta + 1).some((m) => m.direction === "inbound" && aceita(m.texto));
}

/**
 * A ÚLTIMA pergunta sobre o número que teve resposta, e tudo o que veio depois dela.
 * `null` = ninguém perguntou ou o cliente não respondeu.
 */
export function trocaSobreONumero(mensagens: MensagemDaConversa[]) {
  const i = mensagens.findLastIndex(
    (m, k) =>
      m.direction === "outbound" &&
      PERGUNTOU_DO_NUMERO.test(m.texto) &&
      mensagens.slice(k + 1).some((r) => r.direction === "inbound"),
  );
  if (i < 0) return null;
  const depois = mensagens.slice(i + 1);
  return {
    pergunta: mensagens[i]!.texto,
    depois,
    mandouNumero: depois.some((m) => m.direction === "inbound" && TEM_TELEFONE.test(m.texto)),
  };
}

function idadeEm(nascimento: string, quando: string): number {
  const n = new Date(`${nascimento}T00:00:00Z`);
  const q = new Date(quando);
  const antesDoAniversario =
    q.getUTCMonth() < n.getUTCMonth() || (q.getUTCMonth() === n.getUTCMonth() && q.getUTCDate() < n.getUTCDate());
  return q.getUTCFullYear() - n.getUTCFullYear() - (antesDoAniversario ? 1 : 0);
}

/** Faixa de idade escrita no nome do tipo, ex.: "Trial - Kids BJJ 7-10". */
export function faixaDeIdade(nomeDoTipo: string): [number, number] | null {
  const m = nomeDoTipo.match(/(?<!\d)(\d{1,2})\s*[-–]\s*(\d{1,2})(?!\d)/);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

const IDADES_DITAS = [
  /\b(?:he|she)(?:['’]s|\s+is)\s+(\d{1,2})(?![\d:/.]|\s*(?:st|nd|rd|th|am|pm)\b)/gi,
  /(?<![\d/.-])(\d{1,2})\s*(?:years?[\s-]*old|yrs?[\s-]*old|y\/?o\b)/gi,
  /\baged\s+(\d{1,2})(?!\d)/gi,
  /\b(?:tem|tiene|com|con|de)\s+(\d{1,2})\s+(?:anos|años)(?![\p{L}])/giu,
];

const PERGUNTOU_DA_DATA = /\b(date of birth|dob|born|data de nascimento|fecha de nacimiento)\b/i;
const AFIRMOU_A_DATA = /(^|[^\p{L}])(correct|right|correta|correto|certa|certo|correcta|correcto)($|[^\p{L}])/iu;

/**
 * Confirmada quando, DEPOIS de dizer a idade que não bate, o cliente escreve a data de novo,
 * ou responde que sim a uma mensagem nossa que perguntou da data de nascimento.
 */
function dataConfirmadaDepoisDaIdade(mensagens: MensagemDaConversa[], nascimento: string, desde?: string): boolean {
  const ultimaIdade = mensagens.findLastIndex((m) => m.direction === "inbound" && idadesDitas([m], desde).length > 0);
  if (ultimaIdade < 0) return false;
  let perguntou = false;
  let respondido = false;
  for (const m of mensagens.slice(ultimaIdade + 1)) {
    if (m.direction !== "inbound") {
      // Nossa resposta pode sair em vários balões: vale se QUALQUER um perguntou da data.
      perguntou = (perguntou && !respondido) || PERGUNTOU_DA_DATA.test(m.texto);
      respondido = false;
      continue;
    }
    respondido = true;
    if (datasNoTexto(m.texto).has(nascimento)) return true;
    if (perguntou && !NEGOU.test(m.texto) && (CONFIRMOU.test(m.texto) || AFIRMOU_A_DATA.test(m.texto))) return true;
  }
  return false;
}

/** Idades que o cliente escreveu depois de `desde` (a última marcação, que já as consumiu). */
export function idadesDitas(mensagens: MensagemDaConversa[], desde?: string): number[] {
  return mensagens
    .filter((m) => m.direction === "inbound" && (!desde || !m.em || Date.parse(m.em) > Date.parse(desde)))
    .flatMap((m) => IDADES_DITAS.flatMap((re) => [...m.texto.matchAll(re)].map((x) => Number(x[1]))));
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
  opcoes: {
    nomeDoTipo?: string;
    idadesDesde?: string;
    hoje?: Date;
    /** Veredito já apurado fora daqui; ausente = a regra de texto. */
    telefoneConfirmado?: boolean;
    anterior?: Pick<DadosInformados, "contact_email" | "guardian_full_name">;
  } = {},
): string[] {
  const doCliente = mensagens.filter((m) => m.direction === "inbound").map((m) => m.texto);
  const faltam: string[] = [];
  const anterior = opcoes.anterior ?? {};
  const quem = infantil ? "da criança" : "de quem vai treinar";

  if (!nomeFoiEscrito(dados.attendee_full_name, doCliente)) faltam.push(`nome completo ${quem}`);

  const nasc = dados.attendee_date_of_birth;
  const pedirData = `data de nascimento ${quem} (dia, mês e ano)`;
  if (!nasc || !doCliente.some((m) => datasNoTexto(m).has(nasc))) {
    // O cliente escreveu a data, mas quem marca a leu na ordem trocada: dizer a ordem evita laço.
    const trocada = !!nasc && doCliente.some((m) => datasNoTexto(m, !mesVemPrimeiro()).has(nasc));
    const ordem = mesVemPrimeiro() ? "mês/dia/ano" : "dia/mês/ano";
    faltam.push(trocada ? `${pedirData}: o cliente escreveu em ${ordem}; grave nessa ordem` : pedirData);
  } else {
    const idade = idadeEm(nasc, inicioDaAula);
    const faixa = faixaDeIdade(opcoes.nomeDoTipo ?? "");
    const ditas = idadesDitas(mensagens, opcoes.idadesDesde);
    const hoje = idadeEm(nasc, (opcoes.hoje ?? new Date()).toISOString());
    if (idade < 0) {
      faltam.push(pedirData);
    } else if (infantil && idade >= 18) {
      faltam.push(`${pedirData}: a data recebida é de um adulto de ${idade} anos, talvez a do responsável; peça a da criança`);
    } else if (faixa && (idade < faixa[0] || idade > faixa[1])) {
      faltam.push(
        `data certa ou turma certa: na aula a idade seria ${idade} e esta turma é de ${faixa[0]} a ${faixa[1]} anos; ` +
          "confirme a data e, se estiver certa, ofereça a turma dessa idade",
      );
    } else if (!infantil && idade < IDADE_MINIMA_ADULTO) {
      faltam.push(`turma certa: ${idade} anos é idade de turma infantil, não desta aula`);
    } else if (ditas.length > 0 && !ditas.includes(idade) && !ditas.includes(hoje) && !dataConfirmadaDepoisDaIdade(mensagens, nasc, opcoes.idadesDesde)) {
      // Escrever a mesma data uma segunda vez é a confirmação: sem isso a conversa travaria para sempre.
      faltam.push(
        `confirmação da data de nascimento: ela dá ${hoje} anos, mas o cliente disse ${ditas.join(" e ")}; ` +
          "diga isso a ele e pergunte se a data de nascimento está certa (date of birth)",
      );
    }
  }

  if (infantil) {
    const g = dados.guardian_full_name;
    const mesmoNome = palavras(g ?? "").join(" ") === palavras(dados.attendee_full_name ?? "").join(" ");
    const jaInformado = !!g && g === anterior.guardian_full_name;
    if (mesmoNome || !(jaInformado || nomeFoiEscrito(g, doCliente))) faltam.push("nome completo do pai, mãe ou responsável");
  }

  const email = dados.contact_email?.trim().toLowerCase();
  if (!email || !(email === anterior.contact_email?.toLowerCase() || doCliente.some((m) => m.toLowerCase().includes(email))))
    faltam.push("e-mail");

  if (!(opcoes.telefoneConfirmado ?? telefoneConfirmado(mensagens))) {
    faltam.push("confirmação de que este número é o melhor para receber a confirmação (pergunte e espere a resposta)");
  }
  return faltam;
}

/** O que o cliente já informou numa marcação anterior deste contato, lido da nota que a trava grava. */
export function dadosDeMarcacaoAnterior(nota: string): Pick<DadosInformados, "contact_email" | "guardian_full_name"> {
  if (!nota.startsWith(CABECALHO_DOS_DADOS)) return {};
  const linha = (rotulo: string) => nota.match(new RegExp(`^${rotulo}: (.+)$`, "m"))?.[1]?.trim();
  return { guardian_full_name: linha("Responsável"), contact_email: linha("E-mail") };
}
