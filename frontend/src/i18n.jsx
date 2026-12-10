import { createContext, useContext, useEffect, useState } from "react";

export const LANGS = ["ru", "en"];
export const DEFAULT_LANG = "ru";
const STORAGE_KEY = "lang";

// Порядок выбора языка: ?lang= в адресе → сохранённый выбор → русский.
// Параметр в адресе имеет приоритет, чтобы ссылкой можно было открыть
// конкретную языковую версию независимо от прошлого выбора.
export function detectLang() {
  if (typeof window === "undefined") return DEFAULT_LANG;
  const fromQuery = new URLSearchParams(window.location.search).get("lang");
  if (fromQuery && LANGS.includes(fromQuery.toLowerCase())) {
    return fromQuery.toLowerCase();
  }
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved && LANGS.includes(saved)) return saved;
  } catch (e) {
    /* localStorage недоступен — молча берём язык по умолчанию */
  }
  return DEFAULT_LANG;
}

const DICT = {
  ru: {
    locale: "ru-RU",
    title: "Поиск блогеров для бартера",
    subtitle: "Анализ базы → поиск похожих → офферы",
    sourceTitle: "Источник: Google-таблица",
    sourceHint: "Стартовая база блогеров берётся из этой таблицы.",
    openSheet: "Открыть таблицу",
    agents: [
      { id: "analyze", name: "🔍 Анализ базы" },
      { id: "search", name: "🧭 Поиск новых" },
      { id: "offers", name: "✉️ Офферы" },
    ],
    resultTitle: {
      analyze: "Портрет идеального блогера",
      search: "Найденные блогеры",
      offers: "Готовые офферы",
    },
    runAll: "▶ Запустить весь процесс",
    running: "Выполняется…",
    analyzeTitle: "🔍 Анализ базы",
    analyzeHint:
      "Инструмент подключается к Google-таблице, собирает данные профилей через Apify и формирует портрет идеального блогера.",
    searchTitle: "🧭 Поиск новых",
    searchHint:
      "По портрету из этапа 1 находит похожих блогеров (по нишевым хэштегам) и отбирает 5 лучших с обоснованием.",
    offersTitle: "✉️ Офферы",
    offersHint:
      "На каждого блогера из этапа 2 — тёплое персональное сообщение о бартере с обоснованием.",
    briefLabel: "Бриф бренда и условия бартера",
    regenerate: "Сгенерировать офферы заново",
    tokens: "Токены:",
    tokensIn: "вход",
    tokensOut: "выход",
    stageCost: "Стоимость этапа:",
    traceTitle: "Ход работы агента",
    resultPlaceholder: "Результат появится здесь.",
    defaultBrief: `Бренд: женская одежда, продаётся на Wildberries.
Стиль: женственные элегантные образы — костюмы-двойки, шорты, юбки, топы и корсеты, комплекты из льна, твида и атласа. Европейская эстетика, чистая подача. Ценник ~1500–4500 ₽.
Бартер: бесплатно отправляем комплект на выбор (1–2 вещи из актуальной коллекции) в обмен на 1 reels + 2 stories с отметкой аккаунта бренда и артикулами товаров. Одежда остаётся у блогера.`,
  },

  en: {
    locale: "en-US",
    title: "Find bloggers for barter partnerships",
    subtitle: "Analyze database → find similar bloggers → draft outreach",
    sourceTitle: "Source: Google Sheet",
    sourceHint: "Bloggers in the starting database are taken from this spreadsheet.",
    openSheet: "Open Google Sheet",
    agents: [
      { id: "analyze", name: "🔍 Analyze database" },
      { id: "search", name: "🧭 Find new bloggers" },
      { id: "offers", name: "✉️ Outreach messages" },
    ],
    resultTitle: {
      analyze: "Ideal blogger profile",
      search: "Selected bloggers",
      offers: "Outreach messages",
    },
    runAll: "▶ Run all stages",
    running: "Running…",
    analyzeTitle: "🔍 Analyze database",
    analyzeHint:
      "Collects profile data from the source Google Sheet via Apify to build an ideal blogger profile.",
    searchTitle: "🧭 Find new bloggers",
    searchHint:
      "Uses the profile from stage 1 to find similar bloggers through niche hashtags and selects the 5 best matches with reasons.",
    offersTitle: "✉️ Outreach messages",
    offersHint: "Drafts a personal barter message for each blogger selected in stage 2.",
    briefLabel: "Brand brief and barter terms",
    regenerate: "Regenerate messages",
    tokens: "Tokens:",
    tokensIn: "input",
    tokensOut: "output",
    stageCost: "Stage cost:",
    traceTitle: "Agent activity",
    resultPlaceholder: "The result will appear here.",
    defaultBrief: `Brand: Women's clothing sold on Wildberries.
Style: Feminine, elegant outfits — matching sets, shorts, skirts, tops, corsets, linen, tweed, and satin. European aesthetic and clean presentation. Price range: 1 500–4 500 ₽.
Barter: We send a set of the blogger's choice (1–2 items from the current collection) free of charge in exchange for 1 Reel and 2 Stories tagging the brand account and including product codes. The blogger keeps the clothes.`,
  },
};

const LangContext = createContext(null);

export function LangProvider({ children }) {
  const [lang, setLangState] = useState(detectLang);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = (next) => {
    if (!LANGS.includes(next)) return;
    setLangState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch (e) {
      /* приватный режим — выбор просто не переживёт перезагрузку */
    }
    const url = new URL(window.location.href);
    url.searchParams.set("lang", next);
    window.history.replaceState({}, "", url);
  };

  const t = (key) => {
    const value = DICT[lang][key];
    return value === undefined ? DICT[DEFAULT_LANG][key] : value;
  };

  return <LangContext.Provider value={{ lang, setLang, t }}>{children}</LangContext.Provider>;
}

export function useLang() {
  const ctx = useContext(LangContext);
  if (!ctx) throw new Error("useLang вызван вне LangProvider");
  return ctx;
}
