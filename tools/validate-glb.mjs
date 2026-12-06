import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import validator from "gltf-validator";

function usage() {
  console.error("Usage: node tools/validate-glb.mjs <scene.glb> [report.json]");
  process.exitCode = 2;
}

async function main() {
  const input = process.argv[2];
  if (!input) {
    usage();
    return;
  }

  const inputPath = resolve(process.cwd(), input);
  const reportPath = resolve(
    process.cwd(),
    process.argv[3] ?? "artifacts/m1-a/validator.json",
  );

  try {
    const bytes = new Uint8Array(readFileSync(inputPath));
    const report = await validator.validateBytes(bytes, {
      uri: basename(inputPath),
      maxIssues: 0,
      externalResourceFunction: async (uri) => {
        const resourcePath = resolve(dirname(inputPath), uri);
        return new Uint8Array(readFileSync(resourcePath));
      },
    });

    mkdirSync(dirname(reportPath), { recursive: true });
    writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");

    const { numErrors, numWarnings, numInfos } = report.issues;
    console.log(
      `Khronos validator: ${numErrors} error(s), ${numWarnings} warning(s), ${numInfos} info(s) for ${input}`,
    );
    for (const issue of report.issues.messages) {
      if (issue.severity <= 1) {
        const level = issue.severity === 0 ? "error" : "warning";
        console.error(`  [${level}] ${issue.code} ${issue.message} ${issue.pointer ?? ""}`);
      }
    }
    process.exitCode = numErrors === 0 ? 0 : 1;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Khronos validator execution failed: ${message}`);
    process.exitCode = 2;
  }
}

await main();