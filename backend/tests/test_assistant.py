"""The assistant must recognise emergencies in every language it offers, and keep them on this server."""

import json

import httpx
import pytest

from app.services import assistant


@pytest.mark.parametrize("message", [
    "My chest hurts and I cannot breathe", "chest pain", "my father fainted", "he is not breathing", "Help me!",
    "someone collapsed", "she is in labour", "there is a man with a gun", "குழந்தை தண்ணீரில் மூழ்குகிறது",
    "snake bite", "She won\u2019t wake up", "mere pita behosh hain", "there is a fire in the tent",
    "सीने में दर्द है", "साँस नहीं आ रही", "मेरे पिता बेहोश हैं", "छातीत दुखतंय", "आई बेशुद्ध पडली",
    "আমার বাবা অজ্ঞান হয়ে গেছেন", "বুকে ব্যথা", "నాన్న స్పృహ తప్పారు", "ఛాతీ నొప్పి", "அப்பா மயங்கி விட்டார்", "நெஞ்சு வலி",
    "પપ્પા બેભાન છે", "છાતીમાં દુખે છે", "ಎದೆ ನೋವು", "ಉಸಿರಾಡಲು ಆಗುತ್ತಿಲ್ಲ", "നെഞ്ചുവേദന", "ശ്വാസം കിട്ടുന്നില്ല",
    "ਛਾਤੀ ਵਿੱਚ ਦਰਦ", "ਪਿਤਾ ਜੀ ਬੇਹੋਸ਼ ਹਨ", "سینے میں درد", "ابو بے ہوش ہیں",
])
def test_emergencies_get_the_fixed_answer_and_stay_here(client, settings, monkeypatch, message):
    monkeypatch.setattr(settings, "gemini_api_key", "not-a-real-key")
    monkeypatch.setattr(httpx, "post", lambda *a, **k: pytest.fail("sent to Gemini"))
    answer = client.post("/api/assistant", json={"message": message}).json()
    assert (answer["topic"], answer["source"], answer["page"]) == ("emergency", "built-in", "/sos")
    assert "112" in answer["reply"] and "108" in answer["reply"]


@pytest.mark.parametrize("message", [
    "Where can I buy a painting?", "I trust you", "मुझे आप पर विश्वास है", "आगे का रास्ता क्या है", "नदी का जल कैसा है",
    "গঙ্গার বিষয়ে বলুন", "வழி எங்கே", "ਪਟਨਾ ਸਾਹਿਬ ਕਿੱਥੇ ਹੈ", "Is the river high today?", "help me find a toilet",
    "My phone died, where can I charge it?",
])
def test_ordinary_questions_are_not_emergencies(message):
    assert assistant.detect_topic(message) != "emergency"


@pytest.mark.parametrize(("message", "topic"), [
    ("அருகில் மருத்துவமனை எங்கே", "hospital"), ("আজ আবহাওয়া কেমন", "weather"), ("ਪਾਣੀ ਕਿੱਥੇ ਹੈ", "water"),
    ("టాయిలెట్ ఎక్కడ", "toilets"), ("آج موسم کیسا ہے", "weather"),
])
def test_topics_in_other_languages(message, topic):
    assert assistant.detect_topic(message) == topic


def test_gemini_never_sees_an_earlier_emergency(client, settings, monkeypatch):
    sent = []

    def post(url, **request):
        sent.append(json.dumps(request["json"], ensure_ascii=False))
        return httpx.Response(200, request=httpx.Request("POST", url), content=json.dumps(
            {"candidates": [{"content": {"parts": [{"text": "Gate 2."}]}}]}))

    monkeypatch.setattr(settings, "gemini_api_key", "not-a-real-key")
    monkeypatch.setattr(httpx, "post", post)
    history = [{"role": "user", "text": "hello"}, {"role": "assistant", "text": "Hello pilgrim"},
               {"role": "user", "text": "my father has chest pain"}, {"role": "assistant", "text": "Call 112"}]
    answer = client.post("/api/assistant", json={"message": "how do I reach gate 2", "history": history}).json()
    assert (answer["reply"], answer["source"]) == ("Gate 2.", "gemini")
    assert "Hello pilgrim" in sent[0] and "chest pain" not in sent[0]


def test_details_after_an_emergency_stay_here_too(client, settings, monkeypatch):
    monkeypatch.setattr(settings, "gemini_api_key", "not-a-real-key")
    monkeypatch.setattr(httpx, "post", lambda *a, **k: pytest.fail("sent to Gemini"))
    history = [{"role": "user", "text": "my father has chest pain"}, {"role": "assistant", "text": "Call 112"}]
    body = {"message": "he is 60 and has diabetes", "history": history}
    answer = client.post("/api/assistant", json=body).json()
    assert (answer["topic"], answer["source"]) == ("emergency", "built-in")
    more = [*history, {"role": "user", "text": body["message"]}, {"role": "assistant", "text": "Call 112"}]
    assert assistant._shareable(more) == ([], True)


def test_every_answer_without_a_topic_names_the_emergency_numbers(client):
    for language in ("en", "hi", "ta"):
        reply = client.post("/api/assistant", json={"message": "...", "language": language}).json()["reply"]
        assert "112" in reply and "108" in reply
