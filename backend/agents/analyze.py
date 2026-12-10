"""Этап 1 — агент «Анализ базы».

Подключается к таблице → собирает профили → одним вызовом Claude синтезирует
«портрет идеального блогера». Источник данных: Apify (если задан APIFY_TOKEN,
надёжнее и с вовлечённостью) либо анонимный instaloader как запасной. По ходу
yield-ит события трейса, которые эндпоинт транслирует во фронтенд по SSE.
"""

import os
import time

import anthropic

import prompts
from services.sheet import fetch_handles
from services.instagram import fetch_profile, LOGGED_IN
from services import apify

# Пауза между обращениями к Instagram (instaloader-путь) — снижает риск лимита.
FETCH_DELAY_SEC = 1.5


def _ru_number(value):
    """Format numeric values with Russian grouping and decimal separators."""
    return f"{value:,}".replace(",", " ").replace(".", ",")


def _format_profiles(profiles: list) -> str:
    """Собирает читаемый блок из успешно прочитанных профилей для промпта."""
    blocks = []
    for p in profiles:
        lines = [f"@{p.username}  (https://www.instagram.com/{p.username}/)"]
        if p.full_name:
            lines.append(f"  name: {p.full_name}")
        if p.category:
            lines.append(f"  category: {p.category}")
        lines.append(f"  followers: {_ru_number(p.followers)}, posts: {_ru_number(p.posts)}")
        if p.engagement_rate:
            lines.append(
                f"  engagement: {_ru_number(p.engagement_rate)}% "
                f"(≈{_ru_number(p.avg_likes)} likes, {_ru_number(p.avg_comments)} comments per post)"
            )
        if p.external_url:
            lines.append(f"  bio link: {p.external_url}")
        if p.biography:
            lines.append(f"  bio: {p.biography.strip()}")
        if p.sample_captions:
            joined = " | ".join(c.replace(chr(10), " ") for c in p.sample_captions)
            lines.append(f"  sample captions: {joined}")
        blocks.append("\n".join(lines))
    return "\n\n".join(blocks)


def _collect_apify(handles):
    """Сбор через Apify — один запуск актора на весь список. Генератор событий;
    последним yield-ит ('collected', список ProfileData)."""
    yield {"type": "node", "name": "Collecting profiles (Apify)"}
    yield {"type": "info", "name": "Apify: starting actor",
           "text": f"instagram-profile-scraper for {_ru_number(len(handles))} profiles. "
           "The Apify actor may take 1–3 minutes…"}
    try:
        by_user, raw = apify.fetch_base_profiles(handles)
    except Exception as e:  # noqa: BLE001
        yield {"type": "error", "message": f"Apify error: {e}"}
        yield ("collected", None)
        return

    # Диагностика: сколько записей вернул актор и какие в них поля
    diag = f"Actor returned {_ru_number(len(raw))} records; recognized profiles: {_ru_number(len(by_user))}."
    if raw:
        first = raw[0]
        if isinstance(first, dict):
            diag += " First record fields: " + ", ".join(sorted(first.keys())[:20])
    yield {"type": "info", "name": "Apify: diagnostics", "text": diag}

    collected = []
    for h in handles:
        p = by_user.get(h)
        if p and p.ok:
            collected.append(p)
            out = f"@{h}: {_ru_number(p.followers)} followers, {_ru_number(p.posts)} posts"
            if p.engagement_rate:
                out += f", ER {_ru_number(p.engagement_rate)}%"
            if p.biography:
                out += f"\nbio: {p.biography.strip()[:200]}"
            yield {"type": "tool_result", "name": "apify", "output": out}
        else:
            reason = p.error if p else "not returned by Apify"
            yield {"type": "info", "name": f"@{h} — unavailable", "text": reason}
    yield ("collected", collected)


def _collect_instaloader(handles):
    """Запасной сбор — анонимный instaloader, по одному профилю с паузой."""
    yield {"type": "node", "name": "Collecting profiles (instaloader)"}
    if LOGGED_IN:
        yield {"type": "info", "name": "Instagram: signed in",
               "text": "Collecting through a saved session."}
    else:
        yield {"type": "info", "name": "Instagram: anonymous",
               "text": "Neither APIFY_TOKEN nor an Instagram session (IG_USERNAME) is set. "
               "Instagram may reject requests (429)."}
    collected = []
    for h in handles:
        yield {"type": "tool_call", "name": "instaloader", "args": {"username": h}}
        data = fetch_profile(h)
        if data.ok:
            collected.append(data)
            out = f"@{h}: {_ru_number(data.followers)} followers, {_ru_number(data.posts)} posts"
            if data.biography:
                out += f"\nbio: {data.biography.strip()[:200]}"
            yield {"type": "tool_result", "name": "instaloader", "output": out}
        else:
            yield {"type": "info", "name": f"@{h} — unavailable", "text": data.error}
        time.sleep(FETCH_DELAY_SEC)
    yield ("collected", collected)


def run(model: str, lang: str = "en"):
    P = prompts.pack(lang)
    """Генератор событий трейса этапа 1."""
    sheet_id = os.environ.get("SHEET_ID", "")
    sheet_gid = os.environ.get("SHEET_GID", "0")

    # 1. Подключение к таблице
    yield {"type": "node", "name": "Connecting to Google Sheet"}
    try:
        handles = fetch_handles(sheet_id, sheet_gid)
    except Exception as e:  # noqa: BLE001
        yield {"type": "error", "message": f"Could not read Google Sheet: {e}"}
        return
    yield {
        "type": "tool_result",
        "name": "google_sheet",
        "output": f"Found {_ru_number(len(handles))} handles: " + ", ".join("@" + h for h in handles),
    }

    # 2. Сбор профилей — Apify приоритетнее, instaloader как запасной
    collector = _collect_apify(handles) if apify.has_token() else _collect_instaloader(handles)
    collected = []
    for ev in collector:
        if isinstance(ev, tuple) and ev[0] == "collected":
            collected = ev[1] or []
        else:
            yield ev

    yield {
        "type": "info",
        "name": "Collection complete",
        "text": f"Read {_ru_number(len(collected))} of {_ru_number(len(handles))} profiles "
        f"(unavailable: {_ru_number(len(handles) - len(collected))}).",
    }

    if not collected:
        yield {"type": "error", "message": "Could not read any profiles. "
               "Check APIFY_TOKEN or try again later."}
        return

    # 3. Синтез портрета через Claude
    yield {"type": "node", "name": "Building ideal blogger profile (Claude)"}
    user_prompt = P.ANALYZE_USER.format(
        collected=len(collected), total=len(handles),
        profiles=_format_profiles(collected),
    )
    yield {"type": "info", "name": "📋 System prompt", "text": P.ANALYZE_SYSTEM}
    yield {"type": "info", "name": "📋 User prompt", "text": user_prompt}
    try:
        report, usage = synthesize_portrait(model, collected, len(handles), lang)
    except Exception as e:  # noqa: BLE001
        yield {"type": "error", "message": f"Claude API error: {e}"}
        return
    yield {"type": "final", "report": report, "usage": usage}


def synthesize_portrait(model, collected, total, lang: str = "en"):
    """Один вызов Claude → «портрет». Стриминг + таймаут, чтобы не зависало.
    Переиспользуется этапом 2, если портрет не передан из интерфейса.

    Язык передаётся явно: функция верхнего уровня и промпты из run() ей не видны."""
    P = prompts.pack(lang)
    client = anthropic.Anthropic(
        api_key=os.environ.get("ANTHROPIC_API_KEY"), timeout=90.0, max_retries=1
    )
    user_prompt = P.ANALYZE_USER.format(
        collected=len(collected),
        total=total,
        profiles=_format_profiles(collected),
    )
    with client.messages.stream(
        model=model,
        max_tokens=2000,
        system=P.ANALYZE_SYSTEM,
        messages=[{"role": "user", "content": user_prompt}],
    ) as stream:
        msg = stream.get_final_message()
    report = "".join(b.text for b in msg.content if b.type == "text")
    usage = {
        "input_tokens": msg.usage.input_tokens,
        "output_tokens": msg.usage.output_tokens,
        "cache_read": getattr(msg.usage, "cache_read_input_tokens", 0) or 0,
        "cache_creation": getattr(msg.usage, "cache_creation_input_tokens", 0) or 0,
    }
    return report, usage
