import { stretch, type StretchJob } from './stretch';

onmessage = (e: MessageEvent<{ id: number; job: StretchJob }>) => {
  const out = stretch(e.data.job);
  postMessage({ id: e.data.id, out }, { transfer: out.map((c) => c.buffer) });
};
