// Every outbound call goes through io.fetch, which counts subrequests against a budget.
// Cloudflare limits subrequests per invocation (50 on the free plan, 1000 on paid), and going over
// throws in the middle of the work. Callers check io.left() before each unit of work and stop cleanly.
// SUBREQUEST_BUDGET (optional env var) overrides the default, which is safe on the free plan.

export const DEFAULT_BUDGET = 45;

export class BudgetError extends Error {
  constructor() { super('subrequest budget exhausted'); this.name = 'BudgetError'; }
}

export function budgetFor(env) {
  const n = parseInt(env && env.SUBREQUEST_BUDGET, 10);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_BUDGET;
}

export function createIO(env, { limit, fetchImpl } = {}) {
  const f = fetchImpl || ((url, init) => fetch(url, init));
  const io = {
    env,
    used: 0,
    limit: limit || budgetFor(env),
    left() { return io.limit - io.used; },
    async fetch(url, init) {
      if (io.used >= io.limit) throw new BudgetError();
      io.used++;
      return f(url, init);
    }
  };
  return io;
}
