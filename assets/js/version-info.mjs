// The (i) next to "powered by byeol": runs `byeol --version` in a hidden
// iframe and shows its output. The iframe loads the same byeol.wasm the
// playground uses, so it reports the build this browser actually runs.
import { i18n } from './lang-toggle.mjs';

const ARGS = '--version';
const TIMEOUT_MS = 15000;

let frame = null;
let timer = null;

function popup() { return document.getElementById('version-popup'); }

function setText(text) {
  document.getElementById('version-popup-text').textContent = text;
}

function cleanup() {
  clearTimeout(timer);
  timer = null;
  if (frame) frame.remove();
  frame = null;
}

function place(button) {
  const rect = button.getBoundingClientRect();
  const el = popup();
  el.style.top = `${Math.round(rect.bottom + 8)}px`;
  el.style.left = `${Math.max(15, Math.round(rect.left - 20))}px`;
}

function open(button) {
  place(button);
  setText(i18n.t('version loading'));
  popup().hidden = false;
  button.setAttribute('aria-expanded', 'true');

  cleanup();
  frame = document.createElement('iframe');
  frame.hidden = true;
  frame.src = `byeol.html?args=${encodeURIComponent(ARGS)}`;
  document.body.appendChild(frame);
  timer = setTimeout(() => {
    setText(i18n.t('version failed'));
    cleanup();
  }, TIMEOUT_MS);

  // let this click finish before listening for clicks outside the popup.
  setTimeout(() => window.addEventListener('click', onClickOutside), 0);
}

function close() {
  cleanup();
  popup().hidden = true;
  document.getElementById('bt-version-info').setAttribute('aria-expanded', 'false');
  window.removeEventListener('click', onClickOutside);
}

function onClickOutside(e) {
  if (!popup().contains(e.target)) close();
}

function onMessage(e) {
  const data = e.data;
  if (e.origin !== location.origin || !data || data.type !== 'byeol-output' || data.args !== ARGS)
    return;
  if (popup().hidden) return cleanup();

  setText(data.failed || !data.text ? i18n.t('version failed') : data.text);
  cleanup();
}

document.addEventListener('DOMContentLoaded', () => {
  const button = document.getElementById('bt-version-info');
  if (!button) return;

  const label = i18n.t('version info');
  button.title = label;
  button.setAttribute('aria-label', label);
  button.setAttribute('aria-expanded', 'false');

  button.addEventListener('click', () => (popup().hidden ? open(button) : close()));
  document.getElementById('bt-version-close').addEventListener('click', close);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !popup().hidden) close();
  });
  window.addEventListener('message', onMessage);
});
