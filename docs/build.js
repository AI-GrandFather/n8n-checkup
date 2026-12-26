// Copies the checker and the sample next to the web page. Run: npm run build
import { cp, mkdir } from 'node:fs/promises';
const at = (p) => new URL(p, import.meta.url);
await mkdir(at('lib/'), { recursive: true });
for (const f of ['core.js', 'report.js']) await cp(at(`../src/${f}`), at(`lib/${f}`));
await cp(at('../examples/new-lead.json'), at('lib/new-lead.json'));
