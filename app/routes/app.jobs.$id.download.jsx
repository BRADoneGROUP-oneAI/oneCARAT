import db from "../db.server";
import { appContext } from "../services/context.server";
import { isCsv } from "../services/spreadsheet.server";

export const loader = async ({ request, params }) => {
  const { shop } = await appContext(request);
  const job = await db.job.findFirst({
    where: {
      id: params.id,
      shop: shop.shop,
      type: "export",
      status: "done",
    },
  });
  if (!job?.file) return new Response("Not found", { status: 404 });
  return new Response(job.file, {
    headers: {
      "Content-Type": isCsv(job.fileName)
        ? "text/csv; charset=utf-8"
        : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${job.fileName}"`,
      "Cache-Control": "no-store",
    },
  });
};
