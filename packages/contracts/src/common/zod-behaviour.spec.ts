// What the contracts accept, refuse and produce did not change when they moved from zod 3 to zod 4
// (2026-12, GHSA-mrhx-c7xc-m3w5). Each case below is a rule zod 4 changed and zod-compat keeps as
// zod 3 had it, pinned on the real schemas: the answers written here are zod 3's.
import { describe, expect, it } from 'vitest';
import {
  AtmLegacyImportBodySchema,
  CreateFleetNoticeSchema,
  CreateItVehicleCheckSchema,
  DeletePushSubscriptionSchema,
  ExpressionNodeSchema,
  FleetFuelCardNameSchema,
  ItAssetImportKindCategoriesSchema,
  ListFleetFuelCardsQuerySchema,
  ListGoldBarsQuerySchema,
  MoneyCurrencySchema,
  MoneySchema,
  OpenSecurityVisitorVisitSchema,
  PaginationQuerySchema,
  PhoneNumberSchema,
  PreviewNotificationTemplateSchema,
  RegisterApplicantSchema,
  SetSettingSchema,
  UpdateEmployeeLoanSchema,
  UpdateEmployeePersonalSchema,
  UpdateFleetVehicleSchema,
  UpdateLeaveTypeSchema,
  UpdateNotificationRuleSchema,
  UpdateOperationsAreaSchema,
  UpdateOperationsBankBranchSchema,
  UpdateOperationsBankSchema,
  UpdateOperationsCurrencySchema,
  UpdateOperationsSectorSchema,
  UpdateOperationsShiftTypeSchema,
  UpdatePayrollAdjustmentSchema,
  UpdateShiftSchema,
  UpdateUserSchema,
} from '../index.js';

describe('an update leaves out what it does not name', () => {
  // Zod 4 applies a key's default inside `.partial()`; zod 3 left an absent key absent, so an
  // update that names one field never wrote the others back to their defaults.
  const updates = {
    UpdateEmployeeLoanSchema,
    UpdateFleetVehicleSchema,
    UpdateLeaveTypeSchema,
    UpdateNotificationRuleSchema,
    UpdateOperationsAreaSchema,
    UpdateOperationsBankBranchSchema,
    UpdateOperationsBankSchema,
    UpdateOperationsCurrencySchema,
    UpdateOperationsSectorSchema,
    UpdateOperationsShiftTypeSchema,
    UpdatePayrollAdjustmentSchema,
    UpdateShiftSchema,
    UpdateUserSchema,
    UpdateEmployeePersonalSchema,
  };

  it.each(Object.entries(updates))('%s parses { version } as { version }', (_name, schema) => {
    expect(schema.parse({ version: 1 })).toStrictEqual({ version: 1 });
  });

  it('an empty nested part stays empty', () => {
    expect(UpdateUserSchema.parse({ version: 1, organization: {} })).toStrictEqual({
      version: 1,
      organization: {},
    });
    expect(UpdateEmployeePersonalSchema.parse({ version: 1, identity: {} })).toStrictEqual({
      version: 1,
      identity: {},
    });
    expect(RegisterApplicantSchema.shape.placement.parse({})).toStrictEqual({});
  });

  it('a key that is sent still parses, its default included when it is sent empty', () => {
    expect(UpdateOperationsSectorSchema.parse({ version: 2, nameEn: null })).toStrictEqual({
      version: 2,
      nameEn: null,
    });
    expect(UpdateOperationsSectorSchema.parse({ version: 2, nameEn: undefined })).toStrictEqual({
      version: 2,
      nameEn: undefined,
    });
  });
});

describe('the other rules zod 4 changed', () => {
  it('a key of unknown type may be absent', () => {
    expect(SetSettingSchema.parse({ key: 'a.b', scope: 'organization' })).toStrictEqual({
      key: 'a.b',
      scope: 'organization',
    });
  });

  it('an integer past 2^53 is an integer', () => {
    expect(PaginationQuerySchema.parse({ page: 2 ** 53 + 2 }).page).toBe(2 ** 53 + 2);
    expect(PaginationQuerySchema.safeParse({ page: 1.5 }).success).toBe(false);
  });

  it('a string is measured in UTF-16 units', () => {
    expect(FleetFuelCardNameSchema.safeParse('😀'.repeat(60)).success).toBe(true);
    expect(FleetFuelCardNameSchema.safeParse('😀'.repeat(61)).success).toBe(false);
    expect(MoneyCurrencySchema.safeParse('😀A').success).toBe(true);
    expect(MoneyCurrencySchema.safeParse('😀').success).toBe(false);
    // …and the schema still states its bound, which the fuel-card form reads for its input.
    expect(FleetFuelCardNameSchema.maxLength).toBe(120);
    expect(FleetFuelCardNameSchema.minLength).toBe(1);
  });

  it("an expression field's path is measured in UTF-16 units too", () => {
    const field = (path: string) => ExpressionNodeSchema.safeParse({ kind: 'field', path });
    expect(field('😀'.repeat(100)).success).toBe(true);
    expect(field('😀'.repeat(101)).success).toBe(false);
    expect(field('').success).toBe(false);
  });

  it('a uuid is any 8-4-4-4-12 hex id', () => {
    const id = CreateItVehicleCheckSchema.shape.clientRequestId;
    expect(id.safeParse('11111111-1111-1111-1111-111111111111').success).toBe(true);
    expect(id.safeParse('3F2504E0-4F89-11D3-9A0C-0305E82C3301').success).toBe(true);
    expect(id.safeParse('11111111-1111-1111-1111-11111111111').success).toBe(false);
  });

  it('a datetime may leave out its seconds; an offset, its colon', () => {
    const at = OpenSecurityVisitorVisitSchema.shape.enteredAt;
    expect(at.safeParse('2026-01-15T10:20Z').success).toBe(true);
    expect(at.safeParse('2026-01-15T10:20:30.123Z').success).toBe(true);
    expect(at.safeParse('2026-01-15T10:20+02:00').success).toBe(false);
    const cutover = AtmLegacyImportBodySchema.shape.cutoverAt;
    expect(cutover.safeParse('2026-01-15T10:20+0200').success).toBe(true);
    expect(cutover.safeParse('2026-01-15T10:20:30+02:00').success).toBe(true);
    expect(cutover.safeParse('2026-01-15T24:00Z').success).toBe(false);
  });

  it('a url is tested, and kept as sent', () => {
    const endpoint = '  https://push.example.com/a\n';
    expect(DeletePushSubscriptionSchema.parse({ endpoint })).toStrictEqual({ endpoint });
    expect(DeletePushSubscriptionSchema.safeParse({ endpoint: 'push.example.com' }).success).toBe(
      false,
    );
  });
});

describe('±Infinity, records and transforms, as zod 3 parsed them', () => {
  it("±Infinity is a number: a JSON 1e400, a query's Infinity or 1e400", () => {
    expect(MoneySchema.parse(JSON.parse('{"amount":1e400}'))).toStrictEqual({
      amount: Number.POSITIVE_INFINITY,
      currency: 'EGP',
    });
    expect(ListGoldBarsQuerySchema.parse({ maxWeight: 'Infinity' }).maxWeight).toBe(
      Number.POSITIVE_INFINITY,
    );
    expect(ListFleetFuelCardsQuerySchema.parse({ balanceBelow: '1e400' }).balanceBelow).toBe(
      Number.POSITIVE_INFINITY,
    );
    // …and NaN is still not one.
    expect(MoneySchema.safeParse({ amount: Number.NaN }).success).toBe(false);
  });

  it("a record reads a JSON __proto__ key, stores nothing under it, and keeps a rewritten key's last value", () => {
    const parsed = PreviewNotificationTemplateSchema.parse(
      JSON.parse('{"data":{"__proto__":"x","a":"y"}}'),
    );
    expect(parsed).toStrictEqual({ data: { a: 'y' } });
    expect(Object.getPrototypeOf(parsed.data)).toBe(Object.prototype);
    expect(
      ItAssetImportKindCategoriesSchema.parse({
        ' a': '0123456789abcdef01234567',
        'a ': '0123456789abcdef01234568',
      }),
    ).toStrictEqual({ a: '0123456789abcdef01234568' });
    // A box key must start with a letter: a JSON `__proto__` box is refused, not skipped.
    const proto = JSON.parse('{"template":"misrInsurance","values":{"__proto__":"v"}}') as unknown;
    expect(CreateFleetNoticeSchema.safeParse(proto).success).toBe(false);
  });

  it('a transform that refuses still gives its value when it does not', () => {
    expect(PhoneNumberSchema.parse('01000001234')).toBe(PhoneNumberSchema.parse('+201000001234'));
    expect(PhoneNumberSchema.safeParse('123').success).toBe(false);
  });
});
