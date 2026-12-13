// Benchmark: 400 seats × 512 samples (target < 300 ms).   node tools/bench-ranking.ts
import { rankSeats } from '../src/core/ranking.ts';
import { syntheticLayout } from '../tests/helpers/synthetic.ts';

const layout = syntheticLayout({ rows: 20, cols: 20, aisleCols: [4, 17], crossAisleRows: [8], reclinerRows: [19] });
const times: number[] = [];
for (let i = 0; i < 7; i++) {
  const t0 = performance.now();
  rankSeats(layout, { samples: 512, groupSize: 3 });
  times.push(performance.now() - t0);
}
times.sort((a, b) => a - b);
console.log(`seats=${layout.seats.length} samples=512 k=3  median ${times[3]!.toFixed(0)} ms  min ${times[0]!.toFixed(0)} ms  max ${times[6]!.toFixed(0)} ms (first run includes JIT warm-up)`);
