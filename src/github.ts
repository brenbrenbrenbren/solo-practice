/**
 * Keeps likes, progress, requests and routines as plain JSON files in a private GitHub repository, so any
 * person or agent who can open that repository can read and write them. docs/likes-and-requests.md has the format.
 *
 * Reads take one request for everything. Writes go one at a time and wait on the device while it is offline.
 */
import type { Db, Snap } from './sync';

const CODE = 'data-link', WAITING = 'data-waiting';
const FOLDERS = ['requests', 'routines', 'videos', 'licks'];

export interface Link { repo: string; token: string }

/** A link code is "owner/repository:token". */
export function readCode(code: string): Link | null {
  const m = /^\s*([\w.-]+\/[\w.-]+)\s*:\s*(\w{20,})\s*$/.exec(code);
  return m ? { repo: m[1], token: m[2] } : null;
}

const kept = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const keep = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* storage is blocked */ } };
export const savedCode = () => kept(CODE);
export const saveCode = (code: string | null) => { keep(CODE, code); if (code === null) keep(WAITING, null); };

const toBase64 = (s: string) => { let out = ''; for (const b of new TextEncoder().encode(s)) out += String.fromCharCode(b); return btoa(out); };

export class GitHub implements Db {
  private shas = new Map<string, string>();
  private files: Promise<Map<string, Snap[]>> | null = null;
  private waiting: Record<string, unknown> = JSON.parse(kept(WAITING) ?? '{}');
  private sending = false;

  constructor(private link: Link) {
    window.addEventListener('online', () => void this.send());
  }

  private call(path: string, init: RequestInit = {}) {
    return fetch(`https://api.github.com/${path}`, { ...init, cache: 'no-store', headers: { Authorization: `Bearer ${this.link.token}`, Accept: 'application/vnd.github+json' } });
  }

  /** Every file the app reads. Throws when the repository can't be opened. */
  load(): Promise<Map<string, Snap[]>> {
    return (this.files ??= this.read().catch((e) => { this.files = null; throw e; }));
  }

  private async read() {
    const [owner, name] = this.link.repo.split('/');
    const tree = FOLDERS.map((f) => `${f}: object(expression: "HEAD:${f}") { ... on Tree { entries { name oid object { ... on Blob { text } } } } }`).join(' ');
    const r = await this.call('graphql', { method: 'POST', body: JSON.stringify({ query: `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${tree} } }`, variables: { owner, name } }) });
    const repo = r.ok ? (await r.json()).data?.repository : null;
    if (!repo) throw new Error(`the likes repository did not open (${r.status})`);
    return new Map(FOLDERS.map((f) => [f, ((repo[f]?.entries ?? []) as { name: string; oid: string; object: { text?: string } }[]).flatMap((e): Snap[] => {
      if (!e.name.endsWith('.json')) return [];
      const id = e.name.slice(0, -5);
      this.shas.set(`${f}/${id}`, e.oid);
      try { const d = JSON.parse(e.object.text ?? ''); return [{ id, exists: true, data: () => d }]; } catch { return []; }
    })]));
  }

  collection(path: string) {
    const get = async () => ({ docs: (await this.load()).get(path) ?? [] });
    return { get, onSnapshot: (ok: (s: { docs: Snap[] }) => void, bad?: (e: unknown) => void) => { get().then(ok, bad); return () => {}; } };
  }

  doc(path: string) {
    return { set: (v: unknown) => { this.waiting[path] = v; this.save(); return this.send(); } };
  }

  private save() { keep(WAITING, JSON.stringify(this.waiting)); }

  /** Two writes at once would collide, because each one is a commit. */
  async send() {
    if (this.sending) return;
    this.sending = true;
    try {
      for (let path; (path = Object.keys(this.waiting)[0]);) {
        const v = this.waiting[path];
        if (!(await this.put(path, v))) break;
        if (this.waiting[path] === v) { delete this.waiting[path]; this.save(); }
      }
    } catch (e) { console.warn('sync', e); } finally { this.sending = false; }
  }

  private async put(path: string, v: unknown, again = true): Promise<boolean> {
    const url = `repos/${this.link.repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}.json`;
    const r = await this.call(url, { method: 'PUT', body: JSON.stringify({ message: `Update ${path}`, content: toBase64(JSON.stringify(v, null, 1)), sha: this.shas.get(path) }) });
    if (r.ok) { this.shas.set(path, (await r.json()).content.sha); return true; }
    if (again && (r.status === 409 || r.status === 422)) { // changed somewhere else since it was read
      const now = await this.call(url);
      if (now.ok) this.shas.set(path, (await now.json()).sha); else this.shas.delete(path);
      return this.put(path, v, false);
    }
    console.warn('sync', path, r.status);
    return false;
  }
}
