/** JSON Schema subset shared by the three runners. Objects have no optional fields. */
export type Schema =
  | { type: "string"; enum?: readonly string[] }
  | { type: "number" | "integer" | "boolean" | "null" }
  | { type: "array"; items: Schema }
  | {
      type: "object";
      properties: Record<string, Schema>;
      required: readonly string[];
      additionalProperties?: boolean;
    };

type Scalars = { string: string; number: number; integer: number; boolean: boolean; null: null };

export type Answer<S> = S extends { enum: readonly (infer Choice)[] }
  ? Choice
  : S extends { type: infer T extends keyof Scalars }
    ? Scalars[T]
    : S extends { type: "array"; items: infer Item }
      ? Answer<Item>[]
      : S extends { type: "object"; properties: infer Fields }
        ? { [K in keyof Fields]: Answer<Fields[K]> }
        : unknown;

export function object<const T extends Record<string, Schema>>(properties: T) {
  return {
    type: "object",
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  } as const;
}

export function checkSchema(schema: Schema) {
  const allowed = ["type"];
  if (schema.type === "object") {
    allowed.push("properties", "required", "additionalProperties");
    const fields = Object.keys(schema.properties);
    if (
      !fields.every((key) => schema.required.includes(key)) ||
      !schema.required.every((key) => fields.includes(key))
    ) {
      throw new Error("Schema must require all and only its declared properties");
    }
    for (const field of Object.values(schema.properties)) checkSchema(field);
  } else if (schema.type === "array") {
    allowed.push("items");
    checkSchema(schema.items);
  } else if (schema.type === "string") {
    allowed.push("enum");
  }
  for (const key of Object.keys(schema)) {
    if (!allowed.includes(key)) throw new Error(`Unsupported schema keyword: ${key}`);
  }
}

export function checkAnswer<S extends Schema | undefined>(
  value: unknown,
  schema: S,
  path = "$",
): asserts value is Answer<S> {
  if (schema === undefined) return;
  switch (schema.type) {
    case "object": {
      if (!isObject(value)) break;
      for (const [key, field] of Object.entries(schema.properties)) {
        if (!Object.hasOwn(value, key)) {
          throw new Error(`Answer fails schema: missing ${path}.${key}`);
        }
        checkAnswer(value[key], field, `${path}.${key}`);
      }
      if (schema.additionalProperties === false) {
        for (const key of Object.keys(value)) {
          if (!Object.hasOwn(schema.properties, key)) {
            throw new Error(`Answer fails schema: unexpected ${path}.${key}`);
          }
        }
      }
      return;
    }
    case "array":
      if (!Array.isArray(value)) break;
      value.forEach((item, i) => checkAnswer(item, schema.items, `${path}[${i}]`));
      return;
    case "string":
      if (typeof value !== "string") break;
      if (schema.enum && !schema.enum.includes(value)) {
        throw new Error(
          `Answer fails schema at ${path}: expected one of ${schema.enum.join(", ")}`,
        );
      }
      return;
    case "integer":
      if (Number.isInteger(value)) return;
      break;
    case "number":
      if (Number.isFinite(value)) return;
      break;
    case "boolean":
      if (typeof value === "boolean") return;
      break;
    case "null":
      if (value === null) return;
  }
  throw new Error(`Answer fails schema at ${path}: expected ${schema.type}`);
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
