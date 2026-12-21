import { PrismaClient } from "@prisma/client";

// The app uses DATABASE_URL from the environment (Supabase Postgres). Tests
// set global.prismaTestAdapter to an in-memory Postgres, so they never touch
// the real database.
const options = global.prismaTestAdapter
  ? { adapter: global.prismaTestAdapter }
  : undefined;

if (process.env.NODE_ENV !== "production") {
  if (!global.prismaGlobal) {
    global.prismaGlobal = new PrismaClient(options);
  }
}

const prisma = global.prismaGlobal ?? new PrismaClient(options);

export default prisma;
