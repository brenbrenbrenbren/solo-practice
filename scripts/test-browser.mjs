// Runs every browser check against the built app, one after another, and stops at nothing: npm run test:browser
import { spawnSync } from 'node:child_process';

const runs = [['song'], ['keys'], ['discover'], ['walkthrough'], ['walkthrough', { LINKED: '1' }], ['imports'], ['likes']];
const failed = [];
for (const [name, env] of runs) {
  const label = env ? `${name} (${Object.keys(env)})` : name;
  const r = spawnSync('node', [`test/${name}.mjs`], { env: { ...process.env, ...env }, encoding: 'utf8', timeout: 300_000 });
  const lines = `${r.stdout}${r.stderr}`.split('\n'), ok = r.status === 0;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${lines.filter((l) => l.startsWith('ok')).length} checks passed`);
  if (!ok) { failed.push(label); console.log(lines.filter((l) => l && !l.startsWith('ok')).slice(0, 30).join('\n')); }
}
if (failed.length) process.exit(1);
