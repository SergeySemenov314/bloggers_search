import { useState, useEffect } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  streamAnalyze,
  streamSearch,
  streamOffers,
  estimateCost,
} from "./api.js";
import TraceView from "./components/TraceView.jsx";

// модель зафиксирована на Haiku 4.5 (дёшево); выбор модели в интерфейсе убран
import { LangProvider, useLang } from "./i18n";
import LangSwitch from "./components/LangSwitch";

const MODEL = "claude-haiku-4-5";
const SHEET_URL = "https://docs.google.com/spreadsheets/d/1LANaO1y2yOw32rIDTKsQ47q0KplnmPwf1FJlARLTBuw/edit?gid=0#gid=0";
// Числа и стоимость форматируются по выбранному языку.
const makeFormats = (locale) => ({
  numberFormat: new Intl.NumberFormat(locale),
  costFormat: new Intl.NumberFormat(locale, { minimumFractionDigits: 5, maximumFractionDigits: 5 }),
});

// ссылки в результатах открываем в новой вкладке (node из props отбрасываем —
// это служебное поле react-markdown, в DOM ему не место)
const MD_COMPONENTS = {
  a: ({ node, ...props }) => (
    <a {...props} target="_blank" rel="noopener noreferrer" />
  ),
};

// ведущие заголовки уровня 1–2 дублируют заголовок панели — срезаем их
// (Claude непоследователен: иногда # , иногда ## , иногда оба). Останавливаемся
// на ### — это уже содержательные подзаголовки (ники блогеров и т.п.).
const stripTopHeading = (md) => {
  let s = md || "";
  while (true) {
    const next = s.replace(/^\s*#{1,2}(?!#)\s+.*(?:\r?\n)+/, "");
    if (next === s) break;
    s = next;
  }
  return s;
};

// пустое состояние по каждому этапу
const empty = () => ({ analyze: null, search: null, offers: null });

// сохранение результатов между перезагрузками/переходами
const LS_KEY = "bloggers_search_state_v2";
const loadSaved = () => {
  try {
    return JSON.parse(localStorage.getItem(LS_KEY)) || {};
  } catch {
    return {};
  }
};

function AppInner() {
  const { t, lang } = useLang();
  const { numberFormat, costFormat } = makeFormats(t("locale"));
  const saved = loadSaved();

  const [agent, setAgent] = useState("analyze");
  const model = MODEL;
  const [brief, setBrief] = useState(saved.brief ?? t("defaultBrief"));

  // какой этап сейчас выполняется (null — ничего) и какие уже завершены
  const [runningAgent, setRunningAgent] = useState(null);
  const [completed, setCompleted] = useState({
    analyze: false,
    search: false,
    offers: false,
  });

  // всё состояние держим ОТДЕЛЬНО по каждому этапу; домешиваем дефолты, чтобы
  // все три этапа всегда были в состоянии (localStorage может быть старого
  // формата, без offers), и восстанавливаем из localStorage
  const [traces, setTraces] = useState({
    analyze: [],
    search: [],
    offers: [],
    ...(saved.traces || {}),
  });
  const [usages, setUsages] = useState({ ...empty(), ...(saved.usages || {}) });
  const [errors, setErrors] = useState({ ...empty(), ...(saved.errors || {}) });
  const [reports, setReports] = useState({
    analyze: "",
    search: "",
    offers: "",
    ...(saved.reports || {}),
  });

  // при любом изменении — сохраняем, чтобы пережить перезагрузку
  useEffect(() => {
    try {
      localStorage.setItem(
        LS_KEY,
        JSON.stringify({ traces, usages, errors, reports, brief })
      );
    } catch {
      // localStorage недоступен — не критично
    }
  }, [traces, usages, errors, reports, brief]);

  // то, что показываем сейчас — срез по активной вкладке
  const trace = traces[agent];
  const usage = usages[agent];
  const error = errors[agent];
  const result = reports[agent];
  const running = runningAgent !== null;
  const cost = usage ? estimateCost(model, usage) : 0;
  const canRetryOffers = Boolean(
    reports.search && (/[А-Яа-яЁё]/.test(reports.offers) || errors.offers)
  );

  // Прогон одного этапа: стримит, пишет состояние, возвращает итоговый отчёт.
  function runStage(a, extra) {
    // lang собирается вместе с остальными параметрами и уходит в API
    setRunningAgent(a);
    setTraces((t) => ({ ...t, [a]: [] }));
    setUsages((u) => ({ ...u, [a]: null }));
    setErrors((e) => ({ ...e, [a]: null }));
    setReports((r) => ({ ...r, [a]: "" }));

    let report = "";
    let err = null;
    const onEvent = (ev) => {
      if (ev.type === "final") {
        report = ev.report;
        setUsages((u) => ({ ...u, [a]: ev.usage }));
        setReports((r) => ({ ...r, [a]: ev.report }));
      } else if (ev.type === "error") {
        err = ev.message;
        setErrors((e) => ({ ...e, [a]: ev.message }));
      } else {
        setTraces((t) => ({ ...t, [a]: [...t[a], ev] }));
      }
    };

    let call;
    if (a === "analyze") call = streamAnalyze({ model, lang }, onEvent);
    else if (a === "search")
      call = streamSearch({ model, portrait: extra.portrait, lang }, onEvent);
    else call = streamOffers({ model, bloggers: extra.bloggers, brief, lang }, onEvent);

    return call
      .catch((e) => {
        err = e.message;
        setErrors((er) => ({ ...er, [a]: e.message }));
      })
      .then(() => ({ report, err }));
  }

  // Прогон всего процесса: этап 1 → 2 → 3, с переключением вкладок и зелёной
  // отметкой завершённых. Результат каждого этапа передаётся в следующий.
  async function runAll() {
    if (running) return;
    // чистим прошлый прогон полностью (и localStorage) перед новым
    try {
      localStorage.removeItem(LS_KEY);
    } catch {
      // недоступно — не критично
    }
    setTraces({ analyze: [], search: [], offers: [] });
    setUsages(empty());
    setErrors(empty());
    setReports({ analyze: "", search: "", offers: "" });
    setCompleted({ analyze: false, search: false, offers: false });
    try {
      setAgent("analyze");
      const r1 = await runStage("analyze", {});
      if (r1.err) return;
      setCompleted((c) => ({ ...c, analyze: true }));

      setAgent("search");
      const r2 = await runStage("search", { portrait: r1.report });
      if (r2.err) return;
      setCompleted((c) => ({ ...c, search: true }));

      setAgent("offers");
      const r3 = await runStage("offers", { bloggers: r2.report });
      if (r3.err) return;
      setCompleted((c) => ({ ...c, offers: true }));
    } finally {
      setRunningAgent(null);
    }
  }

  async function regenerateOffers() {
    if (running || !reports.search) return;
    setAgent("offers");
    setCompleted((c) => ({ ...c, offers: false }));
    try {
      const result = await runStage("offers", { bloggers: reports.search });
      if (!result.err) setCompleted((c) => ({ ...c, offers: true }));
    } finally {
      setRunningAgent(null);
    }
  }

  return (
    <>
      <header className="header">
        <LangSwitch style={{ position: "fixed", top: 14, right: 14, zIndex: 50 }} />
        <span className="header-emoji">🔍</span>
        <div className="header-text">
          <h1>{t("title")}</h1>
          <p className="muted">{t("subtitle")}</p>
        </div>
      </header>

      <div className="app">
        <section className="source-card" aria-label="Blogger source">
          <div>
            <h2>{t("sourceTitle")}</h2>
            <p>{t("sourceHint")}</p>
          </div>
          <a href={SHEET_URL} target="_blank" rel="noopener noreferrer">
            {t("openSheet")} <span aria-hidden="true">↗</span>
          </a>
        </section>

        {/* Верхняя панель: запуск всего процесса */}
        <div className="runbar">
          <button className="run-btn" onClick={runAll} disabled={running}>
            {running ? (
              <>
                <span className="spinner" />
                {t("running")}
              </>
            ) : (
              t("runAll")
            )}
          </button>
        </div>

        {/* Вкладки: активная подсвечена, завершённые — зелёные. Не сбрасывают
            результаты; во время прогона переключаются автоматически. */}
        <div className="tabs">
          {t("agents").map((a) => (
            <button
              key={a.id}
              className={
                `tab ${agent === a.id ? "tab-active" : ""} ` +
                (completed[a.id] ? "tab-done" : "")
              }
              onClick={() => setAgent(a.id)}
            >
              {completed[a.id] && "✓ "}
              {a.name}
              {runningAgent === a.id && <span className="spinner-sm" />}
            </button>
          ))}
        </div>

        <div className="layout">
          {/* Панель управления — без кнопок запуска, только пояснения/бриф */}
          <aside className="panel controls">
            {agent === "analyze" && (
              <>
                <h2>{t("analyzeTitle")}</h2>
                <p className="muted small">
                  {t("analyzeHint")}
                </p>
              </>
            )}

            {agent === "search" && (
              <>
                <h2>{t("searchTitle")}</h2>
                <p className="muted small">
                  {t("searchHint")}
                </p>
              </>
            )}

            {agent === "offers" && (
              <>
                <h2>{t("offersTitle")}</h2>
                <p className="muted small">
                  {t("offersHint")}
                </p>
                <label>
                  {t("briefLabel")}
                  <textarea
                    rows="8"
                    value={brief}
                    onChange={(e) => setBrief(e.target.value)}
                  />
                </label>
                {canRetryOffers && (
                  <button className="run-btn" onClick={regenerateOffers} disabled={running}>
                    {t("regenerate")}
                  </button>
                )}
              </>
            )}

            {usage && (
              <div className="usage">
                <div>
                  {t("tokens")} <b>{numberFormat.format(usage.input_tokens)}</b> {t("tokensIn")} /{" "}
                  <b>{numberFormat.format(usage.output_tokens)}</b> {t("tokensOut")}
                </div>
                <div>
                  {t("stageCost")} <b>${costFormat.format(cost)}</b>
                </div>
              </div>
            )}
          </aside>

          {/* Трейс шагов */}
          <section className="panel">
            <h2>{t("traceTitle")}</h2>
            <TraceView trace={trace} running={runningAgent === agent} />
          </section>

          {/* Итог */}
          <section className="panel report-panel">
            <h2>{t("resultTitle")[agent]}</h2>
            {error && <div className="error">⚠ {error}</div>}
            {result ? (
              <div className="markdown">
                <ReactMarkdown remarkPlugins={[remarkGfm]} components={MD_COMPONENTS}>
                  {stripTopHeading(result)}
                </ReactMarkdown>
              </div>
            ) : (
              !error && <p className="muted">{t("resultPlaceholder")}</p>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

export default function App() {
  return (
    <LangProvider>
      <AppInner />
    </LangProvider>
  );
}
