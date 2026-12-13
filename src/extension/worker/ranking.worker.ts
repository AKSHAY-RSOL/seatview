// Web Worker: runs the Monte Carlo ranking off the main thread.
// Created by the side panel with
//   new Worker(new URL('../worker/ranking.worker.ts', import.meta.url), { type: 'module' })
import { type RankRequest, handleRankRequest } from './protocol.ts';

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<RankRequest>) => void) | null;
  postMessage: (msg: unknown) => void;
};

ctx.onmessage = (e) => ctx.postMessage(handleRankRequest(e.data));
