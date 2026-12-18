import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";

import { parseBackupFile } from "@/features/backup/parse";
import { restoreBackup } from "@/features/backup/restore";
import { MAX_BACKUP_BYTES } from "@/features/backup/schema";
import { requireUser } from "@/lib/auth/require-user";
import { crossSite } from "@/lib/auth/same-origin";

// Spec 10 FR-10.2, FR-10.5, FR-10.6, BR-10.2, BR-10.3; tasks T8.1, T8.1c. `POST /api/import/backup` with the
// backup file as the body (≤ 5 MB). Replies with JSON:
//   200 { ok: true, data: RestoreCounts }
//   400 { ok: false, message, path }  (path of the first bad value, AT-10.2)
//   403 cross-site request · 413 too large · 500 restore failed (nothing changed)

const json = (status: number, body: unknown) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

const TOO_LARGE = { ok: false, message: "The backup is larger than 5 MB.", path: "" };

export async function POST(request: Request) {
  const user = await requireUser(); // first: its redirect must reach Next.js
  if (crossSite(request)) return json(403, { ok: false, message: "Not allowed.", path: "" });

  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BACKUP_BYTES) return json(413, TOO_LARGE);
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > MAX_BACKUP_BYTES) return json(413, TOO_LARGE);

  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return json(400, { ok: false, message: "That file isn't valid JSON.", path: "" });
  }

  const parsed = parseBackupFile(raw);
  if (!parsed.ok) return json(400, parsed);

  try {
    const counts = await restoreBackup(user.id, parsed.backup);
    revalidatePath("/", "layout");
    return json(200, { ok: true, data: counts });
  } catch (error) {
    const requestId = randomUUID();
    console.error(
      JSON.stringify({
        level: "error",
        action: "restoreBackup",
        requestId,
        userId: user.id,
        error: String(error),
      }),
    );
    return json(500, {
      ok: false,
      message: "Couldn't restore the backup. Nothing changed.",
      path: "",
    });
  }
}
