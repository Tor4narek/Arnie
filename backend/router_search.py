"""Narrow web lookup for router models on manufacturer sites."""
import re
import xml.etree.ElementTree as ET
from urllib.parse import urlsplit

import grpc
from yandex.cloud.searchapi.v2 import search_query_pb2, search_service_pb2, search_service_pb2_grpc

BRANDS = {
    'tp-link': 'tp-link.com', 'tplink': 'tp-link.com', 'keenetic': 'keenetic.com',
    'asus': 'asus.com', 'd-link': 'dlink.com', 'dlink': 'dlink.com',
    'tenda': 'tendacn.com', 'cudy': 'cudy.com', 'mikrotik': 'mikrotik.com',
    'huawei': 'huawei.com', 'zyxel': 'zyxel.com', 'mercusys': 'mercusys.com',
    'netgear': 'netgear.com', 'xiaomi': 'mi.com',
}
BRAND_RE = re.compile(r'(?<![\w-])(' + '|'.join(map(re.escape, BRANDS)) + r')(?![\w-])\s+([A-Za-z][A-Za-z0-9-]{0,25}(?:\s+[A-Za-z]{0,5}\d[A-Za-z0-9-]{0,15})?)', re.I)
ROUTER_WORDS = re.compile(r'роутер|маршрутизатор|router', re.I)


def detect_router(text, router_context=False):
    if not isinstance(text, str) or not (router_context or ROUTER_WORDS.search(text)):
        return None
    if re.search(r'ноутбук|смартфон|телефон|принтер|laptop|printer', text, re.I) and not ROUTER_WORDS.search(text):
        return None
    # Normalize the model identifier, keeping AC/AX marketing classes separate.
    text = re.sub(r'тп[ -]линк|ти пи линк', 'TP-Link', text, flags=re.I)
    spoken = re.search(r'(?:арчер|аркер|archer)\s+(ви\s*(?:эр|ар)|vr|а|a|эй икс|эй|си|с|c|ax)\s*([а-яё\d ]+)', text, re.I)
    if spoken:
        prefix = spoken[1].lower()
        letter = 'VR' if prefix == 'vr' or prefix.startswith('ви') else {'а':'A', 'a':'A', 'эй':'A', 'си':'C', 'с':'C', 'c':'C', 'эй икс':'AX', 'ax':'AX'}[prefix]
        tokens = spoken[2].lower().split()
        values = []
        for token in tokens:
            if token.isdigit() and not values:
                return ('tp-link.com', 'Archer ' + letter + token)
            if token not in SPOKEN_NUMBERS:
                break
            values.append(SPOKEN_NUMBERS[token])
        if values and len(values)<=2 and (len(values)==1 or values[0]>=20 and values[0]%10==0 and 0<values[1]<10):
            return ('tp-link.com', 'Archer ' + letter + str(sum(values)))
    match = BRAND_RE.search(text)
    if not match:
        known = re.search(r'(?<![\w-])(Archer|Deco)\s+([A-Za-z]{0,5}\d[A-Za-z0-9-]{0,15})(?![\w-])', text, re.I)
        return ('tp-link.com', known.group(1) + ' ' + known.group(2)) if known else None
    model = match.group(2).strip()
    if not re.search(r'\d', model) or re.search(r'\d{7,}', model):
        return None
    return BRANDS[match.group(1).lower()], model


def resolve_router_request(text, history, router_context=False):
    """Resolve a model from the current reply or explicit confirmation of a question."""
    if not isinstance(text, str):
        return None
    previous = next((x.get('content', '') for x in reversed(history[-8:])
                     if isinstance(x, dict) and x.get('role') == 'assistant'), '')
    if not isinstance(previous, str):
        previous = ''
    is_question = bool(re.search(r'роутер|маршрутизатор', previous, re.I) or
                       ((re.search(r'модел', previous, re.I) or BRAND_RE.search(previous)) and re.search(r'WAN|LAN|Wi[- ]?Fi|совместим', previous, re.I)))
    current = detect_router(text, router_context=router_context or is_question)
    if current:
        return current
    if router_context and re.search(r'(?:давай|выбираю|беру|выбрал|выбрала|подключаем|хочу).{0,35}(?:этот тариф|этот вариант)|помоги проверить мой роутер', text, re.I):
        for entry in reversed(history[-20:]):
            if not isinstance(entry, dict) or entry.get('role') != 'user':
                continue
            utterance = entry.get('content', '')
            if not isinstance(utterance, str):
                continue
            if re.search(r'не мой|не использую|нет роутера|роутера нет', utterance, re.I):
                break
            named = detect_router(utterance, router_context=True)
            if named:
                return named
    if not is_question or not re.search(r'назовите|уточните|подтверд|точно|верно|провер|поиск|как на наклейке|\?', previous, re.I):
        return None
    if re.search(r'не\s+(?:точно|верно|мой|та|так|правильно|оставляем|надо|ищи|проверяй)|неверно|неправильно|не\s+эта|(?:^|[,! ]+)нет(?:$|[,! ]+)', text, re.I):
        return None
    if not re.search(r'подтверждаю|это точно|точно как на наклейке|(?:^|[,! ]+)да(?:$|[,! ]+)|давай|верно|вс[её] правильно|оставляем|оставить его|проверь|проверить|найди|поищи|ищи', text, re.I):
        return None
    matches = list(BRAND_RE.finditer(previous))
    if len(matches) != 1:
        return None
    return detect_router(previous, router_context=True)


def parse_router_results(raw, domain, model):
    root = ET.fromstring(raw)
    model_parts = re.findall(r'[A-Za-z]+|\d+', model.lower())
    pattern = re.compile(r'(?<![a-z0-9])' + r'[\s-]*'.join(map(re.escape, model_parts)) + r'(?![a-z0-9])(?!(?:[\s-]+)(?:pro|plus|max|ultra)\b)', re.I)
    results = []
    for doc in root.findall('.//doc'):
        url = doc.findtext('url', '')
        parts = urlsplit(url)
        if parts.scheme != 'https' or (parts.hostname != domain and not (parts.hostname or '').endswith('.' + domain)):
            continue
        title = ' '.join(''.join(doc.find('title').itertext()).split()) if doc.find('title') is not None else ''
        passages = ' '.join(' '.join(''.join(p.itertext()).split()) for p in doc.findall('.//passage'))
        if not pattern.search(title) or not ROUTER_WORDS.search(title + ' ' + passages + ' ' + parts.path):
            continue
        results.append({'url': url, 'title': title[:300], 'snippet': passages[:1800]})
        if len(results) == 3:
            break
    return results


async def search_router(domain, model, api_key, folder):
    if domain not in BRANDS.values() or not re.fullmatch(r'[A-Za-z0-9 -]{2,45}', model):
        raise ValueError('Invalid router model')
    request = search_service_pb2.WebSearchRequest(
        query=search_query_pb2.SearchQuery(search_type=search_query_pb2.SearchQuery.SEARCH_TYPE_RU,
            query_text=f'site:{domain} "{model}" роутер router WAN LAN характеристики',
            family_mode=search_query_pb2.SearchQuery.FAMILY_MODE_MODERATE),
        folder_id=folder, response_format=search_service_pb2.WebSearchRequest.FORMAT_XML,
        max_passages=4, group_spec=search_service_pb2.GroupSpec(
            group_mode=search_service_pb2.GroupSpec.GROUP_MODE_FLAT, groups_on_page=5, docs_in_group=1))
    async with grpc.aio.secure_channel('searchapi.api.cloud.yandex.net:443', grpc.ssl_channel_credentials()) as channel:
        response = await search_service_pb2_grpc.WebSearchServiceStub(channel).Search(
            request, metadata=(('authorization', 'Api-Key ' + api_key),), timeout=15)
    if len(response.raw_data) > 1_000_000:
        raise ValueError('Search response too large')
    return parse_router_results(response.raw_data, domain, model)

# Spoken spellings are kept deliberately narrow so unrelated speech and phone
# numbers are never turned into web queries.
BRAND_ALIASES = {'асус': ('asus.com', 'ASUS'), 'asus': ('asus.com', 'ASUS'),
                 'тп линк': ('tp-link.com', 'TP-Link'), 'тп-линк': ('tp-link.com', 'TP-Link'), 'ти пи линк': ('tp-link.com', 'TP-Link'), 'tp link': ('tp-link.com', 'TP-Link'), 'tp-link': ('tp-link.com', 'TP-Link'),
                 'кинетик': ('keenetic.com', 'Keenetic'), 'keenetic': ('keenetic.com', 'Keenetic'),
                 'тенда': ('tendacn.com', 'Tenda'), 'tenda': ('tendacn.com', 'Tenda'),
                 'куди': ('cudy.com', 'Cudy'), 'cudy': ('cudy.com', 'Cudy')}
SPOKEN_LETTERS = {'а':'A','ц':'C','эй':'A','би':'B','си':'C','ди':'D','и':'E','эф':'F','джи':'G',
                  'эйч':'H','ай':'I','джей':'J','кей':'K','эл':'L','эм':'M','эн':'N',
                  'оу':'O','пи':'P','кью':'Q','ар':'R','эр':'R','эс':'S','ти':'T',
                  'ю':'U','ви':'V','дабл':'W','икс':'X','вай':'Y','зет':'Z'}
SPOKEN_NUMBERS = {'ноль':0,'один':1,'одна':1,'два':2,'две':2,'три':3,'четыре':4,
                  'пять':5,'шесть':6,'семь':7,'восемь':8,'девять':9,'десять':10,
                  'двадцать':20,'тридцать':30,'сорок':40,'пятьдесят':50,
                  'шестьдесят':60,'семьдесят':70,'восемьдесят':80,'девяносто':90,'триста':300,'четыреста':400,'тысяча':1000}


def detect_fuzzy_router(text, history):
    if not isinstance(text, str) or re.search(r'\d{7,}|телефон|адрес|смс|код', text, re.I):
        return None
    last_assistant = next((x.get('content', '') for x in reversed(history[-8:])
                           if isinstance(x, dict) and x.get('role') == 'assistant'), '')
    if not ROUTER_WORDS.search(text) and not ROUTER_WORDS.search(last_assistant):
        return None
    brand = None
    for content in [text] + [x.get('content', '') for x in reversed(history[-8:])
                              if isinstance(x, dict) and x.get('role') == 'user']:
        if not isinstance(content, str):
            continue
        for alias, value in BRAND_ALIASES.items():
            if re.search(r'(?<![\w-])' + re.escape(alias) + r'(?![\w-])', content, re.I):
                brand = value
                break
        if brand:
            break
    if not brand:
        return None
    cleaned = text.lower()
    for alias, value in BRAND_ALIASES.items():
        if value == brand:
            cleaned = re.sub(r'(?<![\w-])' + re.escape(alias) + r'(?![\w-])', ' ', cleaned)
    tokens = re.findall(r'[а-яё]+|[a-z]+|\d+', cleaned)
    allowed_fillers = {'роутер','утер','маршрутизатор','модель','модели','асус','asus','это','у','меня','мой','написано'}
    pieces = []
    i = 0
    while i < len(tokens):
        word = tokens[i]
        if word in allowed_fillers:
            i += 1; continue
        if word in ('арчер', 'archer'):
            pieces.append('ARCHER')
        elif word in SPOKEN_LETTERS:
            pieces.append(SPOKEN_LETTERS[word])
        elif word in SPOKEN_NUMBERS:
            number = SPOKEN_NUMBERS[word]
            if i + 1 < len(tokens) and tokens[i+1] in ('тысяча','тысячи','тысяч') and 1 <= number <= 9:
                i += 1; number *= 1000
            elif number >= 20 and number % 10 == 0 and i + 1 < len(tokens) and 0 < SPOKEN_NUMBERS.get(tokens[i+1], 100) < 10:
                i += 1; number += SPOKEN_NUMBERS[tokens[i]]
            pieces.append(str(number))
        elif re.fullmatch(r'[a-z]{1,12}|\d{1,4}', word):
            pieces.append(word.upper())
        else:
            return None
        i += 1
    model = ''.join(pieces)
    if not 3 <= len(model) <= 24 or not re.search('[A-Z]', model):
        return None
    return brand[0], brand[1], model


def parse_router_candidates(raw, domain, brand, query):
    from difflib import SequenceMatcher
    root = ET.fromstring(raw)
    seen = set(); candidates = []
    # Match model identifiers, never search-result suggestions or adjacent models.
    pattern = re.compile(r'(?<![A-Za-z0-9])(?:Archer[ -]+(?:AX|AC|C|A)|RT|TUF|GT|DSL|XT|XD|AX|AC|WL|DIR|WR|MR)[- ]?[A-Za-z0-9-]*\d[A-Za-z0-9-]*(?![A-Za-z0-9])', re.I)
    normalized_query = re.sub(r'[^A-Z0-9]', '', query.upper())
    for doc in root.findall('.//doc'):
        url = doc.findtext('url', '')
        parts = urlsplit(url)
        if parts.scheme != 'https' or (parts.hostname != domain and not (parts.hostname or '').endswith('.'+domain)):
            continue
        title_node = doc.find('title')
        title = ' '.join(''.join(title_node.itertext()).split()) if title_node is not None else ''
        if not ROUTER_WORDS.search(title + ' ' + parts.path):
            continue
        matches = list(pattern.finditer(title))
        archer_matches = [m for m in matches if m.group(0).lower().startswith('archer') and domain == 'tp-link.com']
        for match in (archer_matches or matches):
            raw_model = match.group(0)
            model = ('Archer ' + re.sub(r'^Archer[ -]+', '', raw_model, flags=re.I).upper()) if raw_model.lower().startswith('archer') else raw_model.upper().replace(' ', '-')
            normalized = re.sub(r'[^A-Z0-9]', '', model.upper())
            query_digits = re.findall(r'\d+', normalized_query)
            model_digits = re.findall(r'\d+', normalized)
            if any(len(digits) >= 4 for digits in query_digits) and query_digits != model_digits:
                continue
            score = SequenceMatcher(None, normalized_query, normalized).ratio()
            if score < .78 or normalized in seen:
                continue
            seen.add(normalized)
            candidates.append((score, {'brand': brand, 'model': model, 'url': url}))
    return [item for _, item in sorted(candidates, key=lambda x: -x[0])[:3]]


async def search_router_candidates(domain, brand, model, api_key, folder):
    if domain not in BRANDS.values() or not re.fullmatch(r'[A-Z0-9]{3,24}', model):
        raise ValueError('Invalid router candidate query')
    request = search_service_pb2.WebSearchRequest(
        query=search_query_pb2.SearchQuery(search_type=search_query_pb2.SearchQuery.SEARCH_TYPE_RU,
            query_text=f'site:{domain} router {model}', family_mode=search_query_pb2.SearchQuery.FAMILY_MODE_MODERATE),
        folder_id=folder, response_format=search_service_pb2.WebSearchRequest.FORMAT_XML, max_passages=2,
        group_spec=search_service_pb2.GroupSpec(group_mode=search_service_pb2.GroupSpec.GROUP_MODE_FLAT,
                                               groups_on_page=10, docs_in_group=1))
    async with grpc.aio.secure_channel('searchapi.api.cloud.yandex.net:443', grpc.ssl_channel_credentials()) as channel:
        response = await search_service_pb2_grpc.WebSearchServiceStub(channel).Search(
            request, metadata=(('authorization', 'Api-Key ' + api_key),), timeout=15)
    if len(response.raw_data) > 1_000_000:
        raise ValueError('Search response too large')
    return parse_router_candidates(response.raw_data, domain, brand, model)


def verified_router_facts(sources):
    """Extract only unambiguous port data stated together in one source."""
    for source in sources:
        snippet = source.get('snippet', '')
        if not isinstance(snippet, str):
            continue
        wan = re.search(r'\b(?:one|1)\s+gigabit\s+wan\s+ports?\b|\bWAN\s*[:—-]?\s*(?:10/100/1000\s*(?:Mbps|Мбит/с)|1\s*(?:Gbps|Гбит/с))', snippet, re.I)
        lan = re.search(r'\b(four|4)\s+gigabit\s+lan\s+ports?\b|\bLAN\s*[:—-]?\s*(?:10/100/1000\s*(?:Mbps|Мбит/с)|1\s*(?:Gbps|Гбит/с))', snippet, re.I)
        if not (wan and lan):
            continue
        title = str(source.get('title', ''))
        revision = re.search(r'\(([A-Z]{2})\)\s*(\d+(?:\.\d+)*)', title)
        return {'wan_mbps': 1000, 'lan_mbps': 1000, 'lan_count': 4 if lan.group(1) else None,
                'revision': f'{revision.group(1)} {revision.group(2)}' if revision else '',
                'url': source.get('url', '')}
    return None


def router_facts_message(model, facts, selected_tariff):
    revision = facts.get('revision')
    source_label = f'для версии {revision}' if revision else 'по странице производителя'
    text = f'Нашёл характеристики {model} {source_label}: WAN — 1 Гбит/с, LAN — 1 Гбит/с.'
    speed = (selected_tariff.get('speed_mbits') or selected_tariff.get('speed_mbps')) if isinstance(selected_tariff, dict) else None
    try:
        speed = float(speed)
    except (TypeError, ValueError):
        speed = 0
    if 0 < speed <= min(facts['wan_mbps'], facts['lan_mbps']):
        text += f' Для тарифа до {speed:g} Мбит/с проводных портов достаточно, если версия вашего роутера совпадает с источником.'
    elif speed > min(facts['wan_mbps'], facts['lan_mbps']):
        text += f' Порты могут ограничивать тариф до {speed:g} Мбит/с, если версия роутера совпадает с источником.'
    else:
        text += ' Для сравнения выберите тариф.'
    return text + ' Сверьте аппаратную ревизию на наклейке; скорость по Wi-Fi зависит от условий.'


