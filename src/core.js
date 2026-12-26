// Reads an exported n8n workflow and says, in plain words, what can go wrong. Works in Node.js and in the browser.

const LEVELS = { fix: 'Fix first', should: 'Should fix', know: 'Good to know' };
const short = (n) => String(n?.type || '').split('.').pop();
const STARTS = /trigger$|^(?:webhook|start|cron|interval|emailReadImap)$/i;
const BY_HAND = /^(?:manualTrigger|start|errorTrigger|executeWorkflowTrigger|evaluationTrigger|n8nTrainingCustomerDatastore)$/;
const NOTES = /^stickyNote$/;
/** Steps that a customer or colleague notices when they happen twice. */
const SENDS = { gmail: /^(?:send|reply|sendAndWait)?$/, emailSend: /./, slack: /^(?:post|sendAndWait)?$/, telegram: /^send|^$/, twilio: /./, whatsApp: /^send|^$/, microsoftOutlook: /^(?:send|reply)/, microsoftTeams: /^create|^$/, discord: /^send|^$/, sendGrid: /^send/, mailgun: /./, stripe: /^create/ };
const DATABASES = /^(?:postgres|mySql|microsoftSql|snowflake|questDb|timescaleDb|crateDb|oracleSql)$/;

const SECRETS = [
  [/\bsk-(?:proj-|ant-|or-)?[A-Za-z0-9_-]{20,}/, 'an AI service key'], [/\bxox[abps]-[\w-]{10,}/, 'a Slack token'], [/\bAIza[\w-]{35}/, 'a Google API key'],
  [/\bgh[pousr]_\w{36}/, 'a GitHub token'], [/\bAKIA[A-Z0-9]{16}\b/, 'an Amazon key'], [/\b[rs]k_live_\w{16,}/, 'a live Stripe key'], [/\bSG\.[\w-]{16,}\.[\w-]{16,}/, 'a SendGrid key'],
  [/\b\d{8,10}:AA[\w-]{33}\b/, 'a Telegram bot token'], [/\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/, 'a login token'], [/\bpat[A-Za-z0-9]{14}\.[a-f0-9]{64}\b/, 'an Airtable token'],
  [/\b(?:Bearer|Basic)\s+(?=[\w.~+/-]*\d)[A-Za-z0-9_.~+/-]{20,}=*/, 'a login token'], [/:\/\/[^\s:/@{}"']+:[^\s:/@{}"']{4,}@/, 'a password inside a web address'],
];
const SECRET_NAME = /^(?:x-)?(?:api[-_ ]?key|apikey|access[-_ ]?token|auth[-_ ]?token|token|secret|client[-_ ]?secret|password|passwd|authorization|x-api-key)$/i;
const PLACEHOLDER = [
  /\b(?:YOUR|MY|INSERT|ENTER|REPLACE|ADD|PASTE|PUT)[-_ ](?:[A-Z0-9]+[-_ ]){0,5}(?:KEY|TOKEN|SECRET|PASSWORD|ID|URL|URI|DOMAIN|EMAIL|WEBHOOK)\b/, /\b(?:your|insert|enter|replace)[-_](?:[a-z0-9]+[-_]){0,5}(?:key|token|secret|password|id|url|uri|domain|email|webhook)\b/i,
  /<(?:your|my|insert|enter)[ _-][^<>\n]{2,40}>/i, /<[A-Z]+_[A-Z_]+>|<HOST>/, /\[(?:your|insert|enter)\b[^\]\n]{2,40}\]/i, /\bchange[-_]me\b/i, /\b(?:my|your)-?domain\.com\b/i, /x{8,}/i,
];
const isPlaceholder = (text) => PLACEHOLDER.some((re) => re.test(text));

/** Every text inside a step's settings, with the name of its field. */
function* texts(value, name = '', owner = null) {
  if (typeof value === 'string') yield { name: name === 'value' && typeof owner?.name === 'string' ? owner.name : name, text: value };
  else if (Array.isArray(value)) for (const v of value) yield* texts(v, name, owner);
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) if (!/^(?:cachedResult\w*|__rl)$/.test(k)) yield* texts(v, k, value);
}
const withoutComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[\s;{}(,])\/\/[^\n]*/g, '$1');
const list = (names, max = 4) => { const all = [...new Set(names)]; return all.slice(0, max).map((n) => `“${n}”`).join(', ') + (all.length > max ? ` and ${all.length - max} more` : ''); };
const many = (n, one, more) => (n === 1 ? one : more);

/** Finds the workflows in a file: one export, a list of them, or a copy from the n8n editor. */
export function readWorkflows(text, file = 'workflow') {
  let data;
  try { data = JSON.parse(String(text).replace(/^\uFEFF/, '')); } catch (error) {
    throw new Error(/^\s*[[{]/.test(text) ? `${file} is damaged: it is not complete JSON (${error.message}). Download it from n8n again.` : `${file} is not an n8n workflow. In n8n, open the workflow menu (three dots) and choose Download.`);
  }
  const found = [data, data?.workflow, data?.workflowData, data?.data].flatMap((d) => (Array.isArray(d) ? d.map((x) => x?.workflow ?? x) : [d])).filter((d) => Array.isArray(d?.nodes) && d.nodes.every((n) => n && typeof n === 'object'));
  if (!found.length) throw new Error(`${file} has no n8n workflow in it.`);
  return [...new Set(found)].map((w) => ({ ...w, name: String(w.name || file.replace(/^.*[\\/]|\.json$/gi, '')) }));
}

export function check(workflow, { ignore = [] } = {}) {
  const nodes = workflow.nodes.filter((n) => !NOTES.test(short(n))), on = nodes.filter((n) => !n.disabled), byName = new Map(nodes.map((n) => [n.name, n]));
  const connections = workflow.connections && typeof workflow.connections === 'object' ? workflow.connections : {};
  const next = new Map(), back = new Map(), helpers = new Set(), outputs = new Map(), broken = [];
  for (const [from, kinds] of Object.entries(connections)) for (const [kind, outs] of Object.entries(kinds || {})) (Array.isArray(outs) ? outs : []).forEach((links, output) => (links || []).forEach((l) => {
    if (!byName.has(from) || !byName.has(l?.node)) { if (![from, l?.node].some((n) => workflow.nodes.some((x) => x.name === n && NOTES.test(short(x))))) broken.push(byName.has(from) ? l?.node : from); return; }
    if (kind !== 'main') { helpers.add(from); (back.get(from) || back.set(from, []).get(from)).push(l.node); return; }
    (next.get(from) || next.set(from, []).get(from)).push(l.node); (back.get(l.node) || back.set(l.node, []).get(l.node)).push(from);
    (outputs.get(from) || outputs.set(from, new Set()).get(from)).add(output);
  }));
  const reach = (start) => { const seen = new Set(), todo = [...(next.get(start) || [])]; while (todo.length) { const n = todo.pop(); if (!seen.has(n)) { seen.add(n); todo.push(...(next.get(n) || [])); } } return seen; };
  const starts = on.filter((n) => STARTS.test(short(n))), automatic = starts.filter((n) => !BY_HAND.test(short(n)));
  const findings = [], add = (level, rule, title, why, fix, steps = []) => ignore.includes(rule) || findings.push({ level, rule, title, why, fix, steps: [...new Set(steps)] });
  const kind = (re) => on.filter((n) => re.test(short(n)));
  const sends = (n) => { const re = SENDS[short(n)], p = n.parameters || {}; return Boolean(re && re.test(p.operation || '') && !/^(?:get|search|delete|update|download)/i.test(p.operation || '')) && !(short(n) === 'gmail' && p.resource && p.resource !== 'message'); };

  // Failures nobody hears about
  const settings = workflow.settings && typeof workflow.settings === 'object' ? workflow.settings : null; // missing when steps were copied out of the editor
  if (automatic.length && !settings && !kind(/^errorTrigger$/).length) add('know', 'settings-unknown', 'Check that someone is told when it fails', 'This copy has no settings in it, so I can’t see whether an error workflow is chosen.', 'Download the workflow from n8n (three dots, Download) and check that file.');
  else if (automatic.length && !settings?.errorWorkflow && !kind(/^errorTrigger$/).length) add('fix', 'no-alert', 'Nobody is told when this fails', 'It runs by itself, so if a step breaks at night, you find out when a customer complains.', 'Make a small workflow that starts with an Error Trigger and sends you a message. Then choose it in this workflow’s settings under “Error workflow”.');
  const silent = on.filter((n) => n.onError === 'continueRegularOutput' || (n.continueOnFail && !n.onError));
  if (silent.length) add('should', 'hidden-failure', `${many(silent.length, 'A step hides its', 'Steps hide their')} own failures`, `${list(silent.map((n) => n.name))} ${many(silent.length, 'is', 'are')} set to carry on after an error. You get no alert, and later steps may work with missing data.`, 'If that is on purpose, leave it. Otherwise set “On Error” to “Continue (using error output)” and connect that output to a message, or to “Stop Workflow”.', silent.map((n) => n.name));
  const loose = on.filter((n) => n.onError === 'continueErrorOutput' && next.has(n.name) && !(outputs.get(n.name).size > 1 || Math.max(...outputs.get(n.name)) > 0));
  if (loose.length) add('should', 'loose-error-output', 'Errors go nowhere', `${list(loose.map((n) => n.name))} ${many(loose.length, 'has', 'have')} an error output that isn’t connected. Failed items simply disappear.`, 'Connect the error output to a step that tells you about it.', loose.map((n) => n.name));

  // Broken things
  const missing = [], secrets = [], unfinished = [], plain = [], sql = [];
  const untrusted = new Set(on.filter((n) => /^(?:webhook|formTrigger|chatTrigger|telegramTrigger|whatsAppTrigger|emailReadImap|gmailTrigger)$/.test(short(n))).flatMap((n) => [...reach(n.name)]));
  for (const n of on) {
    for (const { name, text } of texts(n.parameters)) {
      const code = /^(?:jsCode|functionCode)$/.test(name) ? withoutComments(text) : text, live = text.startsWith('=') || code !== text || /^(?:jsCode|functionCode)$/.test(name);
      if (live) for (const m of code.matchAll(/\$\(\s*(['"`])((?:\\.|(?!\1)[^\\])+)\1\s*\)(?=\s*\??\.\s*(?:item\b|all\(|params\b|isExecuted\b|itemMatching\(|context\b|(?:first|last)\([^)]*\)\s*\??\.\s*(?:json|binary)\b))|\$(?:node|items)\s*[[(]\s*(['"])((?:\\.|(?!\3)[^\\])+)\3/g)) {
        const ref = (m[2] ?? m[4]).replace(/\\(.)/g, '$1');
        if (!byName.has(ref) && !/\$\{/.test(ref)) missing.push([n.name, ref]);
      }
      const secret = SECRETS.find(([re]) => re.test(text)), named = SECRET_NAME.test(name) && !/[{}\s]|^=/.test(text) && text.length >= 12 && /\d/.test(text) && /[a-z]/i.test(text);
      if (isPlaceholder(text) && !/prompt|message|text|content|description|html|jsCode|system|label|example|workflowJson|notice/i.test(name)) unfinished.push(n.name);
      else if ((secret || named) && !isPlaceholder(text)) secrets.push([n.name, secret?.[1] || `a value in “${name}”`]);
      if (name === 'url' && /^=?http:\/\/(?!localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|host\.docker|[\w-]+(?::\d+)?(?:\/|$)|\{\{)/i.test(text)) plain.push(n.name);
      if (name === 'query' && DATABASES.test(short(n)) && untrusted.has(n.name) && text.startsWith('=') && /\{\{[\s\S]*?\}\}/.test(text)) sql.push(n.name);
    }
  }
  if (secrets.length) add('fix', 'secret', 'A password or key is written inside the workflow', `Found ${[...new Set(secrets.map(([n, what]) => `${what} in “${n}”`))].slice(0, 4).join(', ')}. Everyone who gets this file can use it.`, 'Move it into n8n’s Credentials. Then make a new key and switch the old one off, because the old one has been copied.', secrets.map(([n]) => n));
  if (sql.length) add('fix', 'sql', 'Strangers could change your database', `${list(sql)} puts text from outside straight into a database command.`, 'Use $1, $2 in the query and fill them under “Query Parameters”.', sql);
  if (missing.length) add('fix', 'missing-step', 'It asks for a step that does not exist', [...new Set(missing.map(([n, r]) => `“${n}” looks for “${r}”`))].slice(0, 4).join(', ') + '. n8n stops with an error there.', 'The step was probably renamed or deleted. Correct the name inside the expression.', missing.map(([n]) => n));
  if (broken.length) add('fix', 'broken-line', 'A line leads to a step that is gone', `The file connects to ${list(broken)}, which is not in the workflow.`, 'Open the workflow, connect the steps again and save it.');
  const nowhere = on.filter((n) => { const p = n.parameters || {}; return short(n) === 'slack' && Number(n.typeVersion) >= 2 && (p.resource || 'message') === 'message' && (p.operation || 'post') === 'post' && !p.select; });
  if (nowhere.length) add('fix', 'slack-no-channel', 'Slack is not told where to post', `${list(nowhere.map((n) => n.name))} ${many(nowhere.length, 'has', 'have')} no channel or person chosen${nowhere.some((n) => n.parameters?.channel) ? ' in the format this version needs' : ''}. n8n refuses to switch the workflow on.`, 'Open the step, set “Send Message To” to Channel or User, and choose one.', nowhere.map((n) => n.name));
  if (unfinished.length) add('fix', 'placeholder', 'Something still has to be filled in', `${list(unfinished)} ${many(new Set(unfinished).size, 'has', 'have')} example text such as “YOUR_API_KEY” where a real value belongs.`, 'Fill it in, or choose a saved credential.', unfinished);

  // Doors that are open
  const hooks = kind(/^webhook$/).filter((n) => (n.parameters?.authentication || 'none') === 'none');
  if (hooks.length) add('should', 'open-webhook', 'Anyone with the web address can start it', `${list(hooks.map((n) => n.name))} ${many(hooks.length, 'has', 'have')} no password. A stranger who finds the address can send in fake data.`, 'Set “Authentication” to Header Auth. If the sender can’t do that (Stripe and others), check its signature in the first step.', hooks.map((n) => n.name));
  if (plain.length) add('should', 'not-encrypted', 'Data travels unprotected', `${list(plain)} ${many(new Set(plain).size, 'uses', 'use')} an address that starts with http://, so others on the way can read it.`, 'Use https:// if the service offers it.', plain);

  // Twice, or never
  const twice = on.filter((n) => n.retryOnFail && sends(n));
  if (twice.length) add('should', 'sent-twice', 'A message could go out twice', `${list(twice.map((n) => n.name))} ${many(twice.length, 'tries', 'try')} again after an error. If the message did go out and only the answer got lost, the customer gets it again.`, 'Switch off “Retry On Fail” for steps that send something, and let the error alert tell you.', twice.map((n) => n.name));
  const answers = kind(/^respondToWebhook$/), waiting = kind(/^webhook$/).filter((n) => n.parameters?.responseMode === 'responseNode');
  const unanswered = waiting.filter((n) => { const r = reach(n.name); return !answers.some((a) => r.has(a.name)); });
  if (unanswered.length) add('should', 'no-answer', 'The sender never gets your real answer', `${list(unanswered.map((n) => n.name))} ${many(unanswered.length, 'waits', 'wait')} for a “Respond to Webhook” step, but no such step follows.`, 'Add the step, or set “Respond” to “When Last Node Finishes”.', unanswered.map((n) => n.name));
  const loops = kind(/^splitInBatches$/).filter((n) => next.has(n.name) && !reach(n.name).has(n.name));
  if (loops.length) add('fix', 'one-round-loop', 'The loop only runs once', `Nothing leads back to ${list(loops.map((n) => n.name))}, so only the first batch is handled and the rest is skipped.`, 'Connect the last step of the loop back to the loop step.', loops.map((n) => n.name));
  const alive = new Set(starts.flatMap((n) => [n.name, ...reach(n.name)]));
  const dead = starts.length ? on.filter((n) => !alive.has(n.name) && !helpers.has(n.name) && !STARTS.test(short(n))) : [];
  if (!starts.length && on.length) add('should', 'no-start', 'Nothing starts this workflow', 'It has no trigger, so it can’t run by itself.', 'Add a trigger, such as a schedule or a webhook.');
  if (dead.length) add('know', 'never-runs', `${many(dead.length, 'A step never runs', 'Some steps never run')}`, `No line leads from a trigger to ${list(dead.map((n) => n.name))}.`, `Connect ${many(dead.length, 'it', 'them')}, or delete what you don’t need.`, dead.map((n) => n.name));

  // Smaller things
  const clocks = kind(/^(?:scheduleTrigger|cron)$/);
  if (clocks.length && settings && !settings.timezone) add('know', 'time-zone', 'The time zone is not set', `${list(clocks.map((n) => n.name))} ${many(clocks.length, 'follows', 'follow')} the clock of the n8n server, which may not be yours.`, 'Choose your time zone in the workflow’s settings.', clocks.map((n) => n.name));
  const calls = kind(/^httpRequest$/).filter((n) => !n.retryOnFail && /^(?:GET)?$/.test(n.parameters?.method || n.parameters?.requestMethod || ''));
  if (automatic.length && calls.length) add('know', 'no-retry', 'One short outage stops everything', `${list(calls.map((n) => n.name))} ${many(calls.length, 'reads', 'read')} from another service and ${many(calls.length, 'gives', 'give')} up after one try.`, 'Switch on “Retry On Fail” in the step’s settings. It is safe here because these steps only read.', calls.map((n) => n.name));
  const pinned = Object.keys(workflow.pinData || {}).filter((k) => byName.has(k) && workflow.pinData[k]?.length);
  if (pinned.length) add('should', 'saved-test-data', 'Test data is saved inside the file', `${list(pinned)} ${many(pinned.length, 'holds', 'hold')} pinned data. If it came from a real customer, you share it with the file.`, 'Unpin the data before you share or hand over the workflow.', pinned);
  const off = nodes.filter((n) => n.disabled);
  if (off.length) add('know', 'switched-off', `${many(off.length, 'A step is', 'Some steps are')} switched off`, `${list(off.map((n) => n.name))} ${many(off.length, 'does', 'do')} nothing at the moment.`, 'Delete it, or switch it on again if it was only off for a test.', off.map((n) => n.name));

  const order = Object.keys(LEVELS);
  findings.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level));
  return { name: workflow.name, steps: nodes.length, runsByItself: automatic.length > 0, findings, count: Object.fromEntries(order.map((l) => [l, findings.filter((f) => f.level === l).length])) };
}

export { LEVELS };
