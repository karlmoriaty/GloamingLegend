import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";

const schemaPath = fileURLToPath(new URL("../schemas/scene.schema.json", import.meta.url));
const outputPath = fileURLToPath(
  new URL("../artifacts/m1-a/schema-validation.json", import.meta.url),
);

function writeDiagnostics(diagnostics) {
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, `${JSON.stringify(diagnostics, null, 2)}\n`, "utf8");
}

function diagnostic(code, message, path = null) {
  return { code, severity: "error", message, path };
}

function escapePointer(value) {
  return value.replaceAll("~", "~0").replaceAll("/", "~1");
}

function compare(left, right) {
  const leftPath = left.path ?? "\uffff";
  const rightPath = right.path ?? "\uffff";
  if (leftPath !== rightPath) return leftPath < rightPath ? -1 : 1;
  if (left.code !== right.code) return left.code < right.code ? -1 : 1;
  if (left.message === right.message) return 0;
  return left.message < right.message ? -1 : 1;
}

function mapErrors(errors) {
  return errors.map((error) => {
    let path = error.instancePath || null;
    if (error.keyword === "required") {
      path = `${error.instancePath}/${escapePointer(error.params.missingProperty)}`;
    } else if (error.keyword === "additionalProperties") {
      path = `${error.instancePath}/${escapePointer(error.params.additionalProperty)}`;
    }

    return diagnostic(
      path === "/schemaVersion" ? "GL1004" : "GL1003",
      error.message ?? `Schema keyword '${error.keyword}' failed.`,
      path,
    );
  }).sort(compare);
}

function main() {
  if (process.argv.length !== 3) {
    console.error("Usage: node tools/validate-scene.mjs <scene.scene.json>");
    return 2;
  }

  const inputPath = resolve(process.cwd(), process.argv[2]);
  let text;
  try {
    text = readFileSync(inputPath, "utf8");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    writeDiagnostics([diagnostic("GL2001", message)]);
    console.error(message);
    return 2;
  }

  let scene;
  try {
    scene = JSON.parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    writeDiagnostics([diagnostic("GL1001", `Invalid JSON syntax: ${message}`)]);
    console.error(`Invalid JSON syntax: ${message}`);
    return 1;
  }

  let validate;
  try {
    const schema = JSON.parse(readFileSync(schemaPath, "utf8"));
    const ajv = new Ajv2020({
      allErrors: true,
      strict: true,
      allowUnionTypes: true,
    });
    validate = ajv.compile(schema);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    writeDiagnostics([diagnostic("GL2002", `Schema initialization failed: ${message}`)]);
    console.error(`Schema initialization failed: ${message}`);
    return 2;
  }

  const valid = validate(scene);
  const diagnostics = valid ? [] : mapErrors(validate.errors ?? []);
  writeDiagnostics(diagnostics);

  if (valid) {
    console.log(`Scene schema validation: 0 errors, 0 warnings. Diagnostics: ${outputPath}`);
    return 0;
  }

  console.error(
    `Scene schema validation: ${diagnostics.length} errors, 0 warnings. Diagnostics: ${outputPath}`,
  );
  return 1;
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
}