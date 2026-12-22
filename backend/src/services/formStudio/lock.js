/**
 * Tiny in-process helpers.
 *  - runExclusive(key, fn): one job at a time per key (stops the background watcher and a manual
 *    "check now" from emailing the same student twice).
 *  - startJob / getJob: run a long task (many emails) in the background and let the UI poll,
 *    so no HTTP request has to stay open for minutes behind Vercel's proxy.
 * Form Studio is designed for a single API instance (as your Docker setup is).
 */
const tails = new Map();

const runExclusive = (key, fn) => {
  const prev = tails.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  tails.set(key, next);
  next.catch(() => {}).finally(() => {
    if (tails.get(key) === next) tails.delete(key);
  });
  return next;
};

const jobs = new Map();

const startJob = (key, fn) => {
  const existing = jobs.get(key);
  if (existing && existing.running) return existing;
  const job = { key, running: true, startedAt: new Date().toISOString(), finishedAt: null, progress: {}, result: null, error: '' };
  jobs.set(key, job);
  Promise.resolve()
    .then(() => fn(job))
    .then((result) => { job.result = result; })
    .catch((err) => { job.error = String(err?.message || err).slice(0, 300); })
    .finally(() => { job.running = false; job.finishedAt = new Date().toISOString(); });
  return job;
};

const getJob = (key) => jobs.get(key) || null;

module.exports = { runExclusive, startJob, getJob };
