import { PrismaClient } from "@prisma/client";

// DATABASE_URL overrides the location in schema.prisma. Tests use it so they
// never touch the real database.
const options = process.env.DATABASE_URL
  ? { datasourceUrl: process.env.DATABASE_URL }
  : undefined;

if (process.env.NODE_ENV !== "production") {
  if (!global.prismaGlobal) {
    global.prismaGlobal = new PrismaClient(options);
  }
}

const prisma = global.prismaGlobal ?? new PrismaClient(options);

export default prisma;
