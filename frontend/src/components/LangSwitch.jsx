import { LANGS, useLang } from "../i18n";

// Переключатель языка. Стили инлайном: компонент одинаковый во всех проектах,
// а темы у них разные. Цвета нейтральные, читается на тёмном и на светлом фоне.
const wrap = {
  display: "inline-flex",
  border: "1px solid rgba(127, 127, 127, 0.45)",
  borderRadius: 8,
  overflow: "hidden",
  fontSize: 13,
  lineHeight: 1,
};

const btn = (active) => ({
  padding: "6px 10px",
  background: active ? "rgba(127, 127, 127, 0.3)" : "transparent",
  color: "inherit",
  border: "none",
  cursor: active ? "default" : "pointer",
  font: "inherit",
  fontWeight: active ? 700 : 400,
  opacity: active ? 1 : 0.6,
});

export default function LangSwitch({ style }) {
  const { lang, setLang } = useLang();
  return (
    <div style={{ ...wrap, ...style }} role="group" aria-label="Language">
      {LANGS.map((code) => (
        <button
          key={code}
          type="button"
          style={btn(code === lang)}
          aria-pressed={code === lang}
          onClick={() => setLang(code)}
        >
          {code.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
