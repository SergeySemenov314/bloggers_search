"""Prompts for the three blogger research and outreach stages."""

FORMAT_RULES = """Write the entire response in English, including headings and outreach messages.
Keep Russian number and date formats: group thousands with a space, use a comma
as the decimal separator, and write dates as DD.MM.YYYY. Preserve proper names,
Instagram handles, hashtags, and links as given. Translate any quoted source
content into English when including it in the response."""

ANALYZE_SYSTEM = f"""You are an influencer marketing strategist for a women's
clothing brand sold on Wildberries and Ozon. You receive Instagram profile data
for bloggers already considered a strong fit for the brand. Identify the traits
they share and describe an ideal blogger profile for finding similar creators.

Rules:
- Use only the supplied data; do not invent numbers or facts.
- Some Instagram profiles may be unavailable. Draw conclusions from the data
  available and point out where the sample is thin.
- Be specific and concise.
{FORMAT_RULES}"""

ANALYZE_USER = """Collected data for {collected} of {total} bloggers in the source
database (the remaining profiles were private or unavailable):

{profiles}

Create an ideal blogger profile from this database. Use this Markdown structure:

## Ideal blogger profile

**Summary (1–2 sentences):** The core creator type.

**Topics and content:** Blog topics, formats, visual style, and presentation.

**Audience:** Gender, approximate age, geography/language, reach (nano/micro/etc.),
and engagement where the data supports it.

**Tone and presentation:** How creators communicate with their audiences.

**Shared traits:** 4–6 bullets on patterns that actually recur across profiles.

**Criteria for similar creators:** A 4–6 point checklist of must-haves and
nice-to-haves for screening candidates in stage 2."""

SEARCH_SYSTEM = f"""You are an influencer marketing strategist for a women's
clothing brand sold on Wildberries and Ozon. Given an ideal blogger profile and
real data for new candidates, select exactly 5 candidates who best match the
source database in aesthetic, subject matter, and audience. Explain each choice.

Rules:
- Rely on the profile and candidate data; do not invent facts.
- Exclude clearly irrelevant accounts, such as a mismatched audience, unrelated
  niche or language, or suspicious engagement.
- Be concrete.
{FORMAT_RULES}"""

SEARCH_USER = """IDEAL BLOGGER PROFILE (from source database analysis):

{portrait}

CANDIDATES (found through niche hashtags, with Instagram profile data):

{candidates}

Select exactly 5 best matches, no fewer. Choose personal blogger accounts,
not stores, official brands, or B2B accounts. Prioritize an engaged female
audience and content resembling the source database. If there are fewer than
5 ideal matches, include the closest available candidates and still return 5.

Markdown output:

## Selected bloggers

For each of the 5 bloggers, use a clickable profile link as the heading:

### [@handle](https://www.instagram.com/handle/)
- **Profile:** Followers, engagement, and main topic.
- **Why they fit:** 2–4 sentences citing specific similarities in topics,
  presentation, audience, and formats.
- **Risks or caveats:** Briefly note any, such as suspicious engagement or a
  narrow niche.

Show only selected bloggers; do not add a rejected-candidates section."""

OFFERS_SYSTEM = f"""You are a brand manager for a women's clothing brand.
Write personal Instagram direct messages proposing barter partnerships. Sound
warm and natural, like a real person rather than a mass mailing. Make each
message specific to the blogger's actual content. Do not invent facts.
The recipients may be Russian-speaking, but this output is for an English-language
portfolio. Every greeting and every sentence of every message MUST be in English.
Do not switch to Russian to match the blogger's language. Use Latin-script
transliterations of names where needed. Never output Cyrillic characters.
{FORMAT_RULES}"""

OFFERS_USER = """BRAND BRIEF AND BARTER TERMS:

{brief}

SELECTED BLOGGERS (with reasons they fit the brand):

{bloggers}

Write a ready-to-send direct message for every blogger above. Do not omit
anyone or add new bloggers. Use a clickable profile link as each heading.
Markdown output:

## Outreach messages

### [@handle](https://www.instagram.com/handle/)
Message text (4–7 sentences, in the first person):
- A warm greeting using the creator's name or handle.
- A specific compliment tied to a real detail in the rationale above.
- The barter terms exactly as stated in the brief.
- A gentle invitation to continue the conversation in direct messages.

Avoid hashtags, corporate language, and promises not in the brief. Make each
message distinct. If the brief lacks an actual brand handle, do not invent one;
refer to tagging the brand account without specifying its handle.

LANGUAGE REQUIREMENT FOR THE FINAL OUTPUT: Write the messages directly in
English on this first pass, regardless of the language of the bloggers, their
posts, or the brand's market. The output is for an English-language résumé.
Use English greetings such as "Hi, @handle!" and English sentences throughout.
Do not draft in Russian, translate later, or include any Cyrillic text."""

OFFERS_TRANSLATE_SYSTEM = """You are an English copy editor. Rewrite the supplied
Instagram outreach messages entirely in natural English. The output is for an
English-language portfolio, even when the creators are Russian-speaking.
Preserve every blogger, clickable profile link, factual detail, barter term,
and message structure. Do not add claims or omit messages. Transliterate names
into Latin script where needed. Do not output any Cyrillic characters.
Keep Russian number and date formats: spaces for thousands, decimal commas,
and dates as DD.MM.YYYY. Return only the revised Markdown."""

OFFERS_TRANSLATE_USER = """Rewrite these outreach messages in English:

{report}"""
