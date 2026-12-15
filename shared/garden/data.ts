/**
 * «Захист саду»: культури, фази, препарати й кроки сезону (ТЗ власника, грудень 2026).
 * Дати — орієнтовні для Чернігівщини. Препарати — Syngenta з наявності НК Рекорд, ціни беруться з каталогу сайту
 * (товар за SKU); препарат, якого немає в наявності, не пропонуємо.
 */

export type CultureKey =
  | "apple" | "pear" | "plum" | "apricot" | "cherry" | "sweet_cherry"
  | "currant" | "gooseberry" | "raspberry";

/** Група = окремий «бак»: рослини групи обробляються в одну фазу й рахуються разом. */
export type GroupKey = "pome" | "stone" | "bush";

export type TreeSize = "young" | "medium" | "large";

export interface Culture {
  key: CultureKey;
  slug: string;        // URL: /zakhyst-sadu/<slug>
  name: string;        // «Яблуня»
  plural: string;      // «яблуні»
  group: GroupKey;
  isBush: boolean;
  emoji: string;
}

export const CULTURES: Culture[] = [
  { key: "apple", slug: "yablunia", name: "Яблуня", plural: "яблуні", group: "pome", isBush: false, emoji: "🍎" },
  { key: "pear", slug: "hrusha", name: "Груша", plural: "груші", group: "pome", isBush: false, emoji: "🍐" },
  { key: "plum", slug: "slyva", name: "Слива", plural: "сливи", group: "stone", isBush: false, emoji: "🟣" },
  { key: "apricot", slug: "abrykos", name: "Абрикос", plural: "абрикоси", group: "stone", isBush: false, emoji: "🍑" },
  { key: "cherry", slug: "vyshnia", name: "Вишня", plural: "вишні", group: "stone", isBush: false, emoji: "🍒" },
  { key: "sweet_cherry", slug: "chereshnia", name: "Черешня", plural: "черешні", group: "stone", isBush: false, emoji: "🍒" },
  { key: "currant", slug: "smorodyna", name: "Смородина", plural: "кущі смородини", group: "bush", isBush: true, emoji: "🫐" },
  { key: "gooseberry", slug: "agrus", name: "Аґрус", plural: "кущі аґрусу", group: "bush", isBush: true, emoji: "🟢" },
  { key: "raspberry", slug: "malyna", name: "Малина", plural: "кущі малини", group: "bush", isBush: true, emoji: "🍓" },
];

export const cultureByKey = (key: CultureKey): Culture => CULTURES.find((c) => c.key === key)!;
export const cultureBySlug = (slug: string): Culture | undefined => CULTURES.find((c) => c.slug === slug);

/** Літрів розчину на рослину за одну обробку (Анатолій, сторінка бордоської). */
export const LITERS_PER_PLANT: Record<TreeSize | "bush", number> = { young: 2, medium: 4, large: 8, bush: 1 };

export const SIZE_LABELS: Record<TreeSize, { title: string; hint: string }> = {
  young: { title: "Молоде", hint: "2–4 роки, до 2 м" },
  medium: { title: "Середнє", hint: "2–4 м заввишки" },
  large: { title: "Велике", hint: "понад 4 м" },
};

export type PrepKey =
  | "bordeaux" | "horus" | "skor" | "switch" | "tiovit" | "engio" | "aktara" | "proklaim" | "miravis" | "topaz" | "aktelik";

export interface Prep {
  key: PrepKey;
  name: string;            // «Хорус»
  pack: string;            // «3 г»
  litersPerPack: number;   // скільки розчину дає один пакетик / набір
  kind: string;            // фунгіцид / інсектицид…
  sku: string;             // товар у каталозі сайту
  cultures: CultureKey[];  // для яких культур дозволено (ТЗ)
  dilution: string;        // як розводити
}

const ALL_TREES: CultureKey[] = ["apple", "pear", "plum", "apricot", "cherry", "sweet_cherry"];
const STONE: CultureKey[] = ["plum", "apricot", "cherry", "sweet_cherry"];
const BUSHES: CultureKey[] = ["currant", "gooseberry", "raspberry"];

export const PREPS: Record<PrepKey, Prep> = {
  bordeaux: {
    key: "bordeaux", name: "Бордоська суміш 3% (набір Анатолія)", pack: "набір на 30 л", litersPerPack: 30, kind: "мідний фунгіцид",
    sku: "01", cultures: [...ALL_TREES, ...BUSHES],
    dilution: "Набір на 30 л 3% розчину — готувати за інструкцією на пакеті набору: окремо купорос, окремо вапно, потім з'єднати.",
  },
  horus: { key: "horus", name: "Хорус", pack: "3 г", litersPerPack: 10, kind: "фунгіцид", sku: "GP-HORUS-3G", cultures: ALL_TREES, dilution: "1 пакетик (3 г) на 10 л води" },
  skor: { key: "skor", name: "Скор", pack: "2 мл", litersPerPack: 10, kind: "фунгіцид", sku: "GP-SKOR-2ML", cultures: ["apple", "pear"], dilution: "1 пакетик (2 мл) на 10 л води" },
  switch: { key: "switch", name: "Світч", pack: "10 г", litersPerPack: 10, kind: "фунгіцид", sku: "GP-SWITCH-10G", cultures: ["apple", "pear", ...STONE], dilution: "1 пакетик (10 г) на 10 л води" },
  tiovit: { key: "tiovit", name: "Тіовіт Джет", pack: "40 г", litersPerPack: 10, kind: "фунгіцид-акарицид (сірка)", sku: "GP-TIOVIT-40G", cultures: ["apple", "pear"], dilution: "1 пакетик (40 г) на 10 л води" },
  engio: { key: "engio", name: "Енжіо", pack: "3,6 мл", litersPerPack: 10, kind: "інсектицид", sku: "GP-ENGIO-3_6ML", cultures: ["apple"], dilution: "1 пакетик (3,6 мл) на 10 л води" },
  aktara: { key: "aktara", name: "Актара", pack: "1,4 г", litersPerPack: 10, kind: "інсектицид", sku: "GP-AKTARA-1_4G", cultures: ["apple"], dilution: "1 пакетик (1,4 г) на 10 л води" },
  proklaim: { key: "proklaim", name: "Проклейм", pack: "4 г", litersPerPack: 10, kind: "інсектицид", sku: "GP-PROKLAIM-4G", cultures: ["apple", "cherry", "sweet_cherry"], dilution: "1 пакетик (4 г) на 10 л води" },
  miravis: { key: "miravis", name: "Міравіс", pack: "3 мл", litersPerPack: 5, kind: "фунгіцид", sku: "GP-MIRAVIS-3ML", cultures: ["sweet_cherry"], dilution: "1 пакетик (3 мл) на 5 л води" },
  topaz: { key: "topaz", name: "Топаз", pack: "3 мл", litersPerPack: 5, kind: "фунгіцид", sku: "GP-TOPAZ-3ML", cultures: BUSHES, dilution: "1 пакетик (3 мл) на 5 л води" },
  aktelik: { key: "aktelik", name: "Актелік", pack: "6 мл", litersPerPack: 5, kind: "інсектицид-акарицид", sku: "GP-AKTELIK-6ML", cultures: BUSHES, dilution: "1 пакетик (6 мл) на 5 л води" },
};

export type PhaseKey =
  | "sleeping_bud" | "pink_bud" | "before_bloom" | "after_bloom" | "fruit_set" | "after_bloom_8_10"
  | "hazelnut" | "pre_harvest" | "after_harvest";

export const PHASES: Record<PhaseKey, { name: string; photo: string }> = {
  sleeping_bud: { name: "Спляча брунька", photo: "/garden/phases/sleeping_bud.svg" },
  pink_bud: { name: "Рожевий бутон", photo: "/garden/phases/pink_bud.svg" },
  before_bloom: { name: "Перед цвітінням", photo: "/garden/phases/before_bloom.svg" },
  after_bloom: { name: "Після цвітіння", photo: "/garden/phases/after_bloom.svg" },
  fruit_set: { name: "Зав'язь", photo: "/garden/phases/fruit_set.svg" },
  after_bloom_8_10: { name: "8–10 днів після цвітіння", photo: "/garden/phases/fruit_set.svg" },
  hazelnut: { name: "«Лісовий горіх»", photo: "/garden/phases/hazelnut.svg" },
  pre_harvest: { name: "Перед збором", photo: "/garden/phases/pre_harvest.svg" },
  after_harvest: { name: "Після збору", photo: "/garden/phases/after_harvest.svg" },
};

/** Вікно дат (місяць-день), орієнтовно для Чернігівщини. */
export interface DateWindow { from: string; to: string; label: string }

export interface StepPrep { prep: PrepKey; cultures?: CultureKey[] } // cultures — лише для цих культур групи

export interface Step {
  id: string;
  group: GroupKey | "all";
  n: number;
  phase: PhaseKey;
  window: DateWindow;
  preps: StepPrep[];
  against: string;
  cultures?: CultureKey[]; // крок лише для цих культур групи (напр. вишня й черешня)
  optional?: boolean;      // «перед збором (Світч)» — можна вимкнути
  note?: string;
}

export const STEPS: Step[] = [
  {
    id: "all-1", group: "all", n: 1, phase: "sleeping_bud",
    window: { from: "03-01", to: "04-10", label: "березень – початок квітня, від +5 °C" },
    preps: [{ prep: "bordeaux" }],
    against: "зимуючі збудники хвороб: парша, моніліоз, плямистості, кучерявість листя",
    note: "Раз за сезон, по сплячих бруньках, коли вдень від +5 °C. Бордоську 1% по листю не використовуємо.",
  },
  // Зерняткові: яблуня й груша (спільний бак у ту саму фазу)
  { id: "pome-2", group: "pome", n: 2, phase: "pink_bud", window: { from: "04-15", to: "04-30", label: "друга половина квітня" },
    preps: [{ prep: "horus" }, { prep: "engio", cultures: ["apple"] }], against: "парша, моніліоз; яблуневий квіткоїд, листокрутки (яблуня)" },
  { id: "pome-3", group: "pome", n: 3, phase: "after_bloom", window: { from: "05-10", to: "05-20", label: "середина травня" },
    preps: [{ prep: "skor" }, { prep: "engio", cultures: ["apple"] }, { prep: "tiovit", cultures: ["pear"] }],
    against: "парша, борошниста роса; шкідники зав'язі (яблуня); кліщі (груша)" },
  { id: "pome-4", group: "pome", n: 4, phase: "fruit_set", window: { from: "05-20", to: "05-31", label: "кінець травня" },
    preps: [{ prep: "skor", cultures: ["apple"] }, { prep: "proklaim", cultures: ["apple"] }, { prep: "horus", cultures: ["pear"] }],
    against: "парша; яблунева плодожерка, листовійки (яблуня)" },
  { id: "pome-5", group: "pome", n: 5, phase: "hazelnut", cultures: ["apple"], window: { from: "06-01", to: "06-25", label: "червень" },
    preps: [{ prep: "skor" }, { prep: "tiovit" }, { prep: "aktara" }],
    against: "парша, борошниста роса, кліщі; попелиця та інші сисні шкідники" },
  { id: "pome-6", group: "pome", n: 6, phase: "pre_harvest", optional: true, window: { from: "07-20", to: "08-20", label: "за 15+ днів до збору" },
    preps: [{ prep: "switch" }], against: "плодові гнилі під час зберігання",
    note: "Останній раз — не пізніше ніж за 15 днів до збору (етикетка Світч)." },
  // Кісточкові: слива, абрикос, вишня, черешня
  { id: "stone-2", group: "stone", n: 2, phase: "before_bloom", window: { from: "04-01", to: "04-12", label: "початок квітня" },
    preps: [{ prep: "horus" }], against: "моніліоз, клястероспоріоз, кокомікоз" },
  { id: "stone-3", group: "stone", n: 3, phase: "after_bloom", window: { from: "04-20", to: "04-30", label: "кінець квітня" },
    preps: [{ prep: "horus" }, { prep: "miravis", cultures: ["sweet_cherry"] }], against: "моніліоз, кокомікоз; черешня — ще й гнилі (Міравіс)" },
  { id: "stone-4", group: "stone", n: 4, phase: "after_bloom_8_10", cultures: ["cherry", "sweet_cherry"], window: { from: "05-01", to: "05-12", label: "8–10 днів після цвітіння" },
    preps: [{ prep: "proklaim" }], against: "вишнева муха, листовійки" },
  { id: "stone-5", group: "stone", n: 5, phase: "pre_harvest", optional: true, window: { from: "06-01", to: "07-31", label: "за 15+ днів до збору" },
    preps: [{ prep: "switch" }], against: "гнилі плодів (моніліоз, сіра гниль)",
    note: "Останній раз — не пізніше ніж за 15 днів до збору (етикетка Світч)." },
  // Кущі: смородина, аґрус, малина
  { id: "bush-2", group: "bush", n: 2, phase: "before_bloom", window: { from: "04-05", to: "04-25", label: "квітень" },
    preps: [{ prep: "aktelik" }], against: "кліщі, попелиця, пильщики" },
  { id: "bush-3", group: "bush", n: 3, phase: "after_bloom", window: { from: "05-10", to: "05-25", label: "травень" },
    preps: [{ prep: "topaz" }], against: "борошниста роса" },
  { id: "bush-4", group: "bush", n: 4, phase: "after_harvest", window: { from: "07-10", to: "07-31", label: "липень, після збору" },
    preps: [{ prep: "topaz" }], against: "борошниста роса, підготовка до наступного сезону" },
];

/** Обмеження етикетки: максимум обробок препаратом за сезон для культури. */
export const LABEL_LIMITS: Array<{ prep: PrepKey; culture: CultureKey; maxPerSeason: number; text: string }> = [
  { prep: "horus", culture: "sweet_cherry", maxPerSeason: 3, text: "Хорус на черешні — не більше 3 обробок за сезон" },
];

/** Кроки, що стосуються культури (з урахуванням обмежень кроку за культурами). */
export function stepsForCulture(culture: CultureKey): Step[] {
  const c = cultureByKey(culture);
  return STEPS.filter((s) => (s.group === "all" || s.group === c.group) && (!s.cultures || s.cultures.includes(culture)));
}

/** Препарати кроку для конкретної культури. */
export function stepPrepsFor(step: Step, culture: CultureKey): PrepKey[] {
  return step.preps
    .filter((sp) => (!sp.cultures || sp.cultures.includes(culture)) && PREPS[sp.prep].cultures.includes(culture))
    .map((sp) => sp.prep);
}
