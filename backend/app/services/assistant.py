"""The pilgrim assistant.

Built-in answers in English and Hindi work offline from the project's own data.
With TRINETRA_GEMINI_API_KEY set, Gemini words the answer in any language from the
same facts, and the built-in answer is the fallback. Messages that look like an
emergency get a fixed answer and are not sent to Gemini.
"""

import logging
import re

import httpx

from ..config import get_settings
from . import conditions, places
from .emergencies import ANSWERS, is_emergency, language_of, plain
from .http_cache import SourceUnavailable

logger = logging.getLogger(__name__)
NUMBERS = "112 (all emergencies), 108 (ambulance), 100 (police), 101 (fire), 1098 (lost children)"

GEMINI_SECONDS = 8  # then the built-in answer is shown

KEYWORDS = {
    "lost": "lost missing separated find child khoya खो गया गयी गई गुम लापता बिछड़ हरवल हरवला हरवली",
    "family": "family track tracking members group परिवार कुटुंब",
    "weather": "weather rain temperature hot cold storm wind fog flood river मौसम बारिश तापमान गर्मी ठंड "
               "बाढ़ नदी हवामान पाऊस",
    "problem": "broken leaking dirty garbage problem complaint report blocked damaged wire theft harassment "
               "शिकायत समस्या गंदगी टूटा तक्रार",
    "crowd": "crowd crowded busy rush stampede भीड़ गर्दी",
    "hospital": "hospital doctor clinic medicine pharmacy medical अस्पताल डॉक्टर दवा रुग्णालय",
    "toilets": "toilet toilets washroom bathroom शौचालय",
    "water": "water drinking thirsty पानी पाणी",
    "worship": "temple mandir ghat darshan bath bathing snan मंदिर घाट दर्शन स्नान",
    "route": "route way reach direction directions map go walk रास्ता मार्ग नक्शा कैसे",
}
# The same topics in the other languages. Parts of words, because endings vary a lot.
STEMS = {
    "lost": "হারি নিখোঁজ తప్పిపో காணவில்லை காணாமல் ખોવા ગુમ ಕಳೆದುಹೋ ಕಾಣೆ കാണാതാ കാണാനില്ല ਗੁੰਮ ਗੁਆਚ گم_ہو گمشدہ کھو_گ",
    "weather": "আবহাওয়া বৃষ্টি বাতাসের_মান వాతావరణ వర్షం வானிலை மழை காற்றின்_தர હવામાન વરસાદ ಹವಾಮಾನ ಮಳೆ കാലാവസ്ഥ മഴ ਮੌਸਮ ਮੀਂਹ موسم بارش",
    "crowd": "ভিড় జనం రద్దీ கூட்ட ભીડ ಜನಸಂದಣಿ തിരക്ക് ਭੀੜ بھیڑ ہجوم",
    "hospital": "হাসপাতাল ডাক্তার ఆసుపత్రి డాక్టర్ மருத்துவ હોસ્પિટલ ડૉક્ટર ಆಸ್ಪತ್ರೆ ವೈದ್ಯ ആശുപത്രി ഡോക്ടർ ਹਸਪਤਾਲ ਡਾਕਟਰ ہسپتال ڈاکٹر",
    "toilets": "টয়লেট শৌচাগার టాయిలెట్ మరుగుదొడ్డి கழிப்பறை கழிவறை શૌચાલય ಶೌಚಾಲಯ ശൗചാലയ ടോയ്‌ലറ്റ് ਪਖਾਨਾ ਟਾਇਲਟ بیت_الخلا ٹوائلٹ",
    "water": "পানীয়_জল খাবার_জল తాగునీ మంచినీ குடிநீர் પીવાનું ಕುಡಿಯುವ_ನೀರು കുടിവെള്ള ਪਾਣੀ پینے_کا_پانی",
}
PAGES = {
    "emergency": "/sos", "lost": "/lost-found", "family": "/family", "weather": "/conditions",
    "problem": "/report", "crowd": "/map", "hospital": "/map?show=hospital", "toilets": "/map?show=toilets",
    "water": "/map?show=water", "worship": "/map?show=worship", "route": "/map",
}
TEXT = {
    "en": {
        "lost": "Open the Lost & Found page in Trinetra and report the missing "
                "person with a clear face photo. It is compared "
                "with found people and camera footage. For a child, also call 1098 or 112 now.",
        "family": "Open the Family page in Trinetra, create a group and share its "
                  "code. Everyone who shares their location "
                  "appears on one map, and you are told when someone is too far away.",
        "route": "Open the map, choose where you are and where you want to go. Less crowded routes come first.",
        "problem": "Open the Report a problem page in Trinetra, choose what is wrong "
                   "and send it. The control room checks it and sends "
                   "someone. If anyone is in danger, call 112 first.",
        "crowd_none": "No camera has reported crowd levels in the past 30 minutes, so I cannot say how busy it is.",
        "crowd": "Latest crowd levels: {list}.", "none": "I could not find any listed nearby.",
        "nearby": "Closest to {event}: {list}. Open the map for directions.",
        "weather": "Now {summary}, {temperature:.0f} °C, feels like {feels_like:.0f} °C. Next 12 hours: {reason}.",
        "unavailable": "That information is not reachable right now. Please try again shortly.",
        "help": "I can help with emergencies, lost people, family tracking, weather, crowds, hospitals, "
                "toilets, drinking water, temples and routes. What do you need? "
                "In danger, call 112, or 108 for an ambulance.",
        "unnamed": "unnamed place",
    },
    "hi": {
        "lost": "Lost & Found पेज खोलें और चेहरे की साफ फोटो के साथ रिपोर्ट करें। फोटो का मिलान मिले हुए लोगों "
                "और कैमरों से होता है। बच्चा खोया हो तो अभी 1098 या 112 पर कॉल करें।",
        "family": "Family पेज पर समूह बनाएं और उसका कोड परिवार को दें। लोकेशन साझा करने वाले सभी सदस्य एक "
                  "नक्शे पर दिखेंगे और कोई दूर जाए तो सूचना मिलेगी।",
        "route": "नक्शा खोलें, अपनी जगह और मंज़िल चुनें। कम भीड़ वाला रास्ता पहले दिखता है।",
        "problem": "Report a problem पेज खोलें, समस्या चुनें और भेजें। नियंत्रण कक्ष जांच करके किसी को भेजता है। "
                   "किसी को खतरा हो तो पहले 112 पर कॉल करें।",
        "crowd_none": "पिछले 30 मिनट में किसी कैमरे से भीड़ की जानकारी नहीं आई है।",
        "crowd": "भीड़ का ताज़ा स्तर: {list}।", "none": "पास में कोई दर्ज जगह नहीं मिली।",
        "nearby": "{event} के सबसे पास: {list}। रास्ते के लिए नक्शा खोलें।",
        "weather": "अभी तापमान {temperature:.0f} °C है, महसूस {feels_like:.0f} °C।",
        "unavailable": "यह जानकारी अभी उपलब्ध नहीं है। थोड़ी देर बाद फिर कोशिश करें।",
        "help": "मैं आपातकाल, खोए लोग, परिवार, मौसम, भीड़, अस्पताल, शौचालय, पीने का पानी, मंदिर और रास्ते में "
                "मदद कर सकता हूं। आपको क्या चाहिए? खतरा हो तो 112 पर, एम्बुलेंस के लिए 108 पर कॉल करें।",
        "unnamed": "बिना नाम की जगह",
    },
}
HINDI_LEVELS = {"low": "कम", "moderate": "मध्यम", "high": "ज़्यादा", "critical": "बहुत ज़्यादा"}


def detect_topic(message: str) -> str | None:
    if is_emergency(message):
        return "emergency"  # an injury outranks everything else in the message
    joined = f" {' '.join(re.split(r'[^\w\u0900-\u097f]+', message.lower()))} "
    scores = {
        topic: sum(f" {keyword} " in joined for keyword in keywords.split())
        for topic, keywords in KEYWORDS.items()
    }
    text = plain(message)
    for topic, stems in STEMS.items():
        scores[topic] += sum(stem.replace("_", " ") in text for stem in plain(stems).split())
    topic = max(scores, key=lambda name: scores[name])  # ties go to the more urgent topic
    return topic if scores[topic] else None


def built_in(topic: str | None, language: str) -> str:
    if topic == "emergency":
        return ANSWERS.get(language, ANSWERS["en"])
    text = TEXT["hi" if language == "hi" else "en"]
    if topic is None:
        return text["help"]
    if topic in ("lost", "family", "route", "problem"):
        return text[topic]
    try:
        if topic == "weather":
            data = conditions.weather()
            _, reason = conditions.weather_risk(data)
            now = {**data["now"], "summary": data["now"]["summary"].lower()}
            return text["weather"].format(**now, reason=reason[0].lower() + reason[1:])
        if topic == "crowd":
            zones = [z for z in conditions.crowd()["zones"] if z["level"]]
            levels = HINDI_LEVELS if language == "hi" else {}
            listing = ", ".join(f"{z['name']} {levels.get(z['level'], z['level'])}" for z in zones)
            return text["crowd"].format(list=listing) if zones else text["crowd_none"]
        found = places.nearby(topic)[:3]
        listing = ", ".join(f"{p['name'] or text['unnamed']} ({p['distance_km']} km)" for p in found)
        event = "Sangam" if language != "hi" else "संगम"
        return text["nearby"].format(event=event, list=listing) if found else text["none"]
    except SourceUnavailable:
        return text["unavailable"]


def _facts(topic: str | None) -> str:
    """What Gemini may use. Without a clear topic it gets an overview, so it can still answer in any language."""
    if topic == "weather":
        return f"{built_in('weather', 'en')} {_air()}"
    if topic is not None:
        return built_in(topic, "en")
    topics = ("lost", "family", "route", "problem", "weather", "crowd")
    return " ".join([built_in(None, "en"), *(built_in(each, "en") for each in topics), _air()])


def _air() -> str:
    try:
        data = conditions.air()
        return (f"Air quality index (US scale) {data['aqi']}, PM2.5 {data['pm2_5']} µg/m³. "
                "When it is above 100: limit hard walking. Children, older people and anyone with breathing problems "
                "should wear a well-fitting mask outside.")
    except SourceUnavailable:
        return "Air quality is not available right now."


def _still_emergency(message: str, before: bool) -> bool:
    """A follow-up such as "he is 60 and has diabetes" belongs to the emergency before it."""
    return is_emergency(message) or (before and detect_topic(message) is None)


def _shareable(history: list[dict]) -> tuple[list[dict], bool]:
    """Earlier messages for Gemini without emergencies, and whether the conversation is still about one."""
    kept, emergency = [], False
    for turn in history:
        if turn["role"] == "user":
            emergency = _still_emergency(turn["text"], emergency)
        if not emergency:
            kept.append(turn)
    return kept[-6:], emergency


def generate(instruction: str, contents: list[dict], seconds: float = GEMINI_SECONDS) -> str:
    """One request to Gemini. Raises httpx.HTTPError or a lookup error when there is no usable answer."""
    settings = get_settings()
    response = httpx.post(
        f"https://generativelanguage.googleapis.com/v1beta/models/{settings.gemini_model}:generateContent",
        headers={"x-goog-api-key": settings.gemini_api_key}, timeout=seconds,
        json={"systemInstruction": {"parts": [{"text": instruction}]}, "contents": contents},
    )
    response.raise_for_status()
    return response.json()["candidates"][0]["content"]["parts"][0]["text"].strip()


def _ask_gemini(message: str, language: str, facts: str, history: list[dict]) -> str | None:
    settings = get_settings()
    turns = [
        {"role": "user" if turn["role"] == "user" else "model", "parts": [{"text": turn["text"]}]}
        for turn in history
    ]
    instruction = (
        f"You help pilgrims at {settings.event_name}. Reply in the language with code '{language}', in at "
        "most 90 words of plain text. Lost & Found, Family, Map, SOS and Report a problem are pages in the Trinetra "
        "app, not places to go to.  Use only the facts given for anything local or current. If they do "
        f"not cover the question, say so. In danger, tell the person to call {NUMBERS}. Facts: {facts}"
    )
    try:
        return generate(instruction, [*turns, {"role": "user", "parts": [{"text": message}]}]) or None
    except (httpx.HTTPError, KeyError, IndexError, ValueError) as error:
        logger.warning("Gemini did not answer: %s", type(error).__name__)
        return None


def answer(message: str, language: str, history: list[dict]) -> dict:
    language = language_of(message, language)
    earlier, emergency = _shareable(history)
    topic = "emergency" if _still_emergency(message, emergency) else detect_topic(message)
    reply, source = built_in(topic, language), "built-in"
    # Emergencies always get the fixed, checked answer, immediately.
    if get_settings().gemini_api_key and topic != "emergency":
        generated = _ask_gemini(message, language, _facts(topic), earlier)
        if generated:
            reply, source = generated, "gemini"
    return {"reply": reply, "topic": topic, "page": PAGES.get(topic or ""), "source": source, "language": language}
