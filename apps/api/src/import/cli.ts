import { parseArgs } from "node:util";
import { readFile } from "node:fs/promises";
import { PrismaService } from "../database/prisma.module.js";
import { runImport } from "./run.js";
async function main() {
  const { values: v } = parseArgs({
    options: {
      file: { type: "string" },
      workspace: { type: "string" },
      "dry-run": { type: "boolean" },
      apply: { type: "boolean" },
      synced: { type: "boolean" },
    },
  });
  if (
    !v.file ||
    !v.workspace ||
    !!v.apply === !!v["dry-run"] ||
    (v.apply && !v.synced)
  ) {
    console.error(
      "Usa --file JSON --workspace UUID --dry-run. Antes de --apply --synced sincroniza todos los dispositivos y comprueba que no quedan pendientes.",
    );
    process.exitCode = 1;
    return;
  }
  const input: unknown = JSON.parse(await readFile(v.file, "utf8"));
  const db = new PrismaService();
  try {
    const report = await runImport(db, v.workspace, input, !!v.apply);
    console.log(JSON.stringify(report, null, 2));
    if (report.blocked) {
      console.error(
        "Archivo con filas rechazadas. No se escribió ningún registro.",
      );
      process.exitCode = 1;
    }
  } finally {
    await db.$disconnect();
  }
}
main().catch((error: unknown) => {
  console.error(
    "Importación fallida. Comprueba el archivo, el workspace, los permisos y la conexión.",
  );
  if (
    error instanceof Error &&
    "issues" in error &&
    Array.isArray(error.issues)
  )
    for (const issue of error.issues) console.error(issue.path, issue.code);
  process.exitCode = 1;
});
