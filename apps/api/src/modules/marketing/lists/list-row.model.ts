// The module's three short lists (docs/12-planning/marketing-module-design.md §5.3): the services the
// company sells, the pricing areas, and the kinds of paper. One shape; a service also has its line.
//
// Nothing is deleted: `isActive: false` retires a row, which keeps its name and stays on whatever
// already names it.
import { Schema, model, type SchemaDefinition, type Types } from 'mongoose';
import {
  MARKETING_SERVICE_LINES,
  type LocalizedString,
  type MarketingServiceLine,
} from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface MarketingListRowDoc extends BaseDocFields {
  name: LocalizedString;
  /** The Arabic name folded by the list's own fold, written by the service. */
  nameKey: string;
  sortOrder: number;
  isActive: boolean;
}

export interface MarketingServiceDoc extends MarketingListRowDoc {
  /** Chosen when the service is added; no edit changes it. */
  line: MarketingServiceLine;
}

export interface MarketingAreaDoc extends MarketingListRowDoc {
  /**
   * The larger area it sits inside, chosen when it is added; no edit changes it, so no loop can be
   * made and no table is repriced. Absent on an area entered before M2, which reads as none.
   */
  insideAreaId?: Types.ObjectId | null;
}

const listSchema = <D extends MarketingListRowDoc>(more: SchemaDefinition = {}): Schema<D> => {
  const schema = new Schema(
    {
      name: { ar: { type: String, required: true }, en: { type: String, required: true } },
      nameKey: { type: String, required: true },
      sortOrder: { type: Number, required: true, default: 0 },
      isActive: { type: Boolean, required: true, default: true },
      ...more,
      ...baseFields,
    },
    baseSchemaOptions,
  );
  // One name in a list, a retired row's included: the only guard two people typing it at once meet.
  schema.index(
    { nameKey: 1 },
    { unique: true, name: 'ux_name_key', partialFilterExpression: { isDeleted: false } },
  );
  return schema as unknown as Schema<D>;
};

export const MarketingServiceModel = model<MarketingServiceDoc>(
  'MarketingService',
  listSchema<MarketingServiceDoc>({
    line: { type: String, required: true, enum: MARKETING_SERVICE_LINES },
  }),
  'marketing_services',
);

export const MarketingAreaModel = model<MarketingAreaDoc>(
  'MarketingArea',
  listSchema<MarketingAreaDoc>({ insideAreaId: { type: Schema.Types.ObjectId, default: null } }),
  'marketing_areas',
);

export const MarketingPaperKindModel = model<MarketingListRowDoc>(
  'MarketingPaperKind',
  listSchema<MarketingListRowDoc>(),
  'marketing_paper_kinds',
);
