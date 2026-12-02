"""Этап 3 — агент «Офферы».

Берёт отобранных блогеров (результат этапа 2) и бриф бренда → одним вызовом
Claude пишет по тёплому персональному сообщению о бартере на каждого. Apify
здесь не нужен — работаем только с уже собранными данными.
"""

import os
import re

import anthropic

from prompts import (
    OFFERS_SYSTEM,
    OFFERS_USER,
    OFFERS_TRANSLATE_SYSTEM,
    OFFERS_TRANSLATE_USER,
)


_CYRILLIC = re.compile(r"[А-Яа-яЁё]")


def _usage(msg):
    return {
        "input_tokens": msg.usage.input_tokens,
        "output_tokens": msg.usage.output_tokens,
        "cache_read": getattr(msg.usage, "cache_read_input_tokens", 0) or 0,
        "cache_creation": getattr(msg.usage, "cache_creation_input_tokens", 0) or 0,
    }


def run(model: str, bloggers: str | None = None, brief: str | None = None):
    """Генератор событий трейса этапа 3."""
    if not bloggers or not bloggers.strip():
        yield {"type": "error", "message": "No selected bloggers. Run stage 2, "
               "Find new bloggers, first."}
        return
    if not brief or not brief.strip():
        yield {"type": "error", "message": "Enter the brand brief and barter terms."}
        return

    yield {"type": "node", "name": "Drafting outreach messages (Claude)"}
    client = anthropic.Anthropic(
        api_key=os.environ.get("ANTHROPIC_API_KEY"), timeout=90.0, max_retries=1
    )
    user_prompt = OFFERS_USER.format(brief=brief.strip(), bloggers=bloggers.strip())
    yield {"type": "info", "name": "📋 System prompt", "text": OFFERS_SYSTEM}
    yield {"type": "info", "name": "📋 User prompt", "text": user_prompt}
    try:
        with client.messages.stream(
            model=model,
            max_tokens=2500,
            system=OFFERS_SYSTEM,
            messages=[{"role": "user", "content": user_prompt}],
        ) as stream:
            msg = stream.get_final_message()
    except Exception as e:  # noqa: BLE001
        yield {"type": "error", "message": f"Claude API error: {e}"}
        return

    report = "".join(b.text for b in msg.content if b.type == "text")
    usage = _usage(msg)
    if _CYRILLIC.search(report):
        yield {"type": "info", "name": "English language check",
               "text": "The draft contains Russian text; rewriting it in English."}
        try:
            with client.messages.stream(
                model=model,
                max_tokens=3000,
                system=OFFERS_TRANSLATE_SYSTEM,
                messages=[{"role": "user", "content": OFFERS_TRANSLATE_USER.format(report=report)}],
            ) as stream:
                translated = stream.get_final_message()
        except Exception as e:  # noqa: BLE001
            yield {"type": "error", "message": f"Claude API error during English rewrite: {e}"}
            return
        report = "".join(b.text for b in translated.content if b.type == "text")
        for key, value in _usage(translated).items():
            usage[key] += value
        if _CYRILLIC.search(report):
            yield {"type": "error", "message": "Claude could not produce fully English outreach messages. Please regenerate them."}
            return
    yield {"type": "final", "report": report, "usage": usage}
