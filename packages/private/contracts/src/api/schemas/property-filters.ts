import * as z from "zod";

const propertyKeyType = z.string().trim().min(1).max(100).describe("Property identifier");
const comparisonOperatorType = z.enum([
  "equals",
  "notEquals",
  "greaterThan",
  "greaterThanOrEqual",
  "lessThan",
  "lessThanOrEqual"
]);
const textPropertyFilterType = z.object({
  kind: z.literal("text"),
  key: propertyKeyType,
  operator: z.enum(["any", "all", "none"]).default("any"),
  values: z.array(z.string().max(500)).min(1).max(20)
});
const numberPropertyFilterType = z.object({
  kind: z.literal("number"),
  key: propertyKeyType,
  operator: comparisonOperatorType,
  value: z.number().finite()
});
const booleanPropertyFilterType = z.object({
  kind: z.literal("boolean"),
  key: propertyKeyType,
  value: z.boolean()
});
const datePropertyFilterType = z.object({
  kind: z.literal("date"),
  key: propertyKeyType,
  operator: comparisonOperatorType,
  value: z.string().refine((value) => !Number.isNaN(Date.parse(value)), {
    message: "Invalid date"
  })
});
const propertyFilterType = z.discriminatedUnion("kind", [
  textPropertyFilterType,
  numberPropertyFilterType,
  booleanPropertyFilterType,
  datePropertyFilterType
]);

export {
  propertyKeyType,
  comparisonOperatorType,
  textPropertyFilterType,
  numberPropertyFilterType,
  booleanPropertyFilterType,
  datePropertyFilterType,
  propertyFilterType
};
