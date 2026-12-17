"""Jarwis na Telegramie. Klucze czyta z pliku .env (nie trafia do gita)."""
import os
import sys
from datetime import datetime
from pathlib import Path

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
# biblioteka openai łączy się tu z darmowym Gemini
client = OpenAI(api_key=GEMINI_API_KEY,
                base_url='https://generativelanguage.googleapis.com/v1beta/openai/')
history = []


@bot.message_handler(content_types=['text'])
def reply(message):
    # bota może znaleźć każdy, więc odpowiada tylko właścicielowi
    if not OWNER_ID:
        bot.reply_to(message, f'Twoje ID to {message.chat.id}. Dopisz OWNER_ID={message.chat.id} '
                              'w pliku .env i uruchom bota ponownie.')
        return
    if str(message.chat.id) != OWNER_ID:
        return

    history.append({'role': 'user', 'content': message.text})
    now = datetime.now().strftime('%d.%m.%Y %H:%M')
    try:
        response = client.chat.completions.create(
            model='gemini-flash-latest',
            messages=[{'role': 'system', 'content': f'{SYSTEM_PROMPT} Teraz jest {now}.'},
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
    # Telegram przyjmuje najwyżej 4096 znaków w jednej wiadomości
    for start in range(0, len(answer), 4096):
        bot.send_message(message.chat.id, answer[start:start + 4096])


print('Jarwis działa. Zatrzymanie: Ctrl+C')
bot.infinity_polling()
