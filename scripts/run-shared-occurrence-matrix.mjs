// Independent fresh Chrome processes in forward/reverse order, one process at a time.
import { spawn } from 'node:child_process';
import { mkdir, open, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const lifecycle = process.argv.includes('--lifecycle');
const root = process.env.BENCHMARK_OUTPUT || (lifecycle ? '/tmp/mutable-lifecycle' : '/tmp/mutable-shared-occurrences');
const conditions = lifecycle ? ['space-independent','space-hidden','space-released','space-visible','culling-1','culling-10','culling-100'] : [
  'baseline',
  'space-alone',
  'space-hidden',
  'space-visible',
  'manager',
  'portals-1',
  'portals-5',
  'portals-10',
  'portals-unrelated',
  'portals-collapsed',
  'portals-hidden',
];
const results = [];
for (const headed of lifecycle ? [false] : [false, true]) {
  const cases = headed ? ['manager', 'portals-5'] : conditions;
  for (const repeat of [0, 1]) {
    const ordered = repeat ? [...cases].reverse() : cases;
    for (const [index, condition] of ordered.entries())
      for (const compact of (repeat + index) % 2 ? [0, 1] : [1, 0]) {
        const dir = path.join(root, [headed ? 'headed' : 'headless', repeat, condition, compact].join('-'));
        await mkdir(dir, { recursive: true });
        const resultPath = path.join(dir, 'verified.json');
        let row;
        try {
          row = JSON.parse(await readFile(resultPath, 'utf8'));
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
        if (row && condition.startsWith('portals-') && row.occurrence.placementFixture !== 'below-paragraph')
          row = undefined;
        if (!row) {
          const log = await open(path.join(dir, 'browser.log'), 'w');
          try {
            await new Promise((resolve, reject) => {
              const child = spawn(process.execPath, ['scripts/benchmark-flint-typing-browser.mjs'], {
                stdio: ['ignore', log.fd, log.fd],
                env: {
                  ...process.env,
                  BENCHMARK_OUTPUT: dir,
                  OCCURRENCE_CONDITION: condition,
                  BENCHMARK_COMPACT: String(compact),
                  BENCHMARK_FLINT_PORTALS: condition === 'baseline' ? 'false' : 'true',
                  BENCHMARK_PERSISTENT_SPACE: condition.startsWith('space-') ? '1' : '',
                  SCROLLSPACE_COMPARE: '1',
                  BENCHMARK_RELEASE_FLINT: condition === 'space-hidden' ? '0' : '1',
                  BENCHMARK_VAULT_SIZE: '1000',
                  BENCHMARK_SKIP_CPU_PROFILE: '1',
                  BENCHMARK_SKIP_SCREENSHOT: '1',
                  BENCHMARK_HEADED: headed ? '1' : '0',
                  BENCHMARK_NATIVE_GPU: headed ? '1' : '0',
                },
              });
              child.on('error', reject);
              child.on('exit', (code) =>
                code === 0 ? resolve() : reject(Error('Failed ' + dir + '; see browser.log')),
              );
            });
          } finally {
            await log.close();
          }
          const { result } = JSON.parse(await readFile(path.join(dir, 'results.json'), 'utf8'));
          row = { headed, repeat, condition, compact, ...result };
          await writeFile(resultPath, JSON.stringify(row));
        }
        results.push(row);
        await writeFile(path.join(root, 'matrix.json'), JSON.stringify(results));
        console.log(results.length, dir);
      }
  }
}
