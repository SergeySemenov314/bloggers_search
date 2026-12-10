"""Промпты инструмента на двух языках.

Тексты лежат отдельными модулями — так они остаются цельными и читаемыми,
а не склейкой из условий. Язык выбирается на запрос: `pack("ru").ANALYZE_SYSTEM`.
Для имён, которых в одном из языков нет (например шаг принудительного перевода
офферов на английский), возвращается None — вызывающий код это проверяет.
"""

from types import SimpleNamespace

import prompts_en
import prompts_ru

_MODULES = {"ru": prompts_ru, "en": prompts_en}

_NAMES = (
    "ANALYZE_SYSTEM",
    "ANALYZE_USER",
    "SEARCH_SYSTEM",
    "SEARCH_USER",
    "OFFERS_SYSTEM",
    "OFFERS_USER",
    "OFFERS_TRANSLATE_SYSTEM",
    "OFFERS_TRANSLATE_USER",
)


def pack(lang: str = "en") -> SimpleNamespace:
    """Набор промптов для выбранного языка."""
    module = _MODULES.get(lang, prompts_en)
    return SimpleNamespace(
        lang=lang if lang in _MODULES else "en",
        **{name: getattr(module, name, None) for name in _NAMES},
    )
