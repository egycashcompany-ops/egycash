// «القطاعات» — the ATM crew board's «القطاع» (2026-12-01, docs/12-planning/atm-crew-board.md §6).
//
// «قبل الاتجاه هيكون فيه القطاع هيجى من البيانات المرجعيه برضو»: a small catalog on the reference-data
// screen, built as «أنواع التشغيل» (shift-types/shift-type.model.ts) without the colour and without
// the seed — dragged order, archived not deleted — and an ATM crew row points at one of its rows
// by id. Not the ATM map's zones, which that screen also calls «قطاع».
import { Schema, model } from 'mongoose';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface OperationsSectorDoc extends BaseDocFields {
  /** The Arabic name the board shows. */
  name: string;
  nameEn: string | null;
  /** The catalog's dragged order, 0 first; null until somebody arranges the list. */
  sortOrder?: number | null;
  isActive: boolean;
}

const sectorSchema = new Schema<OperationsSectorDoc>(
  {
    name: { type: String, required: true },
    nameEn: { type: String, required: false, default: null },
    sortOrder: { type: Number, default: null },
    isActive: { type: Boolean, required: true, default: true },
    ...baseFields,
  },
  baseSchemaOptions,
);

// Two sectors of one name would be two «القطاع» choices on the board that read the same.
sectorSchema.index(
  { name: 1 },
  { unique: true, name: 'ux_name', partialFilterExpression: { isDeleted: false } },
);

export const OperationsSectorModel = model<OperationsSectorDoc>(
  'OperationsSector',
  sectorSchema,
  'operations_sectors',
);
