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

const RESOLUTION_LABEL = {
  refund: "Refund",
  exchange: "Size exchange",
  reject: "Rejected",
  escalate: "Escalated to support",
};

export default function TraceView({ trace = [], running }) {
  if (!trace.length && !running) {
    return <p className="muted">Run the agent to see its steps.</p>;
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
                Tool call <code>{ev.name}</code>
              </span>
            )}
            {ev.type === "tool_result" && (
              <span>
                Result <code>{ev.name}</code>
              </span>
            )}
            {ev.type === "decision" && (
              <span>
                Decision: <b>{RESOLUTION_LABEL[ev.resolution] || ev.resolution}</b>
              </span>
            )}
            {ev.type === "info" && <span className="node-name">{ev.name}</span>}
            {ev.type === "error" && <span>Error</span>}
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
