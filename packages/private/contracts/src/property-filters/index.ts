import type { z } from "zod";
import type {
  textPropertyFilterType,
  numberPropertyFilterType,
  booleanPropertyFilterType,
  datePropertyFilterType,
  propertyFilterType
} from "../api/schemas/property-filters";

type TextPropertyFilter = z.infer<typeof textPropertyFilterType>;
type NumberPropertyFilter = z.infer<typeof numberPropertyFilterType>;
type BooleanPropertyFilter = z.infer<typeof booleanPropertyFilterType>;
type DatePropertyFilter = z.infer<typeof datePropertyFilterType>;
type PropertyFilter = z.infer<typeof propertyFilterType>;

export {
  propertyKeyType,
  comparisonOperatorType,
  textPropertyFilterType,
  numberPropertyFilterType,
  booleanPropertyFilterType,
  datePropertyFilterType,
  propertyFilterType
} from "../api/schemas/property-filters";

export type {
  TextPropertyFilter,
  NumberPropertyFilter,
  BooleanPropertyFilter,
  DatePropertyFilter,
  PropertyFilter
};
