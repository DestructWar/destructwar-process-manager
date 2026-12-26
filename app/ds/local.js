// Connection to the tool's own local server. The session key arrives in the link and never leaves this device.
import { $, h, icon } from './ds.js';

const KEY = 'session-key';
const given = location.hash.slice(1);
if (given) {
  sessionStorage.setItem(KEY, given);
  history.replaceState(null, '', location.pathname);
}
const key = sessionStorage.getItem(KEY) || '';

function lost() {
  if ($('#lost')) return;
  const dialog = h(
    'dialog',
    { id: 'lost', 'aria-label': 'Disconnected' },
    h(
      'div.body',
      null,
      h('h2', null, 'The tool is not running'),
      h('p', null, 'Start it again, then use the new link it opens.'),
    ),
    h('footer', null, h('button.btn.primary', { onclick: () => location.reload() }, icon('refresh'), 'Try again')),
  );
  document.body.append(dialog);
  dialog.showModal();
}
async function request(name, body, signal) {
  let res;
  try {
    res = await fetch(`/api/${name}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify(body ?? {}),
      signal,
    });
  } catch (e) {
    if (e.name !== 'AbortError') lost();
    throw e;
  }
  if (res.ok) return res;
  if (res.status === 401) lost();
  throw new Error((await res.json().catch(() => null))?.error || 'The request failed');
}
/** Call an operation and return its result. */
export const api = async (name, body, signal) => (await request(name, body, signal)).json();
/** Call an operation that reports as it goes. Resolves when it ends. */
export async function stream(name, body, onItem, signal) {
  const res = await request(name, body, signal);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = '';
  for (;;) {
    let part;
    try {
      part = await reader.read();
    } catch (e) {
      if (e.name !== 'AbortError') lost();
      throw e;
    }
    if (part.done) return;
    const lines = (rest + part.value).split('\n');
    rest = lines.pop();
    for (const line of lines) {
      if (!line) continue;
      const item = JSON.parse(line);
      if (item.error && Object.keys(item).length === 1) throw new Error(item.error);
      onItem(item);
    }
  }
}
/** Read tool information and mark the page when it shows generated data. */
export async function connect() {
  const info = await api('info');
  if (info.sample)
    $('.bar .end').before(
      h('span.sample', { tip: 'Generated values, not measurements of this device' }, 'Sample data'),
    );
  return info;
}
