import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { check, readWorkflows } from '../src/core.js';
import { toText, verdict } from '../src/report.js';

const step = (name, type, parameters = {}, more = {}) => ({ name, type: `n8n-nodes-base.${type}`, parameters, ...more });
/** Connects the steps in a row, unless connections are given. */
const flow = (nodes, more = {}) => ({ name: 'Test', nodes, settings: { errorWorkflow: 'abc', timezone: 'America/Chicago' }, connections: Object.fromEntries(nodes.slice(0, -1).map((n, i) => [n.name, { main: [[{ node: nodes[i + 1].name }]] }])), ...more });
const rules = (w) => check(w).findings.map((f) => f.rule);
const hook = step('Hook', 'webhook', { authentication: 'headerAuth' }), byHand = step('Go', 'manualTrigger');
const run = (...args) => new Promise((ok) => { execFile(process.execPath, [fileURLToPath(new URL('../bin/n8n-checkup.js', import.meta.url)), ...args], (e, out, err) => ok({ code: e?.code ?? 0, out, err })); });
const file = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url));

test('a careful workflow gets no complaints', () => {
  const w = flow([hook, step('Read', 'httpRequest', { url: 'https://api.example.com' }, { retryOnFail: true }), step('Mail', 'gmail')]);
  assert.deepEqual(rules(w), []);
  assert.equal(verdict(check(w)), 'No problems found.');
});

test('the example shows each problem once', () => {
  const [w] = readWorkflows(readFileSync(file('examples/new-lead.json'), 'utf8'));
  assert.deepEqual(rules(w), ['no-alert', 'secret', 'missing-step', 'placeholder', 'hidden-failure', 'open-webhook', 'sent-twice', 'no-retry']);
});

test('Slack: a channel or person must be chosen, in the format the version needs', () => {
  const slack = (parameters, typeVersion = 2.2) => rules(flow([hook, step('Tell', 'slack', parameters, { typeVersion })])).includes('slack-no-channel');
  assert.ok(slack({ channel: '#ops', text: 'Hi' }) && slack({ text: 'Hi' }));
  assert.ok(!slack({ select: 'channel', channelId: { __rl: true, mode: 'name', value: '#ops' }, text: 'Hi' }) && !slack({ select: 'user', user: 'U1' }));
  assert.ok(!slack({ channel: '#ops', text: 'Hi' }, 1) && !slack({ resource: 'channel', operation: 'create', channelId: 'new' }) && !slack({ operation: 'update' }));
});

test('no alert: only for workflows that run by themselves', () => {
  const quiet = { settings: { executionOrder: 'v1' } };
  assert.ok(rules(flow([hook], quiet)).includes('no-alert'));
  assert.deepEqual(rules(flow([byHand, step('A', 'set')], quiet)), []);
  assert.ok(!rules(flow([hook, step('Err', 'errorTrigger')], quiet)).includes('no-alert'), 'a workflow with an Error Trigger uses itself');
  assert.deepEqual(rules(flow([hook], { settings: undefined })), ['settings-unknown'], 'steps copied from the editor have no settings');
});

test('keys: finds real ones, leaves credentials, expressions and examples alone', () => {
  const header = (name, value) => rules(flow([byHand, step('Call', 'httpRequest', { url: 'https://x.example', headerParameters: { parameters: [{ name, value }] } })]));
  const fake = (...parts) => parts.join(''); // put together here, so that secret scanners don't trip over this file
  for (const [n, v] of [['Authorization', fake('Bearer ', 'q7Zk29vLmX04bTrw81NcPd55')], ['x-api-key', 'demo-7f3a91c2b8e4d605'], ['X', fake('sk-', 'proj-a1B2c3D4e5F6g7H8i9J0')], ['X', fake('xoxb', '-123456789012-abcdef')]]) assert.deepEqual(header(n, v), ['secret'], v);
  for (const v of ['={{ $json.token }}', '={{ $credentials.key }}', 'application/json', '']) assert.deepEqual(header('Authorization', v), [], v);
  for (const v of ['Bearer YOUR_API_KEY', 'Bearer [YOUR API KEY HERE]', '<your_api_key>', 'replace-with-your-token']) assert.deepEqual(header('Authorization', v), ['placeholder'], v);
  const found = check(flow([byHand, step('Call', 'httpRequest', { url: 'https://ana:hunter22@x.example' })])).findings[0];
  assert.equal(found.rule, 'secret');
  assert.ok(!JSON.stringify(found).includes('hunter22'), 'the report never repeats the secret');
});

test('steps that do not exist, but not web-page code or comments', () => {
  const code = (jsCode) => rules(flow([byHand, step('Code', 'code', { jsCode })]));
  for (const c of ["return $('Old name').all()", 'return $("Old name").first().json', "return $node['Old name'].json", "return $('Old name').item.json.x"]) assert.deepEqual(code(c), ['missing-step'], c);
  for (const c of ["return $('Go').all()", "const t = $('title').first().text()", "// $('Old name').all()\nreturn 1", "/* $('Old name').item */"]) assert.deepEqual(code(c), [], c);
  assert.deepEqual(rules(flow([byHand, step('Set', 'set', { value: "={{ $('Bob\\'s list').item.json.a }}" })])), ['missing-step']);
  assert.deepEqual(rules(flow([step("Bob's list", 'manualTrigger'), step('Set', 'set', { value: "={{ $('Bob\\'s list').item.json.a }}" })])), []);
});

test('failures that stay hidden', () => {
  assert.deepEqual(rules(flow([byHand, step('A', 'set', {}, { onError: 'continueRegularOutput' })])), ['hidden-failure']);
  assert.deepEqual(rules(flow([byHand, step('A', 'set', {}, { continueOnFail: true })])), ['hidden-failure']);
  const nodes = [byHand, step('A', 'set', {}, { onError: 'continueErrorOutput' }), step('B', 'set'), step('Tell me', 'slack')], to = (...n) => n.map((x) => (x ? [{ node: x }] : []));
  assert.deepEqual(rules(flow(nodes.slice(0, 3))), ['loose-error-output']);
  assert.deepEqual(rules(flow(nodes, { connections: { Go: { main: to('A') }, A: { main: to('B', 'Tell me') } } })), []);
});

test('open doors: webhooks, plain http and database commands', () => {
  assert.deepEqual(rules(flow([step('Hook', 'webhook')])), ['open-webhook']);
  for (const [url, bad] of [['http://shop.example.com/a', true], ['https://shop.example.com', false], ['http://localhost:3000', false], ['http://ollama:11434/api', false], ['http://192.168.1.5', false], ['=http://{{ $json.host }}', false]]) assert.equal(rules(flow([byHand, step('Call', 'httpRequest', { url })])).includes('not-encrypted'), bad, url);
  const query = "=SELECT * FROM users WHERE email = '{{ $json.body.email }}'";
  assert.deepEqual(rules(flow([hook, step('DB', 'postgres', { query })])), ['sql']);
  assert.deepEqual(rules(flow([byHand, step('DB', 'postgres', { query })])), []);
  assert.deepEqual(rules(flow([hook, step('DB', 'postgres', { query: 'SELECT * FROM users WHERE email = $1' })])), []);
});

test('twice, once or never', () => {
  const again = { retryOnFail: true };
  assert.deepEqual(rules(flow([byHand, step('Mail', 'gmail', {}, again)])), ['sent-twice']);
  assert.deepEqual(rules(flow([byHand, step('Mail', 'gmail', { operation: 'getAll' }, again)])), []);
  assert.deepEqual(rules(flow([byHand, step('Label', 'gmail', { resource: 'label', operation: 'create' }, again)])), []);
  const loop = [byHand, step('Loop', 'splitInBatches'), step('Work', 'set')];
  assert.deepEqual(rules(flow(loop)), ['one-round-loop']);
  assert.deepEqual(rules(flow(loop, { connections: { Go: { main: [[{ node: 'Loop' }]] }, Loop: { main: [[], [{ node: 'Work' }]] }, Work: { main: [[{ node: 'Loop' }]] } } })), []);
  const waits = step('Hook', 'webhook', { authentication: 'headerAuth', responseMode: 'responseNode' });
  assert.deepEqual(rules(flow([waits, step('A', 'set')])), ['no-answer']);
  assert.deepEqual(rules(flow([waits, step('A', 'set'), step('Reply', 'respondToWebhook')])), []);
});

test('AI helpers count as used, notes and loose steps do not confuse it', () => {
  const nodes = [byHand, step('Agent', 'agent'), step('Model', 'lmChatOpenAi'), step('Note', 'stickyNote', { content: 'YOUR_API_KEY' }), step('Lost', 'set')];
  const connections = { Go: { main: [[{ node: 'Agent' }]] }, Model: { ai_languageModel: [[{ node: 'Agent' }]] } }, r = check(flow(nodes, { connections }));
  assert.deepEqual(r.findings.map((f) => [f.rule, f.steps]), [['never-runs', ['Lost']]]);
  assert.equal(r.steps, 4);
  assert.deepEqual(rules(flow([byHand], { connections: { Go: { main: [[{ node: 'Gone' }]] } } })), ['broken-line']);
});

test('reads every kind of export and explains what is wrong with others', () => {
  const w = flow([byHand]);
  assert.equal(readWorkflows(`\uFEFF${JSON.stringify(w)}`).length, 1);
  assert.equal(readWorkflows(JSON.stringify([w, { ...w, name: 'Two' }])).length, 2);
  assert.equal(readWorkflows(JSON.stringify({ data: [w] })).length, 1);
  assert.equal(readWorkflows(JSON.stringify({ workflow: { nodes: w.nodes } }), 'a/My flow.json')[0].name, 'My flow');
  assert.throws(() => readWorkflows('{"nodes": [', 'a.json'), /damaged/);
  assert.throws(() => readWorkflows('hello', 'a.json'), /not an n8n workflow/);
  assert.throws(() => readWorkflows('{"name":"x"}', 'package.json'), /no n8n workflow/);
  for (const nodes of [[], [{}], [{ name: 'A', type: null, parameters: null }]]) for (const connections of [undefined, null, [], { A: null }, { A: { main: [null, [null]] } }]) assert.ok(check({ nodes, connections, name: 'odd' }));
});

test('stays fast on big and hostile files', () => {
  const nodes = Array.from({ length: 3000 }, (_, i) => step(`S${i}`, i ? 'code' : 'manualTrigger', { jsCode: `${"$('".repeat(300)}${'your-a-'.repeat(200)}` })), start = performance.now();
  check(flow(nodes));
  assert.ok(performance.now() - start < 4000, `${performance.now() - start} ms`);
});

test('the command: text, JSON, ignore, strict and clear mistakes', async () => {
  const example = file('examples/new-lead.json'), [plain, json, strict, less, none, help] = await Promise.all([run(example), run(example, '--json', '--ignore', 'secret'), run(example, '--strict'), run(example, '--strict', '--ignore', 'no-alert,secret,missing-step,placeholder'), run('nope.json'), run()]);
  assert.match(plain.out, /4 things to fix before you rely on it[\s\S]*Nobody is told when this fails/);
  assert.equal(plain.code, 0);
  assert.ok(!JSON.parse(json.out)[0].findings.some((f) => f.rule === 'secret'));
  assert.deepEqual([strict.code, less.code, none.code, help.code], [1, 0, 2, 2]);
  assert.match(none.err, /can't find nope\.json/);
  assert.ok(toText(check(flow([byHand]))).includes('No problems found.'));
});
