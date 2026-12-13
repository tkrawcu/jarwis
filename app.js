const DEFAULT_MODEL = 'gemini-flash-latest';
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

function openSettings() {
  $('key').value = localStorage.getItem('jarwis.key') || '';
  $('model').value = localStorage.getItem('jarwis.model') || DEFAULT_MODEL;
  $('settings').showModal();
}

function errorText(status, detail) {
  if (status === 400 || status === 401 || status === 403) return `Sprawdź klucz API w ustawieniach. (${detail})`;
  if (status === 404) return 'Nie ma takiego modelu. Sprawdź nazwę w ustawieniach.';
  if (status === 429) return 'Wyczerpany darmowy limit. Spróbuj za chwilę albo jutro.';
  return `Błąd serwera ${status}: ${detail}`;
}

async function askGemini(key, model) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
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

  addMessage('user', text);
  history.push({ role: 'user', parts: [{ text }] });
  $('input').value = '';
  $('send').disabled = true;
  const reply = addMessage('model', '…');

  try {
    const answer = await askGemini(key, localStorage.getItem('jarwis.model') || DEFAULT_MODEL);
    reply.textContent = answer;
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
$('open-settings').addEventListener('click', openSettings);
$('cancel').addEventListener('click', () => $('settings').close());
$('settings-form').addEventListener('submit', (event) => {
  event.preventDefault();
  localStorage.setItem('jarwis.key', $('key').value.trim());
  localStorage.setItem('jarwis.model', $('model').value.trim() || DEFAULT_MODEL);
  $('settings').close();
});

addMessage('model', localStorage.getItem('jarwis.key')
  ? 'Cześć, w czym pomóc?'
  : 'Cześć, jestem Jarwis. Najpierw wejdź w Ustawienia i wklej klucz API.');
