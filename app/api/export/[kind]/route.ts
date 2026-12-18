import { buildBackup } from "@/features/backup/queries";
import { IMPORT_TEMPLATE_FILENAME, buildImportTemplate } from "@/features/backup/template";
import { csvHeader, csvRow } from "@/features/expenses/csv";
import { parseLedgerParams } from "@/features/expenses/filters";
import { ledgerBatches } from "@/features/expenses/queries";
import { requireUser } from "@/lib/auth/require-user";
import { todayInDhaka } from "@/lib/domain/dates";

// Spec 02 FR-2.10; task T2.3. `GET /api/export/csv?<history filter params>` streams the
// filtered history as CSV, 1,000 rows per database batch.
// Spec 10 FR-10.1; task T8.1. `GET /api/export/backup` downloads everything as JSON.
// Spec 10 FR-10.6; task T8.1c. `GET /api/export/template` downloads the import template.

type Params = { params: Promise<{ kind: string }> };

export async function GET(request: Request, { params }: Params) {
  const user = await requireUser();
  const { kind } = await params;
  if (kind === "backup") return backup(user.id);
  if (kind === "template") return template();
  if (kind !== "csv") return new Response("Not found", { status: 404 });

  const { searchParams } = new URL(request.url);
  const raw: Record<string, string[]> = {};
  for (const key of new Set(searchParams.keys())) raw[key] = searchParams.getAll(key);
  const { filters } = parseLedgerParams(raw); // page/per are ignored: the export is the full set

  const batches = ledgerBatches(user.id, filters);
  const encoder = new TextEncoder();
  let headerSent = false;

  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        if (!headerSent) {
          headerSent = true;
          controller.enqueue(encoder.encode(csvHeader()));
          return;
        }
        const next = await batches.next();
        if (next.done) {
          controller.close();
          return;
        }
        controller.enqueue(encoder.encode(next.value.map(csvRow).join("")));
      } catch (error) {
        console.error("CSV export failed", error);
        controller.error(error);
      }
    },
    async cancel() {
      await batches.return(undefined);
    },
  });

  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename=hisabnikash-${todayInDhaka()}.csv`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function backup(userId: string): Promise<Response> {
  const data = await buildBackup(userId);
  return jsonFile(JSON.stringify(data), `hisabnikash-backup-${todayInDhaka()}.json`);
}

/** Indented, since people fill it in by hand. */
function template(): Response {
  return jsonFile(JSON.stringify(buildImportTemplate(), null, 2), IMPORT_TEMPLATE_FILENAME);
}

function jsonFile(body: string, filename: string): Response {
  return new Response(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename=${filename}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
