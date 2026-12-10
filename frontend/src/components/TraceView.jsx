import { useLang } from "../i18n";
// Живая визуализация цикла агента: шаги трейса.

function StepIcon({ type }) {
  const map = {
    node: "▸",
    tool_call: "🔧",
    tool_result: "📥",
    decision: "⚖️",
    info: "💡",
    error: "❌",
  };
  return <span className="step-icon">{map[type] || "•"}</span>;
}


// Подписи шагов на двух языках: трейс видит пользователь, а не только разработчик.
const LABELS = {
  ru: {
    empty: "Запустите агента, чтобы увидеть шаги.",
    toolCall: "Вызов инструмента",
    toolResult: "Результат от",
    decision: "Решение:",
    error: "Ошибка",
    resolution: {
      refund: "Возврат средств",
      exchange: "Обмен размера",
      reject: "Отказ",
      escalate: "Передано оператору",
    },
  },
  en: {
    empty: "Run the agent to see its steps.",
    toolCall: "Tool call",
    toolResult: "Result",
    decision: "Decision:",
    error: "Error",
    resolution: {
      refund: "Refund",
      exchange: "Size exchange",
      reject: "Rejected",
      escalate: "Escalated to support",
    },
  },
};

export default function TraceView({ trace = [], running }) {
  const { lang } = useLang();
  const L = LABELS[lang] || LABELS.en;
  if (!trace.length && !running) {
    return <p className="muted">{L.empty}</p>;
  }

  return (
    <div className="trace">
      {trace.map((ev, i) => (
        <div key={i} className={`step step-${ev.type}`}>
          <div className="step-head">
            <StepIcon type={ev.type} />
            {ev.type === "node" && <span className="node-name">{ev.name}</span>}
            {ev.type === "tool_call" && (
              <span>
                {L.toolCall} <code>{ev.name}</code>
              </span>
            )}
            {ev.type === "tool_result" && (
              <span>
                {L.toolResult} <code>{ev.name}</code>
              </span>
            )}
            {ev.type === "decision" && (
              <span>
                {L.decision} <b>{L.resolution[ev.resolution] || ev.resolution}</b>
              </span>
            )}
            {ev.type === "info" && <span className="node-name">{ev.name}</span>}
            {ev.type === "error" && <span>{L.error}</span>}
          </div>

          {ev.type === "tool_call" && (
            <pre className="step-body">{JSON.stringify(ev.args, null, 2)}</pre>
          )}
          {ev.type === "tool_result" && <pre className="step-body">{ev.output}</pre>}
          {ev.type === "decision" && (
            <div className="step-body">{ev.explanation}</div>
          )}
          {ev.type === "info" && <div className="step-body">{ev.text}</div>}
          {ev.type === "error" && <pre className="step-body">{ev.message}</pre>}
        </div>
      ))}

      {running && (
        <div className="step step-pending">
          <span className="step-icon spin">⏳</span> Agent is working…
        </div>
      )}
    </div>
  );
}
