// One shared read-only BVH per bake. Each job owns disjoint output pixels.
// Cap parallelism to leave room for the desktop and other asset production.
import { availableParallelism } from 'node:os';
import { Worker, parentPort, workerData } from 'node:worker_threads';

export function serve(url, init) {
  if (workerData?.baker !== url) return;
  const run = init(workerData.payload);
  parentPort.on('message', job => {
    run(job);
    parentPort.postMessage(true);
  });
}

export async function distribute(url, payload, tasks, limit = 20) {
  const count = Math.max(1, Math.min(tasks.length, limit, availableParallelism() - 2));
  const workers = [];
  let next = 0;
  function task(resolve, reject) {
    const worker = new Worker(new URL(url), { workerData: { baker: url, payload } });
    workers.push(worker);
    function dispatch() {
      if (next === tasks.length) return resolve();
      worker.postMessage(tasks[next++]);
    }
    worker.on('error', reject).on('message', dispatch);
    worker.on('exit', code => reject(new Error('Bake worker stopped unexpectedly (' + code + ')')));
    dispatch();
  }
  try {
    await Promise.all(Array.from({length: count}, () => new Promise(task)));
  } finally {
    await Promise.all(workers.map(worker => worker.terminate()));
  }
}
