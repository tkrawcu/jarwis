"""Jarwis na Telegramie. Klucze czyta z pliku .env (nie trafia do gita)."""
import base64
import io
import json
import os
import sys
import time
import wave
from datetime import datetime
from pathlib import Path

import lameenc
import requests
import telebot
from openai import OpenAI

ENV_FILE = Path(__file__).with_name('.env')
if ENV_FILE.exists():
    for line in ENV_FILE.read_text(encoding='utf-8-sig').splitlines():
        name, sep, value = line.partition('=')
        if sep and not name.startswith('#'):
            os.environ.setdefault(name.strip(), value.strip())

TELEGRAM_TOKEN = os.environ.get('TELEGRAM_TOKEN')
GEMINI_API_KEY = os.environ.get('GEMINI_API_KEY')
OWNER_ID = os.environ.get('OWNER_ID')
if not TELEGRAM_TOKEN or not GEMINI_API_KEY:
    sys.exit('Uzupełnij TELEGRAM_TOKEN i GEMINI_API_KEY w pliku .env')

SYSTEM_PROMPT = ('Jesteś Jarwis, osobisty asystent. Odpowiadasz po polsku, krótko i konkretnie, '
                 'zwykłym tekstem bez formatowania Markdown. Jeśli czegoś nie wiesz, powiedz to.')
HISTORY_LIMIT = 20

bot = telebot.TeleBot(TELEGRAM_TOKEN)
# bez limitu czasu bot potrafił zawisnąć na zerwanym połączeniu
telebot.apihelper.READ_TIMEOUT = 40
telebot.apihelper.CONNECT_TIMEOUT = 15
# biblioteka openai łączy się tu z darmowym Gemini
client = OpenAI(api_key=GEMINI_API_KEY,
                base_url='https://generativelanguage.googleapis.com/v1beta/openai/',
                timeout=60, max_retries=2)
history = []


GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent'
TTS_MODELS = ['gemini-3.1-flash-tts-preview', 'gemini-2.5-flash-preview-tts']
VOICE_MODELS = ['gemini-3-flash-preview', 'gemini-3.1-flash-lite', 'gemini-flash-latest']
TTS_MAX_CHARS = 1500  # dłuższe odpowiedzi idą tylko tekstem


def is_owner(message):
    # bota może znaleźć każdy, więc odpowiada tylko właścicielowi
    if not OWNER_ID:
        bot.reply_to(message, f'Twoje ID to {message.chat.id}. Dopisz OWNER_ID={message.chat.id} '
                              'w pliku .env i uruchom bota ponownie.')
        return False
    return str(message.chat.id) == OWNER_ID


def system_prompt():
    return f"{SYSTEM_PROMPT} Teraz jest {datetime.now().strftime('%d.%m.%Y %H:%M')}."


def gemini_post(model, body, timeout=30):
    """Natywne API Gemini (potrzebne do audio). Jedna próba, zapasowe modele wybiera wywołujący."""
    r = requests.post(GEMINI_URL.format(model), headers={'x-goog-api-key': GEMINI_API_KEY},
                      json=body, timeout=timeout)
    r.raise_for_status()
    return r.json()


def understand_voice(audio, mime):
    """Jedno zapytanie: transkrypcja nagrania + odpowiedź, z historią rozmowy."""
    contents = [{'role': 'user' if m['role'] == 'user' else 'model', 'parts': [{'text': m['content']}]}
                for m in history[-HISTORY_LIMIT:]]
    contents.append({'role': 'user', 'parts': [
        {'inline_data': {'mime_type': mime, 'data': base64.b64encode(audio).decode()}},
        {'text': 'To jest wiadomość głosowa od użytkownika. Zapisz dokładnie, co powiedział (transcript), '
                 'i odpowiedz mu (answer).'}]})
    body = {
        'systemInstruction': {'parts': [{'text': system_prompt()}]},
        'contents': contents,
        'generationConfig': {'responseMimeType': 'application/json', 'responseSchema': {
            'type': 'OBJECT', 'properties': {'transcript': {'type': 'STRING'}, 'answer': {'type': 'STRING'}},
            'required': ['transcript', 'answer']}},
    }
    result = None
    for model in VOICE_MODELS:  # przy przeciążeniu lub zawieszeniu próbuje kolejny model
        try:
            data = gemini_post(model, body)
            result = json.loads(data['candidates'][0]['content']['parts'][0]['text'])
            break
        except Exception as error:
            print(f'Głos ({model}) nie wyszedł: {error}')
    if result is None:
        raise RuntimeError('żaden model nie odpowiedział')
    if not result.get('answer'):
        raise ValueError('pusta odpowiedź modelu')
    return result.get('transcript', '').strip(), result['answer']


def synthesize(text):
    """Tekst -> MP3 (głos Gemini TTS, darmowy). Zwraca bajty MP3 albo None."""
    for model in TTS_MODELS:
        try:
            data = gemini_post(model, {
                'contents': [{'parts': [{'text': text}]}],
                'generationConfig': {'responseModalities': ['AUDIO'], 'speechConfig': {
                    'voiceConfig': {'prebuiltVoiceConfig': {'voiceName': 'Kore'}}}},
            }, timeout=60)
            pcm = base64.b64decode(data['candidates'][0]['content']['parts'][0]['inlineData']['data'])
            enc = lameenc.Encoder()
            enc.set_bit_rate(64)
            enc.set_in_sample_rate(24000)  # Gemini TTS: 16-bit mono 24 kHz
            enc.set_channels(1)
            enc.set_quality(5)
            return enc.encode(pcm) + enc.flush()
        except Exception as error:
            print(f'TTS ({model}) nie wyszło: {error}')
    return None


def send_text(chat_id, answer):
    # Telegram przyjmuje najwyżej 4096 znaków w jednej wiadomości
    for start in range(0, len(answer), 4096):
        bot.send_message(chat_id, answer[start:start + 4096])


@bot.message_handler(content_types=['voice'])
def reply_voice(message):
    if not is_owner(message):
        return
    try:
        info = bot.get_file(message.voice.file_id)
        audio = bot.download_file(info.file_path)
        transcript, answer = understand_voice(audio, message.voice.mime_type or 'audio/ogg')
    except Exception as error:
        print(f'Błąd (głos): {error}')
        bot.reply_to(message, 'Nie udało się zrozumieć nagrania. Spróbuj jeszcze raz za chwilę.')
        return

    history.append({'role': 'user', 'content': transcript or '(nagranie głosowe)'})
    history.append({'role': 'assistant', 'content': answer})
    send_text(message.chat.id, f'🎤 {transcript}\n\n{answer}' if transcript else answer)
    if len(answer) <= TTS_MAX_CHARS:
        try:
            mp3 = synthesize(answer)
            if mp3:
                bot.send_voice(message.chat.id, io.BytesIO(mp3))
        except Exception as error:
            print(f'Błąd wysyłania głosu: {error}')


@bot.message_handler(content_types=['text'])
def reply(message):
    if not is_owner(message):
        return

    history.append({'role': 'user', 'content': message.text})
    try:
        response = client.chat.completions.create(
            model='gemini-flash-latest',
            messages=[{'role': 'system', 'content': system_prompt()},
                      *history[-HISTORY_LIMIT - 1:]],
        )
        answer = response.choices[0].message.content
        if not answer:
            raise ValueError('pusta odpowiedź modelu')
    except Exception as error:
        history.pop()
        print(f'Błąd: {error}')
        bot.reply_to(message, 'Nie udało się uzyskać odpowiedzi. Spróbuj za chwilę.')
        return

    history.append({'role': 'assistant', 'content': answer})
    send_text(message.chat.id, answer)


if __name__ == '__main__':
    print('Jarwis działa. Zatrzymanie: Ctrl+C')
    bot.infinity_polling(timeout=25, long_polling_timeout=20)
