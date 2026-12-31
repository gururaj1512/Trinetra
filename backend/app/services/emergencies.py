"""Recognising an emergency in a message, in the assistant's 11 languages.

Word lists never catch everything, so the assistant also shows the emergency numbers all the time. A false alarm only
means that somebody sees those numbers once more, so the lists are broad on purpose.
"""

import re
import unicodedata

# English and Hindi in Latin letters: whole words. Other scripts: parts of words, because endings vary a lot.
LATIN = r"""
emergency|sos|ambulance|hurt(s|ing)?|injur\w*|wound\w*|accident|bleed\w*|blood|unconscious|faint\w*|collaps\w*
passed\ out|not\ (waking|responding|moving)|(won't|wont|doesn't|cannot|can't)\ wake|heart\ attack|stroke|heatstroke
sunstroke|seizures?|convuls\w*|epilep\w*|pains?|painful|(chest|heart)\ (is\ )?(tight|hurt|pain|ach)\w*|chok(e|es|ed|ing)
suffocat\w*|breathless\w*|breath(ing|e)?|snake\w*|scorpion|bitten|drown\w*|burn(t|ed|s|ing)?|on\ fire|fire|poison\w*
overdose|electrocut\w*|electric\ shock|fell|fallen\ (down|on|off|from|into)|broken\ (arm|leg|bone|hand|foot|hip|neck)
fractur\w*|trampl\w*|crushed|dying|(?<!phone\ )(?<!battery\ )(?<!mobile\ )died|is\ dead
suicide|kill\ (myself|himself|herself)|stabb?ed|shot
attacked|assault\w*|guns?|knife|knives|weapons?|bombs?|shooting
in\ labou?r|giving\ birth|water\ broke
molest\w*|raped?|kidnap\w*|vomit\w*|dizz\w*|fever|(feel|feeling|is|am|very)\ (sick|ill|unwell)|allergic|labou?r\ pains?
behosh|saans|dard|khoon|chot|saanp|bachao|doob\w*|gir\ ga\w*|jal\ ga\w*|ulti|chakkar|bukhar|zehar|mar\ (gay|rah)\w*
^\W*(please\ )?help(\ me|\ us)?(\ please)?\W*$
"""
OTHER = """
आपातकाल आपत्काल एम्बुलेंस एंबुलेंस रुग्णवाहिका बचाओ वाचवा घायल चोट दर्द दुखत सीने_में
छातीत सांस (?<!वि)श्वास बेहोश होश_नहीं
बेशुद्ध खून रक्त जखम गिर_गय गिर_गई गिर_पड खाली_पडल सांप_ने सांप_का साप_चाव काट_लिया
डूब बुडत बुडाल जल_गय जल_गई जल_रह भाजल
आग_लग आग_लाग दौरा_पड दिल_का_दौरा झटका मिर्गी लकवा दम_घुट उल्टी उलटी चक्कर बुखार जहर
मर_गय मर_रह करंट भगदड हमला हड्डी दुर्घटना अपघात
অ্যাম্বুলেন্স বাঁচান বাঁচাও ব্যথা (?<!বি)শ্বাস অজ্ঞান রক্ত আহত জখম আঘাত পডে_গে সাপে
সাপ_কাম ডুবে পুডে আগুন খিঁচুনি হার্ট_অ্যাটাক বুকে বমি
বিষ_খে মারা_যা জ্বর দুর্ঘটনা জরুরি
అంబులెన్స్ కాపాడండి రక్షించండి నొప్పి ఊపిరి (?<!వి)శ్వాస స్పృహ రక్త గాయ పడిపోయ పాము
మునిగి కాలిపో మంట మూర్ఛ గుండె వాంతి వాంతు విషం చనిపో జ్వరం
అత్యవసర ప్రమాద
ஆம்புலன்ஸ் காப்பாற்ற வலி மூச்சு மயக்க மயங்கி ரத்த காயம் விழுந்த பாம்பு மூழ்க தீக்காய
தீப்பிடி தீ_விபத்து வலிப்பு நெஞ்சு மாரடைப்பு வாந்தி விஷம்
காய்ச்சல் அவசர விபத்து இறந்து
એમ્બ્યુલન્સ બચાવો દુખ (?<!વિ)શ્વાસ બેભાન લોહી ઘાયલ ઈજા ઇજા પડી_ગ સાપ_કરડ સાપે ડૂબ દાઝ
આગ_લાગ ખેંચ હાર્ટ છાતી ઉલટી ઊલટી ઝેર તાવ_છે ચક્કર કટોકટી અકસ્માત
ಆಂಬ್ಯುಲೆನ್ಸ್ ಆಂಬುಲೆನ್ಸ್ ಕಾಪಾಡಿ ನೋವು ಉಸಿರ ಪ್ರಜ್ಞೆ ಮೂರ್ಛೆ ರಕ್ತ ಗಾಯ ಬಿದ್ದ ಹಾವು ಮುಳುಗ
ಸುಟ್ಟ ಬೆಂಕಿ ಎದೆ ಹೃದಯ ವಾಂತಿ ವಿಷ_ಕುಡಿ ಜ್ವರ ತುರ್ತು ಅಪಘಾತ
ആംബുലൻസ് രക്ഷിക്ക വേദന (?<!വി)ശ്വാസ ബോധ രക്ത ചോര പരിക്ക് മുറിവ വീണു പാമ്പ് മുങ്ങി
പൊള്ള തീപിടി തീ_പിടി അപസ്മാര ഹൃദയ നെഞ്ച ഛർദ്ദി ഛർദി
വിഷം പനി അത്യാഹിത അടിയന്തര അപകട മരിക്ക
ਐਂਬੂਲੈਂਸ ਬਚਾਓ ਦਰਦ ਸਾਹ(?!ਿ) ਬੇਹੋਸ਼ ਖੂਨ ਜ਼ਖਮ ਜ਼ਖ਼ਮ ਸੱਟ ਡਿੱਗ ਸੱਪ ਡੁੱਬ ਸੜ_ਗ ਅੱਗ_ਲੱਗ ਦੌਰਾ
ਛਾਤੀ ਉਲਟੀ ਜ਼ਹਿਰ ਬੁਖ਼ਾਰ ਚੱਕਰ ਐਮਰਜੈਂਸੀ ਹਾਦਸਾ
ایمبولینس بچاؤ درد سانس بے_ہوش بیہوش خون زخم چوٹ گر_گ سانپ ڈوب جل_گ آگ_لگ دورہ_پڑ
سینے الٹی زہر بخار چکر ہنگامی حادث
"""
# The fixed answer, so nobody in danger waits for a model or reads a language they did not choose.
ANSWERS = {
    "en": "If anyone is in danger, call 112 now. Ambulance 108, police 100, fire 101, lost child 1098. "
          "You can also start a video call with a doctor here, or send an SOS with your location.",
    "hi": "कोई खतरे में हो तो अभी 112 पर कॉल करें। एम्बुलेंस 108, पुलिस 100, आग 101, खोया बच्चा 1098। "
          "यहाँ से डॉक्टर को वीडियो कॉल कर सकते हैं या अपनी लोकेशन के साथ SOS भेज सकते हैं।",
    "mr": "कोणी धोक्यात असेल तर आत्ता 112 वर कॉल करा. रुग्णवाहिका 108, पोलीस 100, आग 101, हरवलेले मूल 1098. "
          "इथून डॉक्टरांना व्हिडिओ कॉल करू शकता किंवा तुमच्या ठिकाणासह SOS पाठवू शकता.",
    "bn": "কেউ বিপদে থাকলে এখনই 112 নম্বরে কল করুন। অ্যাম্বুলেন্স 108, পুলিশ 100, আগুন 101, হারানো শিশু 1098। "
          "এখান থেকে ডাক্তারকে ভিডিও কল করতে পারেন অথবা আপনার অবস্থান সহ SOS পাঠাতে পারেন।",
    "te": "ఎవరైనా ప్రమాదంలో ఉంటే వెంటనే 112కు కాల్ చేయండి. అంబులెన్స్ 108, పోలీసు 100, అగ్నిమాపక 101, తప్పిపోయిన పిల్లలు 1098. "
          "ఇక్కడి నుండి డాక్టర్‌కు వీడియో కాల్ చేయవచ్చు లేదా మీ లొకేషన్‌తో SOS పంపవచ్చు.",
    "ta": "யாராவது ஆபத்தில் இருந்தால் உடனே 112 ஐ அழைக்கவும். ஆம்புலன்ஸ் 108, காவல்துறை 100, தீயணைப்பு 101, காணாமல் போன குழந்தை 1098. "
          "இங்கிருந்து மருத்துவருக்கு வீடியோ அழைப்பு செய்யலாம் அல்லது உங்கள் இருப்பிடத்துடன் SOS அனுப்பலாம்.",
    "gu": "કોઈ જોખમમાં હોય તો હમણાં જ 112 પર કૉલ કરો. એમ્બ્યુલન્સ 108, પોલીસ 100, આગ 101, ખોવાયેલું બાળક 1098. "
          "અહીંથી ડૉક્ટરને વિડિયો કૉલ કરી શકો છો અથવા તમારા સ્થાન સાથે SOS મોકલી શકો છો.",
    "kn": "ಯಾರಾದರೂ ಅಪಾಯದಲ್ಲಿದ್ದರೆ ಈಗಲೇ 112 ಗೆ ಕರೆ ಮಾಡಿ. ಆಂಬ್ಯುಲೆನ್ಸ್ 108, ಪೊಲೀಸ್ 100, ಅಗ್ನಿಶಾಮಕ 101, ಕಳೆದುಹೋದ ಮಗು 1098. "
          "ಇಲ್ಲಿಂದ ವೈದ್ಯರಿಗೆ ವೀಡಿಯೊ ಕರೆ ಮಾಡಬಹುದು ಅಥವಾ ನಿಮ್ಮ ಸ್ಥಳದೊಂದಿಗೆ SOS ಕಳುಹಿಸಬಹುದು.",
    "ml": "ആരെങ്കിലും അപകടത്തിലാണെങ്കിൽ ഉടൻ 112 ൽ വിളിക്കുക. ആംബുലൻസ് 108, പോലീസ് 100, അഗ്നിരക്ഷ 101, കാണാതായ കുട്ടി 1098. "
          "ഇവിടെ നിന്ന് ഡോക്ടറെ വീഡിയോ കോൾ ചെയ്യാം അല്ലെങ്കിൽ നിങ്ങളുടെ സ്ഥലം സഹിതം SOS അയയ്ക്കാം.",
    "pa": "ਕੋਈ ਖ਼ਤਰੇ ਵਿੱਚ ਹੋਵੇ ਤਾਂ ਹੁਣੇ 112 'ਤੇ ਕਾਲ ਕਰੋ। ਐਂਬੂਲੈਂਸ 108, ਪੁਲਿਸ 100, ਅੱਗ 101, ਗੁੰਮਿਆ ਬੱਚਾ 1098। "
          "ਇੱਥੋਂ ਡਾਕਟਰ ਨੂੰ ਵੀਡੀਓ ਕਾਲ ਕਰ ਸਕਦੇ ਹੋ ਜਾਂ ਆਪਣੀ ਥਾਂ ਨਾਲ SOS ਭੇਜ ਸਕਦੇ ਹੋ।",
    "ur": "کوئی خطرے میں ہو تو ابھی 112 پر کال کریں۔ ایمبولینس 108، پولیس 100، آگ 101، گمشدہ بچہ 1098۔ "
          "یہاں سے ڈاکٹر کو ویڈیو کال کر سکتے ہیں یا اپنی لوکیشن کے ساتھ SOS بھیج سکتے ہیں۔",
}
SCRIPTS = {"hi": "\u0900-\u097f", "bn": "\u0980-\u09ff", "pa": "\u0a00-\u0a7f", "gu": "\u0a80-\u0aff",
           "ta": "\u0b80-\u0bff", "te": "\u0c00-\u0c7f", "kn": "\u0c80-\u0cff", "ml": "\u0d00-\u0d7f",
           "ur": "\u0600-\u06ff"}


def plain(text: str) -> str:
    """One spelling for letters that can be typed in several ways, such as dotted letters and nasal signs."""
    text = unicodedata.normalize("NFC", text.lower()).replace("\u2019", "'").replace("\u0901", "\u0902")
    return re.sub("[\u093c\u09bc\u0a3c\u200c\u200d]", "", text)


_LATIN = re.compile("|".join(
    line if line.startswith("^") else rf"\b(?:{line})\b" for line in LATIN.split("\n") if line))
_OTHER = re.compile("|".join(plain(OTHER).replace("_", r"\s+").split()))


def is_emergency(message: str) -> bool:
    text = plain(message)
    return bool(_LATIN.search(text) or _OTHER.search(text))


def language_of(message: str, chosen: str) -> str:
    """The language of the letters used, when someone writes in another script than the chosen English."""
    if chosen != "en":
        return chosen
    return next((code for code, letters in SCRIPTS.items() if re.search(f"[{letters}]", message)), "en")
