// Puts the built app on the gh-pages branch, which GitHub Pages serves: npm run publish-site
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
const remote = git('.', 'remote', 'get-url', 'origin'), from = git('.', 'rev-parse', '--short', 'HEAD');
if (git('.', 'status', '--porcelain')) { console.error('Commit your changes first, so the site matches a commit.'); process.exit(1); }
const name = git('.', 'log', '-1', '--format=%an'), email = git('.', 'log', '-1', '--format=%ae');
const dir = mkdtempSync(join(tmpdir(), 'site-'));
cpSync('dist', dir, { recursive: true });
writeFileSync(join(dir, '.nojekyll'), '');
git(dir, 'init', '-q', '-b', 'gh-pages');
git(dir, 'add', '-A');
git(dir, '-c', `user.name=${name}`, '-c', `user.email=${email}`, 'commit', '-q', '-m', `Publish ${from}`);
// The branch only ever holds the newest build, so the recordings don't pile up in its history.
git(dir, 'push', '-q', '--force', remote, 'gh-pages');
console.log(`Published ${from}. GitHub Pages takes a minute or two to show it.`);
