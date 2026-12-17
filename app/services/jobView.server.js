import db from "../db.server.js";
import { formatDate } from "./shop.server.js";

// Everything a page needs about a job, without the stored file.
const FIELDS = {
  id: true,
  type: true,
  trigger: true,
  status: true,
  progress: true,
  total: true,
  message: true,
  result: true,
  rates: true,
  fileName: true,
  createdAt: true,
  startedAt: true,
  finishedAt: true,
};

const RUNNING = ["queued", "running"];

function view(job, timezone) {
  if (!job) return null;
  const { createdAt, startedAt, finishedAt, ...rest } = job;
  return {
    ...rest,
    when: formatDate(finishedAt ?? createdAt, timezone),
    seconds:
      startedAt && finishedAt
        ? Math.max(1, Math.round((finishedAt - startedAt) / 1000))
        : null,
  };
}

export async function activeJob(shop, types) {
  const job = await db.job.findFirst({
    where: { shop: shop.shop, status: { in: RUNNING }, type: { in: types } },
    orderBy: { createdAt: "asc" },
    select: FIELDS,
  });
  return view(job, shop.timezone);
}

export async function recentJobs(shop, types, take = 50) {
  const jobs = await db.job.findMany({
    where: {
      shop: shop.shop,
      status: { notIn: [...RUNNING, "checked"] },
      type: { in: types },
    },
    orderBy: { createdAt: "desc" },
    take,
    select: FIELDS,
  });
  return jobs.map((job) => view(job, shop.timezone));
}

export async function findJob(shop, id) {
  const job = await db.job.findFirst({
    where: { id, shop: shop.shop },
    select: FIELDS,
  });
  return view(job, shop.timezone);
}
