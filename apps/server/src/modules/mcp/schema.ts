import { AppError } from "../shared";

type Schema = boolean | Record<string, unknown>;
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const types = [
  "object",
  "array",
  "string",
  "number",
  "integer",
  "boolean",
  "null",
];
const annotations = new Set(["title", "description", "default", "$schema"]);
const keywords = new Set([
  ...annotations,
  "type",
  "properties",
  "required",
  "additionalProperties",
  "items",
  "enum",
  "const",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "minLength",
  "maxLength",
  "minItems",
  "maxItems",
  "anyOf",
  "oneOf",
  "allOf",
]);
const invalid = () =>
  AppError.invalid(
    "This MCP tool uses an unsupported or oversized JSON schema. References, patterns and executable validators are unavailable.",
  );

function bounded(value: unknown) {
  const pending = [{ value, depth: 0 }];
  let nodes = 0;
  while (pending.length) {
    const next = pending.pop()!;
    if (++nodes > 3000 || next.depth > 16) return false;
    if (next.value && typeof next.value === "object")
      for (const child of Object.values(next.value))
        pending.push({ value: child, depth: next.depth + 1 });
  }
  return true;
}

/** Interpret a bounded JSON Schema subset: no code generation, regex execution, or reference fetching. */
export function schemaValidator(schema: unknown) {
  if (!bounded(schema)) throw invalid();
  if (JSON.stringify(schema)?.length > 12000) throw invalid();
  let nodes = 0;
  function inspect(node: unknown, depth = 0): asserts node is Schema {
    if (++nodes > 128 || depth > 8) throw invalid();
    if (typeof node === "boolean") return;
    if (!object(node) || Object.keys(node).some((key) => !keywords.has(key)))
      throw invalid();
    for (const [key, value] of Object.entries(node)) {
      if (
        key === "type" &&
        !(
          (typeof value === "string" && types.includes(value)) ||
          (Array.isArray(value) &&
            value.length > 0 &&
            value.length <= types.length &&
            value.every((v) => types.includes(v)))
        )
      )
        throw invalid();
      if (key === "properties") {
        if (!object(value) || Object.keys(value).length > 40) throw invalid();
        for (const child of Object.values(value)) inspect(child, depth + 1);
      } else if (["items", "additionalProperties"].includes(key))
        inspect(value, depth + 1);
      else if (["anyOf", "oneOf", "allOf"].includes(key)) {
        if (!Array.isArray(value) || !value.length || value.length > 8)
          throw invalid();
        for (const child of value) inspect(child, depth + 1);
      } else if (
        key === "required" &&
        (!Array.isArray(value) ||
          value.length > 40 ||
          value.some((v) => typeof v !== "string"))
      )
        throw invalid();
      else if (
        key === "enum" &&
        (!Array.isArray(value) || !value.length || value.length > 64)
      )
        throw invalid();
      else if (
        /^(?:min|max)Length$|^(?:min|max)Items$/.test(key) &&
        (!Number.isSafeInteger(value) || (value as number) < 0)
      )
        throw invalid();
      else if (
        ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum"].includes(
          key,
        ) &&
        (typeof value !== "number" || !Number.isFinite(value))
      )
        throw invalid();
    }
  }
  inspect(schema);
  function same(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (Array.isArray(a) && Array.isArray(b))
      return a.length === b.length && a.every((v, i) => same(v, b[i]));
    if (object(a) && object(b))
      return (
        Object.keys(a).length === Object.keys(b).length &&
        Object.keys(a).every((k) => Object.hasOwn(b, k) && same(a[k], b[k]))
      );
    return false;
  }
  return (input: unknown) => {
    if (!bounded(input)) return false;
    let remaining = 20000;
    function check(node: Schema, value: unknown, depth = 0): boolean {
      if (--remaining < 0 || depth > 16) return false;
      if (typeof node === "boolean") return node;
      const type = Array.isArray(node.type)
        ? node.type
        : node.type
          ? [node.type]
          : [];
      if (
        type.length &&
        !type.some((t) =>
          t === "null"
            ? value === null
            : t === "object"
              ? object(value)
              : t === "array"
                ? Array.isArray(value)
                : t === "integer"
                  ? typeof value === "number" && Number.isInteger(value)
                  : typeof value === t,
        )
      )
        return false;
      if (Object.hasOwn(node, "const") && !same(value, node.const))
        return false;
      if (node.enum && !(node.enum as unknown[]).some((v) => same(value, v)))
        return false;
      for (const key of ["anyOf", "oneOf", "allOf"] as const) {
        if (!node[key]) continue;
        const branches = node[key] as Schema[];
        const matches = branches.filter((child) =>
          check(child, value, depth + 1),
        ).length;
        if (
          key === "anyOf"
            ? matches === 0
            : key === "oneOf"
              ? matches !== 1
              : matches !== branches.length
        )
          return false;
      }
      if (typeof value === "number") {
        if (!Number.isFinite(value)) return false;
        if (
          (typeof node.minimum === "number" && value < node.minimum) ||
          (typeof node.maximum === "number" && value > node.maximum) ||
          (typeof node.exclusiveMinimum === "number" &&
            value <= node.exclusiveMinimum) ||
          (typeof node.exclusiveMaximum === "number" &&
            value >= node.exclusiveMaximum)
        )
          return false;
      } else if (typeof value === "string") {
        const length = [...value].length;
        if (
          (typeof node.minLength === "number" && length < node.minLength) ||
          (typeof node.maxLength === "number" && length > node.maxLength)
        )
          return false;
      } else if (Array.isArray(value)) {
        if (
          value.length > 1000 ||
          (typeof node.minItems === "number" && value.length < node.minItems) ||
          (typeof node.maxItems === "number" && value.length > node.maxItems)
        )
          return false;
        if (
          node.items !== undefined &&
          !value.every((v) => check(node.items as Schema, v, depth + 1))
        )
          return false;
      } else if (object(value)) {
        if (
          Object.keys(value).length > 1000 ||
          ((node.required ?? []) as string[]).some(
            (k) => !Object.hasOwn(value, k),
          )
        )
          return false;
        const properties = (node.properties ?? {}) as Record<string, Schema>;
        for (const [key, child] of Object.entries(value))
          if (
            !check(
              Object.hasOwn(properties, key)
                ? properties[key]!
                : ((node.additionalProperties ?? true) as Schema),
              child,
              depth + 1,
            )
          )
            return false;
      }
      return true;
    }
    return check(schema, input);
  };
}
