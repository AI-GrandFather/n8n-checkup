import { LEVELS } from './core.js';
/** One line that sums up a result. */
export function verdict(r) {
  if (!r.steps) return 'This workflow is empty.';
  if (r.count.fix) return `${r.count.fix} ${r.count.fix === 1 ? 'thing' : 'things'} to fix before you rely on it.`;
  if (r.count.should) return `Nothing urgent, but ${r.count.should} ${r.count.should === 1 ? 'thing' : 'things'} worth fixing.`;
  return r.count.know ? 'Looks good. A few small notes.' : 'No problems found.';
}
export function toText(r, color = (s) => s) {
  const lines = ['', `  ${color(r.name, 'bold')}  ${color(`${r.steps} steps`, 'dim')}`, `  ${verdict(r)}`];
  for (const [level, label] of Object.entries(LEVELS)) {
    const found = r.findings.filter((f) => f.level === level);
    if (found.length) lines.push('', `  ${color(label, level)}`);
    for (const f of found) lines.push(`    ${color(f.title, 'bold')}  ${color(f.rule, 'dim')}`, `      ${f.why}`, `      ${color('How:', 'dim')} ${f.fix}`);
  }
  return lines.join('\n');
}
