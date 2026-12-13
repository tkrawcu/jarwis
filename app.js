const DEFAULT_MODEL = 'gemini-flash-latest';
const BACKUP_MODEL = 'gemini-flash-lite-latest';
const RETRY_DELAY = 2000;
const SYSTEM_PROMPT = 'Jesteś Jarwis, osobisty asystent na telefonie. Odpowiadasz po polsku, krótko i konkretnie, zwykłym tekstem bez formatowania Markdown. Jeśli czegoś nie wiesz, powiedz to.';
const HISTORY_LIMIT = 20;

const $ = (id) => document.getElementById(id);
const history = [];

function addMessage(kind, text) {
  const el = document.createElement('div');
  el.className = `msg ${kind}`;
  el.textContent = text;
  $('chat').append(el);
  el.scrollIntoView({ block: 'end' });
  return el;
}

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;

const speakEnabled = () => localStorage.getItem('jarwis.speak') !== 'off';

function speak(text) {
  if (!window.speechSynthesis || !speakEnabled()) return;
  speechSynthesis.cancel();
  // Chrome na Androidzie potrafi uciąć długą wypowiedź, więc czytamy po zdaniu
  for (const sentence of text.match(/[^.!?\n]+[.!?]*/g) || []) {
    const utterance = new SpeechSynthesisUtterance(sentence.trim());
    utterance.lang = 'pl-PL';
    speechSynthesis.speak(utterance);
  }
}

const MIC_ERRORS = {
  'not-allowed': 'Brak zgody na mikrofon. Włącz ją w ustawieniach strony w przeglądarce.',
  'no-speech': 'Nic nie usłyszałem. Naciśnij mikrofon i spróbuj jeszcze raz.',
  'network': 'Rozpoznawanie mowy wymaga internetu.',
};

function toggleMic() {
  if (recognition) return recognition.stop();
  if (!Recognition) return addMessage('error', 'Ta przeglądarka nie obsługuje mikrofonu. Użyj Chrome.');
  window.speechSynthesis?.cancel();

  recognition = new Recognition();
  recognition.lang = 'pl-PL';
  recognition.interimResults = true;
  let heard = false;
  recognition.onresult = (event) => {
    heard = true;
    $('input').value = [...event.results].map((result) => result[0].transcript).join('');
  };
  recognition.onerror = (event) => {
    heard = false;
    if (event.error === 'aborted') return;
    // Brave blokuje usługę rozpoznawania mowy i zgłasza to jako błąd sieci
    const message = navigator.brave && event.error === 'network'
      ? 'Brave blokuje mikrofon w aplikacji. Użyj Chrome albo mikrofonu na klawiaturze telefonu.'
      : MIC_ERRORS[event.error] || `Błąd mikrofonu: ${event.error}`;
    addMessage('error', message);
  };
  recognition.onend = () => {
    recognition = null;
    $('mic').setAttribute('aria-pressed', 'false');
    if (heard) $('form').requestSubmit();
  };
  recognition.start();
  $('mic').setAttribute('aria-pressed', 'true');
}

function openSettings() {
  $('key').value = localStorage.getItem('jarwis.key') || '';
  $('model').value = localStorage.getItem('jarwis.model') || DEFAULT_MODEL;
  $('speak').checked = speakEnabled();
  $('settings').showModal();
}

function errorText(status, detail) {
  if (status === 400 || status === 401 || status === 403) return `Sprawdź klucz API w ustawieniach. (${detail})`;
  if (status === 404) return 'Nie ma takiego modelu. Sprawdź nazwę w ustawieniach.';
  if (status === 503) return 'Serwery Google są przeciążone. Spróbuj za kilka minut.';
  if (status === 429) return 'Wyczerpany darmowy limit. Spróbuj za chwilę albo jutro.';
  return `Błąd serwera ${status}: ${detail}`;
}

// przeciążenie (500, 503) zwykle mija: ponawiamy, a potem próbujemy lżejszego modelu
async function fetchWithRetry(model, options) {
  let response;
  for (const [index, name] of [model, model, BACKUP_MODEL].entries()) {
    if (index) await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY));
    response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(name)}:generateContent`, options);
    if (response.status !== 500 && response.status !== 503) break;
  }
  return response;
}

// model sam nie zna daty, więc dostaje ją z telefonu przy każdym pytaniu
function systemPrompt() {
  const now = new Date().toLocaleString('pl-PL', { dateStyle: 'full', timeStyle: 'short' });
  return `${SYSTEM_PROMPT} Teraz jest: ${now} (czas z telefonu użytkownika).`;
}

async function askGemini(key, model) {
  const response = await fetchWithRetry(model, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt() }] },
      contents: history.slice(-HISTORY_LIMIT - 1),
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(errorText(response.status, data.error?.message || 'brak opisu'));

  const text = (data.candidates?.[0]?.content?.parts || [])
    .filter((part) => !part.thought)
    .map((part) => part.text || '')
    .join('')
    .trim();
  if (!text) throw new Error('Model nie zwrócił odpowiedzi. Spróbuj zapytać inaczej.');
  return text;
}

async function send(event) {
  event.preventDefault();
  const text = $('input').value.trim();
  if (!text || $('send').disabled) return;

  const key = localStorage.getItem('jarwis.key');
  if (!key) return openSettings();

  window.speechSynthesis?.cancel();
  addMessage('user', text);
  history.push({ role: 'user', parts: [{ text }] });
  $('input').value = '';
  $('send').disabled = true;
  const reply = addMessage('model', '…');

  try {
    const answer = await askGemini(key, localStorage.getItem('jarwis.model') || DEFAULT_MODEL);
    reply.textContent = answer;
    speak(answer);
    history.push({ role: 'model', parts: [{ text: answer }] });
  } catch (error) {
    reply.className = 'msg error';
    reply.textContent = error instanceof TypeError ? 'Brak połączenia z internetem.' : error.message;
    // nieudane pytanie wraca do pola, żeby nie trzeba było pisać go od nowa
    history.pop();
    $('input').value ||= text;
  } finally {
    $('send').disabled = false;
    reply.scrollIntoView({ block: 'end' });
  }
}

$('form').addEventListener('submit', send);
$('input').addEventListener('keydown', (event) => {
  // Enter wysyła na komputerze; na telefonie robi nową linię
  if (event.key === 'Enter' && !event.shiftKey && matchMedia('(pointer: fine)').matches) send(event);
});
$('mic').addEventListener('click', toggleMic);
$('open-settings').addEventListener('click', openSettings);
$('cancel').addEventListener('click', () => $('settings').close());
$('settings-form').addEventListener('submit', (event) => {
  event.preventDefault();
  localStorage.setItem('jarwis.key', $('key').value.trim());
  localStorage.setItem('jarwis.model', $('model').value.trim() || DEFAULT_MODEL);
  localStorage.setItem('jarwis.speak', $('speak').checked ? 'on' : 'off');
  if (!$('speak').checked) window.speechSynthesis?.cancel();
  $('settings').close();
});

addMessage('model', localStorage.getItem('jarwis.key')
  ? 'Cześć, w czym pomóc?'
  : 'Cześć, jestem Jarwis. Najpierw wejdź w Ustawienia i wklej klucz API.');
