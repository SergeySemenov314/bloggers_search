"""Этап 2 — агент «Поиск новых».

Берёт «портрет» из этапа 1 → собирает кандидатов из relatedProfiles базы (то,
что Instagram считает похожими аккаунтами) → добирает по ним реальные данные
через Apify → Claude отбирает 3–5 лучших под портрет с обоснованием.
"""

import os
from collections import Counter

import anthropic

import prompts
from services.sheet import fetch_handles
from services import apify
from agents.analyze import _format_profiles, _ru_number, synthesize_portrait

# Нишевые хэштеги (из портрета базы): маркетплейс-находки, женский стиль, WB/Ozon.
HASHTAGS = [
    "находкивайлдберриз",
    "wildberriesнаходки",
    "образыwb",
    "озоннаходки",
    "стильныеобразы",
    "вайлдберриз",
]
POSTS_PER_HASHTAG = 30  # сколько постов тянуть по каждому хэштегу
TOP_CANDIDATES = 15     # сколько топ-кандидатов добирать данными
MIN_FOLLOWERS = 1000    # отсев мелких/неактивных после скрейпа
MIN_POSTS = 3

# Маркеры магазинов/брендов в нике — отсеиваем ДО скрейпа (это не блогеры,
# и заодно экономим платные запросы Apify).
_SHOP_MARKERS = (
    "shop", "store", "official", "market", "brand", "optom", "_opt",
    "магазин", "dostavka", "sale", ".ru", "_ru",
)


def _looks_like_shop(username: str) -> bool:
    u = username.lower()
    return any(m in u for m in _SHOP_MARKERS)


def _candidates_from_posts(posts, exclude: set) -> Counter:
    """Считает авторов постов по хэштегам. Чем чаще автор попадается в нишевых
    хэштегах — тем сильнее сигнал, что он в нужной теме."""
    counter: Counter = Counter()
    for post in posts:
        if not isinstance(post, dict):
            continue
        u = (post.get("ownerUsername") or "").strip().lower()
        if u and u not in exclude:
            counter[u] += 1
    return counter


def run(model: str, portrait: str | None = None, lang: str = "en"):
    P = prompts.pack(lang)
    """Генератор событий трейса этапа 2."""
    sheet_id = os.environ.get("SHEET_ID", "")
    sheet_gid = os.environ.get("SHEET_GID", "0")

    # 1. Таблица
    yield {"type": "node", "name": "Connecting to Google Sheet"}
    try:
        handles = fetch_handles(sheet_id, sheet_gid)
    except Exception as e:  # noqa: BLE001
        yield {"type": "error", "message": f"Could not read Google Sheet: {e}"}
        return

    # 2. Данные базы (из кэша Apify — бесплатно)
    yield {"type": "node", "name": "Loading source database (Apify cache)"}
    if not apify.has_token():
        yield {"type": "error", "message": "APIFY_TOKEN is not set; stage 2 requires Apify."}
        return
    try:
        base_by_user, base_raw = apify.fetch_base_profiles(handles)
    except Exception as e:  # noqa: BLE001
        yield {"type": "error", "message": f"Apify error (source database): {e}"}
        return
    base_ok = [p for p in base_by_user.values() if p.ok]
    yield {"type": "info", "name": "Source database loaded",
           "text": f"Profiles with data: {_ru_number(len(base_ok))}."}

    # 3. Кандидаты — поиск по нишевым хэштегам
    yield {"type": "node", "name": "Finding candidates by hashtag (Apify)"}
    yield {"type": "info", "name": "Hashtags",
           "text": "Searching post authors for: " + ", ".join("#" + h for h in HASHTAGS)
           + " (cached or approximately 1–2 minutes)…"}
    try:
        posts = apify.fetch_hashtag_posts(HASHTAGS, POSTS_PER_HASHTAG)
    except Exception as e:  # noqa: BLE001
        yield {"type": "error", "message": f"Apify error (hashtags): {e}"}
        return
    # Исключаем всех, кто уже в нашей базе (и по нику из таблицы, и по факту
    # спарсенных профилей) — нормализуем @ и регистр, чтобы ничего не просочилось.
    norm = lambda u: (u or "").strip().lstrip("@").lower()  # noqa: E731
    exclude = {norm(h) for h in handles} | {norm(p.username) for p in base_ok}
    counter = _candidates_from_posts(posts, exclude)
    if not counter:
        yield {"type": "error", "message": "No candidates found for these hashtags. "
               "Try different hashtags."}
        return

    # Журнал показанных: исключаем уже выданных в прошлых прогонах, чтобы курсор
    # двигался по пулу и поднимал СЛЕДУЮЩИХ авторов (без новых запросов Apify).
    shown = apify.load_shown()

    def _pick_top(skip: set) -> list:
        """Топ-кандидаты по частоте, минус магазины и минус `skip`."""
        picked = []
        for u, _cnt in counter.most_common():
            if u in skip or _looks_like_shop(u):
                continue
            picked.append(u)
            if len(picked) >= TOP_CANDIDATES:
                break
        return picked

    top = _pick_top(exclude | shown)
    # Пул пройден до конца (новых авторов не осталось) — сбрасываем журнал и
    # начинаем цикл заново по тому же кэшу.
    if not top and shown:
        apify.reset_shown()
        shown = set()
        yield {"type": "info", "name": "Candidate history reset",
               "text": "All cached authors have been shown; starting again."}
        top = _pick_top(exclude)
    preview = ", ".join(f"@{u}×{counter[u]}" for u in top[:10])
    yield {"type": "tool_result", "name": "hashtag_search",
           "output": f"Posts collected: {_ru_number(len(posts))}. Unique authors: "
           f"{_ru_number(len(counter))}. After excluding stores, selecting the top "
           f"{_ru_number(len(top))} by frequency:\n{preview}"}

    # 4. Добор данных по кандидатам (Apify, кэшируется)
    yield {"type": "node", "name": "Collecting candidate details (Apify)"}
    yield {"type": "info", "name": "Apify",
           "text": f"Collecting data for {_ru_number(len(top))} candidates "
           "(cached or approximately 1–2 minutes)…"}
    try:
        cand_by_user, _ = apify.fetch_profiles(top)
    except Exception as e:  # noqa: BLE001
        yield {"type": "error", "message": f"Apify error (candidates): {e}"}
        return
    # Гарантированно исключаем тех, кто уже в базе (страховка поверх отсева выше)
    scraped = [p for p in cand_by_user.values()
               if p.ok and norm(p.username) not in exclude]
    # Отсев мелких/неактивных — чтобы Claude выбирал из чистого пула
    candidates = [p for p in scraped
                  if p.followers >= MIN_FOLLOWERS and p.posts >= MIN_POSTS]
    passed = {p.username for p in candidates}
    for p in scraped:
        out = f"@{p.username}: {_ru_number(p.followers)} followers"
        if p.engagement_rate:
            out += f", ER {_ru_number(p.engagement_rate)}%"
        if p.username not in passed:
            out += "  — excluded (small or inactive)"
        yield {"type": "tool_result", "name": "apify", "output": out}
    if not candidates:
        candidates = scraped  # фильтр убрал всех — отдаём что есть
    if not candidates:
        yield {"type": "error", "message": "Could not retrieve data for any candidate. "
               "Try again later."}
        return

    # 5. Портрет: из этапа 1 или синтезируем на месте
    if not portrait or not portrait.strip():
        yield {"type": "node", "name": "No profile supplied; building one"}
        try:
            portrait, _ = synthesize_portrait(model, base_ok, len(handles), lang)
        except Exception as e:  # noqa: BLE001
            yield {"type": "error", "message": f"Claude error (profile): {e}"}
            return

    # 6. Отбор Claude
    yield {"type": "node", "name": "Selecting candidates (Claude)"}
    client = anthropic.Anthropic(
        api_key=os.environ.get("ANTHROPIC_API_KEY"), timeout=90.0, max_retries=1
    )
    user_prompt = P.SEARCH_USER.format(
        portrait=portrait.strip(),
        candidates=_format_profiles(candidates),
    )
    yield {"type": "info", "name": "📋 System prompt", "text": P.SEARCH_SYSTEM}
    yield {"type": "info", "name": "📋 User prompt", "text": user_prompt}
    try:
        with client.messages.stream(
            model=model,
            max_tokens=2500,
            system=P.SEARCH_SYSTEM,
            messages=[{"role": "user", "content": user_prompt}],
        ) as stream:
            msg = stream.get_final_message()
    except Exception as e:  # noqa: BLE001
        yield {"type": "error", "message": f"Claude API error: {e}"}
        return

    report = "".join(b.text for b in msg.content if b.type == "text")
    # Двигаем курсор: помечаем выданных кандидатов показанными, чтобы в следующий
    # раз из того же кэша поднялись следующие авторы.
    apify.add_shown(top)
    usage = {
        "input_tokens": msg.usage.input_tokens,
        "output_tokens": msg.usage.output_tokens,
        "cache_read": getattr(msg.usage, "cache_read_input_tokens", 0) or 0,
        "cache_creation": getattr(msg.usage, "cache_creation_input_tokens", 0) or 0,
    }
    yield {"type": "final", "report": report, "usage": usage}
