/**
 * Слова Анатолія з його відео (архів «Бази знань», транскрипти з таймкодами).
 * Лише цитати, які підтверджують схему; розбіжності зі схемою — у звіті власнику, не тут.
 */
import type { GroupKey, PhaseKey } from "./data";

export interface AnatoliyQuote { text: string; videoId: string; t: number; title: string }

export const youtubeUrl = (q: AnatoliyQuote) => `https://www.youtube.com/watch?v=${q.videoId}&t=${q.t}s`;

/** Цитата для фази; ключ — `${група}:${фаза}` або просто фаза. */
export const PHASE_QUOTES: Record<string, AnatoliyQuote[]> = {
  sleeping_bud: [
    { text: "В період сплячої бруньки проводиться обробіток 3% бордоською рідиною… найважливіший обробіток за весь період сезону.", videoId: "ffkBqEAVD80", t: 40, title: "Про перший обробіток" },
    { text: "Будемо обробляти садок, коли середньодобова температура буде плюс 5, плюс 8 градусів.", videoId: "DWQCIyd0uaA", t: 49, title: "Коли починати" },
    { text: "Обробіток бажано проводити не в день, а підвечір… Дерево потрібно покривати на 100%.", videoId: "yXwPjVnU8AY", t: 238, title: "Приготування бордоської 3% рідини" },
  ],
  "pome:pink_bud": [
    { text: "Хорус – це системний фунгіцид, який, проникаючи в зелену частинку, буде захищати ваш садок від хвороб.", videoId: "eFbsIAsq974", t: 33, title: "Буду обробляти грушу" },
  ],
  "stone:before_bloom": [
    { text: "Провожу обробіток хорусом.", videoId: "OfrOiM5bZak", t: 101, title: "Про другий обробіток" },
  ],
  "pome:fruit_set": [
    { text: "Скор плюс інсектицид, для того, щоб яблунева плодожерка не робила шкоди… а Скор захистить ваш листочок і яблучко від парши.", videoId: "up80h1Yi2HI", t: 24, title: "4-й обробіток" },
  ],
  "stone:after_bloom": [
    { text: "Якщо слива зацвіла, відцвілася, і у вас з'явилася маленька сливка, обробіть.", videoId: "KGFdlgtLZtc", t: 121, title: "Про обробіток" },
  ],
};

export function quotesFor(group: GroupKey | "all", phase: PhaseKey): AnatoliyQuote[] {
  return PHASE_QUOTES[`${group}:${phase}`] || PHASE_QUOTES[phase] || [];
}

/** Пам'ятка до кожної обробки (ТЗ + слова Анатолія про погоду). */
export const SAFETY_MEMO: Array<{ text: string; quote?: AnatoliyQuote }> = [
  { text: "Інсектициди — не під час цвітіння (бережемо бджіл)." },
  { text: "Після обприскування потрібно 2–3 години без дощу.", quote: { text: "Дві-три години сухої погоди і все… нікуди не змиється.", videoId: "rCZeI5suDNU", t: 338, title: "Про сад та осінній обробіток" } },
  { text: "Дотримуйтесь строку очікування до збору врожаю за етикеткою (Світч — не пізніше ніж за 15 днів)." },
  { text: "Рукавиці, окуляри, маска; обприскувати ввечері, у безвітряну погоду." },
];
