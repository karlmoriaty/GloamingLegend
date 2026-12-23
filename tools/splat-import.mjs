// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
// M12-D: inspect 3D Gaussian Splatting assets (.ply and .spz) and emit a canonical metadata summary.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";

export class SplatError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const PLY_TYPES = {
  char: { size: 1, read: (buffer, offset) => buffer.readInt8(offset) },
  int8: { size: 1, read: (buffer, offset) => buffer.readInt8(offset) },
  uchar: { size: 1, read: (buffer, offset) => buffer.readUInt8(offset) },
  uint8: { size: 1, read: (buffer, offset) => buffer.readUInt8(offset) },
  short: { size: 2, read: (buffer, offset) => buffer.readInt16LE(offset) },
  int16: { size: 2, read: (buffer, offset) => buffer.readInt16LE(offset) },
  ushort: { size: 2, read: (buffer, offset) => buffer.readUInt16LE(offset) },
  uint16: { size: 2, read: (buffer, offset) => buffer.readUInt16LE(offset) },
  int: { size: 4, read: (buffer, offset) => buffer.readInt32LE(offset) },
  int32: { size: 4, read: (buffer, offset) => buffer.readInt32LE(offset) },
  uint: { size: 4, read: (buffer, offset) => buffer.readUInt32LE(offset) },
  uint32: { size: 4, read: (buffer, offset) => buffer.readUInt32LE(offset) },
  float: { size: 4, read: (buffer, offset) => buffer.readFloatLE(offset) },
  float32: { size: 4, read: (buffer, offset) => buffer.readFloatLE(offset) },
  double: { size: 8, read: (buffer, offset) => buffer.readDoubleLE(offset) },
  float64: { size: 8, read: (buffer, offset) => buffer.readDoubleLE(offset) },
};

const REQUIRED_3DGS_FIELDS = ["x", "y", "z", "f_dc_0", "f_dc_1", "f_dc_2", "opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3"];

/** D28-aligned splat budgets: profile, maximum Gaussian count and runtime attribute memory budget (MiB). */
export const SPLAT_BUDGET_PROFILES = Object.freeze({
  low: Object.freeze({ maxGaussians: 150_000, maxRuntimeMiB: 32 }),
  interactive: Object.freeze({ maxGaussians: 500_000, maxRuntimeMiB: 128 }),
  cinematic: Object.freeze({ maxGaussians: 2_000_000, maxRuntimeMiB: 512 }),
});

function shDegreeFromRestCount(restCount) {
  if (restCount === 0) return 0;
  const perChannel = restCount / 3;
  if (!Number.isInteger(perChannel)) return null;
  for (let degree = 0; degree <= 4; degree += 1) {
    if ((degree + 1) ** 2 - 3 === perChannel) return degree;
  }
  return null;
}

function round(value, digits = 6) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function summarizeRows(rows, restCount, sourceBytes, extra = {}) {
  const finite = (name, index) => {
    const value = rows[index][name];
    if (!Number.isFinite(value)) throw new SplatError("SPL1002", `Non-finite value in property '${name}' at Gaussian ${index}.`);
    return value;
  };
  const boundsMin = [Infinity, Infinity, Infinity];
  const boundsMax = [-Infinity, -Infinity, -Infinity];
  let opacityMin = Infinity;
  let opacityMax = -Infinity;
  let opacitySum = 0;
  let scaleMin = Infinity;
  let scaleMax = -Infinity;
  let scaleSum = 0;
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    for (let axis = 0; axis < 3; axis += 1) {
      const value = finite(["x", "y", "z"][axis], index);
      boundsMin[axis] = Math.min(boundsMin[axis], value);
      boundsMax[axis] = Math.max(boundsMax[axis], value);
    }
    const opacity = finite("opacity", index);
    opacityMin = Math.min(opacityMin, opacity);
    opacityMax = Math.max(opacityMax, opacity);
    opacitySum += opacity;
    for (let axis = 0; axis < 3; axis += 1) {
      const scale = finite(`scale_${axis}`, index);
      scaleMin = Math.min(scaleMin, scale);
      scaleMax = Math.max(scaleMax, scale);
      scaleSum += scale;
    }
  }
  const count = rows.length;
  const runtimeBytes = count * 4 * (14 + restCount);
  const shDegree = shDegreeFromRestCount(restCount);
  return {
    version: 1,
    format: "ply",
    gaussianCount: count,
    shDegree,
    bounds: {
      min: boundsMin.map((value) => round(value, 5)),
      max: boundsMax.map((value) => round(value, 5)),
      size: boundsMin.map((value, axis) => round(boundsMax[axis] - value, 5)),
    },
    opacity: count === 0 ? { min: 0, max: 0, mean: 0 } : { min: round(opacityMin, 5), max: round(opacityMax, 5), mean: round(opacitySum / count, 5) },
    logScale: count === 0 ? { min: 0, max: 0, mean: 0 } : { min: round(scaleMin, 5), max: round(scaleMax, 5), mean: round(scaleSum / (count * 3), 5) },
    runtimeAttributes: { restCoefficients: restCount, estimatedBytes: runtimeBytes },
    sourceBytes,
    ...extra,
  };
}

export function parsePly(buffer) {
  const headerEnd = buffer.indexOf("end_header");
  if (headerEnd < 0) throw new SplatError("SPL1002", "PLY header is missing end_header.");
  let cursor = headerEnd + "end_header".length;
  if (buffer[cursor] === 0x0d) cursor += 1;
  if (buffer[cursor] === 0x0a) cursor += 1;
  const header = buffer.subarray(0, headerEnd).toString("utf8");
  const lines = header.split(/\r?\n/u).map((line) => line.trim()).filter((line) => line.length > 0);
  if (lines[0] !== "ply") throw new SplatError("SPL1002", "File does not start with the PLY magic line.");
  let format = null;
  let vertexCount = null;
  let inVertex = false;
  const properties = [];
  for (const line of lines.slice(1)) {
    const parts = line.split(/\s+/u);
    if (parts[0] === "format") {
      format = parts[1];
    } else if (parts[0] === "element") {
      inVertex = parts[1] === "vertex";
      if (inVertex) {
        vertexCount = Number(parts[2]);
      }
    } else if (parts[0] === "property" && inVertex) {
      if (parts[1] === "list") throw new SplatError("SPL1002", "List properties are not supported on vertex elements.");
      const type = PLY_TYPES[parts[1]];
      if (!type) throw new SplatError("SPL1002", `Unsupported PLY property type '${parts[1]}'.`);
      properties.push({ name: parts[2], type });
    }
  }
  if (!Number.isInteger(vertexCount) || vertexCount < 0) throw new SplatError("SPL1002", "PLY vertex count is missing or invalid.");
  if (format !== "ascii" && format !== "binary_little_endian") throw new SplatError("SPL1002", `Unsupported PLY format '${format ?? "missing"}'.`);
  const names = new Set(properties.map((property) => property.name));
  const missing = REQUIRED_3DGS_FIELDS.filter((name) => !names.has(name));
  if (missing.length > 0) throw new SplatError("SPL1002", `PLY is not a 3DGS asset; missing properties: ${missing.join(", ")}.`);
  const restCount = properties.filter((property) => property.name.startsWith("f_rest_")).length;
  const rows = [];
  if (format === "ascii") {
    const text = buffer.subarray(cursor).toString("utf8").trim();
    const dataLines = text.length === 0 ? [] : text.split(/\r?\n/u);
    if (dataLines.length < vertexCount) throw new SplatError("SPL1002", `PLY declares ${vertexCount} vertices but only ${dataLines.length} ASCII rows were found.`);
    for (let index = 0; index < vertexCount; index += 1) {
      const tokens = dataLines[index].trim().split(/\s+/u);
      if (tokens.length < properties.length) throw new SplatError("SPL1002", `PLY vertex row ${index} has ${tokens.length} values; expected ${properties.length}.`);
      const row = {};
      for (let propertyIndex = 0; propertyIndex < properties.length; propertyIndex += 1) {
        row[properties[propertyIndex].name] = Number(tokens[propertyIndex]);
      }
      rows.push(row);
    }
  } else {
    const stride = properties.reduce((total, property) => total + property.type.size, 0);
    if (buffer.length - cursor < stride * vertexCount) throw new SplatError("SPL1002", `PLY binary payload is truncated: need ${stride * vertexCount} bytes, found ${buffer.length - cursor}.`);
    for (let index = 0; index < vertexCount; index += 1) {
      let offset = cursor + index * stride;
      const row = {};
      for (const property of properties) {
        row[property.name] = property.type.read(buffer, offset);
        offset += property.type.size;
      }
      rows.push(row);
    }
  }
  return summarizeRows(rows, restCount, buffer.length, { plyFormat: format });
}

export function parseSpz(buffer) {
  let raw;
  try {
    raw = gunzipSync(buffer);
  } catch {
    throw new SplatError("SPL1002", "SPZ file is not a valid gzip stream.");
  }
  if (raw.length < 16) throw new SplatError("SPL1002", "SPZ header is truncated.");
  const magic = raw.subarray(0, 4).toString("ascii");
  if (magic !== "NGSP") throw new SplatError("SPL1002", `Unexpected SPZ magic '${magic}'.`);
  const version = raw.readUInt32LE(4);
  if (version < 1 || version > 4) throw new SplatError("SPL1002", `Unsupported SPZ version ${version}.`);
  const gaussianCount = raw.readUInt32LE(8);
  const shDegree = raw.readUInt8(12);
  const fractionalBits = raw.readUInt8(13);
  const flags = raw.readUInt8(14);
  const reserved = raw.readUInt8(15);
  if (shDegree > 4) throw new SplatError("SPL1002", `Unsupported SPZ SH degree ${shDegree}.`);
  const restCoefficients = ((shDegree + 1) ** 2 - 3) * 3;
  return {
    version: 1,
    format: "spz",
    spzVersion: version,
    gaussianCount,
    shDegree,
    fractionalBits,
    flags,
    reserved,
    runtimeAttributes: { restCoefficients, estimatedBytes: gaussianCount * 4 * (14 + restCoefficients) },
    compressedBytes: buffer.length,
    uncompressedBytesGlobals: raw.length,
  };
}

export function inspectSplat(path) {
  let buffer;
  try {
    buffer = readFileSync(path);
  } catch {
    throw new SplatError("SPL1001", `Could not read splat file '${path}'.`);
  }
  const lower = path.toLowerCase();
  if (lower.endsWith(".ply")) return parsePly(buffer);
  if (lower.endsWith(".spz")) return parseSpz(buffer);
  throw new SplatError("SPL1001", "Splat path must end with .ply or .spz.");
}

/** Checks a splat summary against a D28-style budget profile (Gaussian count + runtime attribute bytes). */
export function evaluateSplatBudget(summary, profile = "interactive") {
  const thresholds = SPLAT_BUDGET_PROFILES[profile];
  if (!thresholds) {
    throw new SplatError("SPL1001", `Unknown splat budget profile '${profile}'; expected low, interactive or cinematic.`);
  }
  const runtimeBytes = summary.runtimeAttributes.estimatedBytes;
  const maxRuntimeBytes = thresholds.maxRuntimeMiB * 1024 * 1024;
  const checks = [
    {
      metric: "gaussianCount",
      actual: summary.gaussianCount,
      max: thresholds.maxGaussians,
      status: summary.gaussianCount <= thresholds.maxGaussians ? "pass" : "fail",
    },
    {
      metric: "runtimeMib",
      actual: round(runtimeBytes / (1024 * 1024), 3),
      max: thresholds.maxRuntimeMiB,
      status: runtimeBytes <= maxRuntimeBytes ? "pass" : "fail",
    },
  ];
  return {
    profile,
    status: checks.every((check) => check.status === "pass") ? "pass" : "fail",
    gaussianCount: summary.gaussianCount,
    runtimeBytes,
    checks,
  };
}

function main(argv) {
  const args = argv.slice(2);
  let input = null;
  let output = null;
  let json = false;
  let budgetProfile = null;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--json") json = true;
    else if (arg === "--output" || arg === "-o") {
      if (index + 1 >= args.length) throw new SplatError("SPL1001", "--output requires a path.");
      output = args[++index];
    } else if (arg === "--budget-profile") {
      if (index + 1 >= args.length) throw new SplatError("SPL1001", "--budget-profile requires low, interactive or cinematic.");
      budgetProfile = args[++index];
    } else if (arg.startsWith("-")) throw new SplatError("SPL1001", `Unknown option '${arg}'.`);
    else if (input === null) input = arg;
    else throw new SplatError("SPL1001", "splat-import accepts a single input file.");
  }
  if (!input) throw new SplatError("SPL1001", "Usage: node tools/splat-import.mjs <file.ply|file.spz> [--json] [--output <result.json>] [--budget-profile <low|interactive|cinematic>].");
  const summary = inspectSplat(input);
  const budget = budgetProfile === null ? null : evaluateSplatBudget(summary, budgetProfile);
  const result = budget === null ? summary : { ...summary, budget };
  const serialized = JSON.stringify(result);
  if (output) {
    const fullOutput = resolve(output);
    mkdirSync(dirname(fullOutput), { recursive: true });
    writeFileSync(fullOutput, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  }
  const budgetSuffix = budget === null ? "" : ` budget=${budget.status}(${budget.profile})`;
  if (json) {
    process.stdout.write(`${serialized}\n`);
  } else if (summary.format === "ply") {
    process.stdout.write(`splat: ok format=ply gaussians=${summary.gaussianCount} shDegree=${summary.shDegree} size=[${summary.bounds.size.join(", ")}] estimatedBytes=${summary.runtimeAttributes.estimatedBytes}${budgetSuffix}\n`);
  } else {
    process.stdout.write(`splat: ok format=spz version=${summary.spzVersion} gaussians=${summary.gaussianCount} shDegree=${summary.shDegree} fractionalBits=${summary.fractionalBits} compressedBytes=${summary.compressedBytes} estimatedBytes=${summary.runtimeAttributes.estimatedBytes}${budgetSuffix}\n`);
  }
  if (budget !== null && budget.status === "fail") {
    const failed = budget.checks.filter((check) => check.status !== "pass").map((check) => `${check.metric} ${check.actual} > ${check.max}`).join(", ");
    throw new SplatError("SPL1003", `Splat exceeds '${budget.profile}' budget (${failed}).`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    main(process.argv);
  } catch (error) {
    const code = error instanceof SplatError ? error.code : "SPL1001";
    process.stderr.write(`${code}: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
