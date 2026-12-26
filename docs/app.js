import { LEVELS, check, readWorkflows } from './lib/core.js';
import { toText, verdict } from './lib/report.js';
const $ = (id) => document.getElementById(id);
/** Names in a workflow come from strangers, so they are only ever added as text. */
const el = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };

function show(results) {
  $('result').replaceChildren(...results.map((r) => {
    const copy = el('button', { type: 'button', textContent: 'Copy as text' }), print = el('button', { type: 'button', textContent: 'Save as PDF', onclick: () => window.print() });
    copy.onclick = async () => { try { await navigator.clipboard.writeText(toText(r).trim()); copy.textContent = 'Copied'; } catch { copy.textContent = 'Your browser blocked it'; } setTimeout(() => { copy.textContent = 'Copy as text'; }, 2000); };
    const groups = Object.entries(LEVELS).flatMap(([level, label]) => {
      const found = r.findings.filter((f) => f.level === level);
      return found.length ? [el('h3', { className: level, textContent: `${label} (${found.length})` }), el('ul', {}, ...found.map((f) => el('li', {}, el('strong', { textContent: f.title }), el('div', {}, el('p', { textContent: f.why }), el('p', {}, el('b', { textContent: 'How: ' }), f.fix)))))] : [];
    });
    return el('article', { className: 'flow' }, el('div', { className: 'head' }, el('div', {}, el('h2', { textContent: r.name }), el('p', { textContent: `${r.steps} steps. ${verdict(r)}` })), el('div', { className: 'actions' }, copy, print)), ...groups);
  }));
}

function use(inputs) {
  const results = [], problems = [];
  for (const { text, name } of inputs) try { for (const w of readWorkflows(text, name)) results.push(check(w)); } catch (error) { problems.push(error.message); }
  $('status').textContent = problems.join(' ');
  $('status').className = problems.length ? 'bad' : '';
  if (!results.length) return;
  $('sample').hidden = true;
  show(results);
  $('result').scrollIntoView({ block: 'start' });
}
const useFiles = async (files) => use(await Promise.all([...files].map(async (f) => ({ name: f.name, text: await f.text() }))));

$('file').addEventListener('change', () => { if ($('file').files.length) useFiles($('file').files); $('file').value = ''; });
$('paste').addEventListener('input', () => { const text = $('paste').value.trim(); if (text) use([{ text, name: 'What you pasted' }]); });
for (const type of ['dragover', 'drop']) addEventListener(type, (e) => e.preventDefault());
$('drop').addEventListener('dragover', () => $('drop').classList.add('over'));
$('drop').addEventListener('dragleave', () => $('drop').classList.remove('over'));
$('drop').addEventListener('drop', (e) => { $('drop').classList.remove('over'); if (e.dataTransfer.files.length) useFiles(e.dataTransfer.files); });

show(readWorkflows(await fetch('lib/new-lead.json').then((r) => r.text())).map((w) => check(w)));
