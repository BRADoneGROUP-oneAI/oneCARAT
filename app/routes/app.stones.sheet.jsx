import { appContext } from "../services/context.server";
import { stonesByCode } from "../services/setups.server";
import { stoneCsv, stoneWorkbook } from "../services/stoneSheet.server";

const XLSX =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

// The stone template and the export of the saved stones.
export const loader = async ({ request }) => {
  const { shop, plan } = await appContext(request);
  if (!plan.stones || !plan.spreadsheet)
    return new Response("Not found", { status: 404 });
  const url = new URL(request.url);
  const template = url.searchParams.has("template");
  const csv = !template && url.searchParams.get("format") === "csv";
  const stones = template
    ? []
    : Object.values(await stonesByCode(shop.shop)).sort((a, b) =>
        a.code.localeCompare(b.code),
      );
  const fileName = template
    ? "stone-template.xlsx"
    : csv
      ? "stones.csv"
      : "stones.xlsx";
  const body = csv
    ? stoneCsv(stones)
    : await stoneWorkbook(stones, { template });
  return new Response(body, {
    headers: {
      "Content-Type": csv ? "text/csv; charset=utf-8" : XLSX,
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "no-store",
    },
  });
};
