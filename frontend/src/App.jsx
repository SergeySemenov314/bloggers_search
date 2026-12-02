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
const MODEL = "claude-haiku-4-5";
const SHEET_URL = "https://docs.google.com/spreadsheets/d/1LANaO1y2yOw32rIDTKsQ47q0KplnmPwf1FJlARLTBuw/edit?gid=0#gid=0";
const numberFormat = new Intl.NumberFormat("ru-RU");
const costFormat = new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 5, maximumFractionDigits: 5 });

const AGENTS = [
  { id: "analyze", name: "🔍 Analyze database" },
  { id: "search", name: "🧭 Find new bloggers" },
  { id: "offers", name: "✉️ Outreach messages" },
];

const RESULT_TITLE = {
  analyze: "Ideal blogger profile",
  search: "Selected bloggers",
  offers: "Outreach messages",
};

// Бриф бренда по умолчанию (можно править прямо в интерфейсе).
const DEFAULT_BRIEF = `Brand: Women's clothing sold on Wildberries.
Style: Feminine, elegant outfits — matching sets, shorts, skirts, tops, corsets, linen, tweed, and satin. European aesthetic and clean presentation. Price range: 1 500–4 500 ₽.
Barter: We send a set of the blogger's choice (1–2 items from the current collection) free of charge in exchange for 1 Reel and 2 Stories tagging the brand account and including product codes. The blogger keeps the clothes.`;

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

export default function App() {
  const saved = loadSaved();

  const [agent, setAgent] = useState("analyze");
  const model = MODEL;
  const [brief, setBrief] = useState(saved.brief ?? DEFAULT_BRIEF);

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
    if (a === "analyze") call = streamAnalyze({ model }, onEvent);
    else if (a === "search")
      call = streamSearch({ model, portrait: extra.portrait }, onEvent);
    else call = streamOffers({ model, bloggers: extra.bloggers, brief }, onEvent);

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
        <span className="header-emoji">🔍</span>
        <div className="header-text">
          <h1>Find bloggers for barter partnerships</h1>
          <p className="muted">Analyze database → find similar bloggers → draft outreach</p>
        </div>
      </header>

      <div className="app">
        <section className="source-card" aria-label="Blogger source">
          <div>
            <h2>Source: Google Sheet</h2>
            <p>Bloggers in the starting database are taken from this spreadsheet.</p>
          </div>
          <a href={SHEET_URL} target="_blank" rel="noopener noreferrer">
            Open Google Sheet <span aria-hidden="true">↗</span>
          </a>
        </section>

        {/* Верхняя панель: запуск всего процесса */}
        <div className="runbar">
          <button className="run-btn" onClick={runAll} disabled={running}>
            {running ? (
              <>
                <span className="spinner" />
                Running…
              </>
            ) : (
              "▶ Run all stages"
            )}
          </button>
        </div>

        {/* Вкладки: активная подсвечена, завершённые — зелёные. Не сбрасывают
            результаты; во время прогона переключаются автоматически. */}
        <div className="tabs">
          {AGENTS.map((a) => (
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
                <h2>🔍 Analyze database</h2>
                <p className="muted small">
                  Collects profile data from the source Google Sheet via Apify to
                  build an ideal blogger profile.
                </p>
              </>
            )}

            {agent === "search" && (
              <>
                <h2>🧭 Find new bloggers</h2>
                <p className="muted small">
                  Uses the profile from stage 1 to find similar bloggers through
                  niche hashtags and selects the 5 best matches with reasons.
                </p>
              </>
            )}

            {agent === "offers" && (
              <>
                <h2>✉️ Outreach messages</h2>
                <p className="muted small">
                  Drafts a personal barter message for each blogger selected in stage 2.
                </p>
                <label>
                  Brand brief and barter terms
                  <textarea
                    rows="8"
                    value={brief}
                    onChange={(e) => setBrief(e.target.value)}
                  />
                </label>
                {canRetryOffers && (
                  <button className="run-btn" onClick={regenerateOffers} disabled={running}>
                    Regenerate English messages
                  </button>
                )}
              </>
            )}

            {usage && (
              <div className="usage">
                <div>
                  Tokens: <b>{numberFormat.format(usage.input_tokens)}</b> input /{" "}
                  <b>{numberFormat.format(usage.output_tokens)}</b> output
                </div>
                <div>
                  Stage cost: <b>${costFormat.format(cost)}</b>
                </div>
              </div>
            )}
          </aside>

          {/* Трейс шагов */}
          <section className="panel">
            <h2>Agent activity</h2>
            <TraceView trace={trace} running={runningAgent === agent} />
          </section>

          {/* Итог */}
          <section className="panel report-panel">
            <h2>{RESULT_TITLE[agent]}</h2>
            {error && <div className="error">⚠ {error}</div>}
            {result ? (
              <div className="markdown">
                <ReactMarkdown remarkPlugins={[remarkGfm]} components={MD_COMPONENTS}>
                  {stripTopHeading(result)}
                </ReactMarkdown>
              </div>
            ) : (
              !error && <p className="muted">The result will appear here.</p>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
