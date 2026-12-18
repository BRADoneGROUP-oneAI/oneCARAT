import { randomUUID } from "node:crypto";
import db from "../db.server.js";
import { createGql } from "./gql.server.js";
import { getPlan } from "./plans.server.js";
import { runPriceUpdate, runUndo } from "./priceUpdate.server.js";
import { getSnapshot } from "./rates.server.js";
import { findShop } from "./shop.server.js";
import { runExport, runImport } from "./spreadsheet.server.js";

const LOCK_MINUTES = 5;
const MAX_STORES_AT_ONCE = 3;
const MAX_ATTEMPTS = 2;
const KEEP_JOBS = 50;
const KEEP_UNDO = 10;

const minutesFromNow = (minutes) => new Date(Date.now() + minutes * 60 * 1000);

const RUNNERS = {
  update: runPriceUpdate,
  undo: runUndo,
  export: runExport,
  import: runImport,
};

// Kept on globalThis so reloading code in development does not start a second
// worker next to the first.
const worker = (globalThis.__priceWorker ??= { timer: null, busy: new Set() });

async function defaultAdmin(shop) {
  const { unauthenticated } = await import("../shopify.server.js");
  return (await unauthenticated.admin(shop)).admin;
}

export async function enqueueJob({
  shop,
  type,
  trigger = "manual",
  params = {},
  rates,
  file,
  fileName,
  start = true,
}) {
  // A repeat of a job that is still waiting only needs its rates refreshed.
  if (type === "update") {
    const waiting = await db.job.findMany({
      where: { shop, type, status: "queued" },
    });
    const same = waiting.find(
      (job) => JSON.stringify(job.params) === JSON.stringify(params),
    );
    if (same) {
      return db.job.update({
        where: { id: same.id },
        data: { trigger, ...(rates ? { rates } : {}) },
      });
    }
  }
  const job = await db.job.create({
    data: { shop, type, trigger, params, rates, file, fileName },
  });
  if (start) wakeWorker();
  return job;
}

export function wakeWorker() {
  setImmediate(() => {
    runWaitingJobs().catch((error) =>
      console.error("Job worker failed", error),
    );
  });
}

export function startWorker() {
  clearInterval(worker.timer);
  worker.timer = setInterval(() => {
    queueDueStores()
      .then(() => runWaitingJobs())
      .catch((error) => console.error("Job worker failed", error));
  }, 30 * 1000);
  worker.timer.unref?.();
}

// Queues an automatic update for every store whose time has come.
export async function queueDueStores(now = new Date()) {
  const due = await db.shop.findMany({
    where: {
      autoEnabled: true,
      pausedReason: null,
      uninstalledAt: null,
      nextRunAt: { lte: now },
    },
    select: { shop: true, nextRunAt: true, intervalMinutes: true },
  });
  for (const { shop, nextRunAt, intervalMinutes } of due) {
    // Only one server wins this, so a store is never queued twice.
    const { count } = await db.shop.updateMany({
      where: { shop, nextRunAt },
      data: {
        nextRunAt: new Date(now.getTime() + intervalMinutes * 60 * 1000),
      },
    });
    if (count)
      await enqueueJob({ shop, type: "update", trigger: "auto", start: false });
  }
}

export async function runWaitingJobs(options = {}) {
  const waiting = await db.job.findMany({
    where: { status: { in: ["queued", "running"] } },
    select: { shop: true },
    distinct: ["shop"],
    orderBy: { createdAt: "asc" },
  });
  const started = [];
  for (const { shop } of waiting) {
    if (worker.busy.size >= MAX_STORES_AT_ONCE) break;
    if (worker.busy.has(shop)) continue;
    worker.busy.add(shop);
    started.push(
      runStoreJobs(shop, options)
        .catch((error) => console.error(`Jobs failed for ${shop}`, error))
        .finally(() => worker.busy.delete(shop)),
    );
  }
  await Promise.all(started);
}

async function runStoreJobs(
  shop,
  { getAdmin = defaultAdmin, rates = getSnapshot } = {},
) {
  const token = randomUUID();
  const { count } = await db.shop.updateMany({
    where: {
      shop,
      OR: [{ lockedUntil: null }, { lockedUntil: { lt: new Date() } }],
    },
    data: { lockToken: token, lockedUntil: minutesFromNow(LOCK_MINUTES) },
  });
  if (!count) return;

  const keepLock = setInterval(() => {
    db.shop
      .updateMany({
        where: { shop, lockToken: token },
        data: { lockedUntil: minutesFromNow(LOCK_MINUTES) },
      })
      .catch((error) => console.error("Could not extend the job lock", error));
  }, 60 * 1000);
  keepLock.unref?.();

  try {
    // We hold the lock, so anything still marked running was cut off by a restart.
    await db.job.updateMany({
      where: { shop, status: "running", attempts: { gte: MAX_ATTEMPTS } },
      data: {
        status: "failed",
        message: "This was interrupted and could not finish.",
        finishedAt: new Date(),
      },
    });
    await db.job.updateMany({
      where: { shop, status: "running" },
      data: { status: "queued" },
    });

    for (;;) {
      const job = await db.job.findFirst({
        where: { shop, status: "queued" },
        orderBy: { createdAt: "asc" },
      });
      if (!job) break;
      await runJob(job, { getAdmin, rates });
    }
    await tidyHistory(shop);
  } finally {
    clearInterval(keepLock);
    await db.shop.updateMany({
      where: { shop, lockToken: token },
      data: { lockToken: null, lockedUntil: null },
    });
  }
}

async function runJob(job, { getAdmin, rates }) {
  await db.job.update({
    where: { id: job.id },
    data: {
      status: "running",
      startedAt: new Date(),
      attempts: { increment: 1 },
    },
  });
  let outcome;
  try {
    const shop = await findShop(job.shop);
    if (!shop || shop.uninstalledAt)
      throw new Error("The app is not installed");
    const plan = await getPlan(shop);
    if (!plan || (job.trigger === "auto" && !plan.automation)) {
      outcome = {
        status: "review",
        message: plan
          ? `Automatic updates are not part of the ${plan.label} plan.`
          : "Choose a plan to keep updating prices.",
      };
    } else {
      outcome = await RUNNERS[job.type]({
        job,
        shop,
        plan,
        gql: createGql(await getAdmin(job.shop)),
        getSnapshot: rates,
        progress: (data) => db.job.update({ where: { id: job.id }, data }),
      });
    }
  } catch (error) {
    console.error(`Job ${job.id} (${job.type}) failed`, error);
    const saved = await db.job.findUnique({
      where: { id: job.id },
      select: { result: true, params: true },
    });
    const execution = saved?.params?.execution;
    const changed =
      job.type === "update"
        ? await db.priceChange.count({
            where: { jobId: job.id, status: "applied", priceChanged: true },
          })
        : 0;
    outcome = {
      status: "failed",
      message:
        "This job could not finish. Some prices may already have changed. Check the history before trying again or undoing the update.",
      ...(job.type === "update"
        ? {
            result: {
              ...(execution
                ? {
                    wholeStore: execution.wholeStore,
                    previousRates: execution.previousRates,
                    previousRatesUpdatedAt: execution.previousRatesUpdatedAt,
                    ratesCommitted: false,
                  }
                : {}),
              ...saved?.result,
              changed,
              partial: true,
            },
          }
        : {}),
    };
  }

  const {
    status,
    message,
    result,
    rates: used,
    file,
    fileName,
    next,
  } = outcome;
  await db.job.update({
    where: { id: job.id },
    data: {
      status,
      message,
      finishedAt: new Date(),
      ...(result ? { result } : {}),
      ...(used ? { rates: used } : {}),
      ...(file !== undefined ? { file } : {}),
      ...(fileName ? { fileName } : {}),
    },
  });
  if (status === "review" && job.trigger === "auto") {
    await db.shop.update({
      where: { shop: job.shop },
      data: { pausedReason: message },
    });
  }
  if (next) await enqueueJob({ shop: job.shop, start: false, ...next });
}

async function tidyHistory(shop) {
  const finished = { notIn: ["queued", "running"] };
  const old = await db.job.findMany({
    where: { shop, status: finished },
    orderBy: { createdAt: "desc" },
    skip: KEEP_JOBS,
    select: { id: true },
  });
  if (old.length)
    await db.job.deleteMany({
      where: { id: { in: old.map((job) => job.id) } },
    });

  const pastUndo = await db.job.findMany({
    where: { shop, type: "update", status: finished },
    orderBy: { createdAt: "desc" },
    skip: KEEP_UNDO,
    select: { id: true },
  });
  if (pastUndo.length)
    await db.priceChange.deleteMany({
      where: { jobId: { in: pastUndo.map((job) => job.id) } },
    });
}

// The update that can be undone: the latest one that changed prices, unless it
// has been undone already.
export async function undoableJob(shop) {
  const job = await db.job.findFirst({
    where: { shop, type: "update", status: { notIn: ["queued", "running"] } },
    orderBy: { createdAt: "desc" },
  });
  if (!job || job.result?.undone) return null;
  const changed = await db.priceChange.count({
    where: {
      jobId: job.id,
      shop,
      priceChanged: true,
      restored: false,
      status: { in: ["applied", "pending"] },
    },
  });
  if (!changed) return null;
  return { ...job, result: { ...job.result, changed } };
}
