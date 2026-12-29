import { describe, expect, it } from 'vitest';
import {
  AddChartSectionSchema,
  JobPlaceInputSchema,
  JobPlacesInputSchema,
  OrderChartColumnSchema,
  RenameChartSectionSchema,
  StopChartSectionSchema,
  structureOfBranch,
} from './org-chart.js';

const id = (n: number): string => n.toString(16).padStart(24, '0');
const name = { ar: 'الخزينة', en: 'Treasury' };

describe('org chart contracts (P-ORG-3)', () => {
  it('a job place names a department entry, and a section entry or none', () => {
    const base = { structure: 'branches', departmentCatalogId: id(1) };
    expect(JobPlaceInputSchema.safeParse({ ...base, sectionCatalogId: null }).success).toBe(true);
    expect(JobPlaceInputSchema.safeParse({ ...base, sectionCatalogId: id(2) }).success).toBe(true);
    // The section is stated, never implied: «directly under the department» is an explicit null.
    expect(JobPlaceInputSchema.safeParse(base).success).toBe(false);
    expect(
      JobPlaceInputSchema.safeParse({ ...base, departmentCatalogId: 'x', sectionCatalogId: null }).success,
    ).toBe(false);
    expect(
      JobPlaceInputSchema.safeParse({ ...base, sectionCatalogId: null, headcount: 3 }).success,
    ).toBe(false);
  });

  it('a place, an order and a stop each say which structure they are for (§12)', () => {
    const place = { departmentCatalogId: id(1), sectionCatalogId: null };
    const requests = [
      { schema: JobPlaceInputSchema, body: place },
      { schema: OrderChartColumnSchema, body: { ...place, jobTitleIds: [id(3)] } },
      { schema: StopChartSectionSchema, body: { version: 3 } },
    ];
    for (const { schema, body } of requests) {
      expect(schema.safeParse({ ...body, structure: 'headOffice' }).success).toBe(true);
      expect(schema.safeParse({ ...body, structure: 'branches' }).success).toBe(true);
      expect(schema.safeParse(body).success).toBe(false);
      expect(schema.safeParse({ ...body, structure: 'tanta' }).success).toBe(false);
    }
  });

  it('a branch stands in the head office’s structure when it is the head office, else in the shared one', () => {
    expect(structureOfBranch('AB', 'ab')).toBe('headOffice');
    expect(structureOfBranch('cd', 'ab')).toBe('branches');
    // No branch is marked: the company has one structure.
    expect(structureOfBranch('ab', null)).toBe('branches');
  });

  it('a set of places is capped at 50, and duplicates pass to the server, which merges them', () => {
    const place = { structure: 'branches', departmentCatalogId: id(1), sectionCatalogId: null };
    expect(JobPlacesInputSchema.safeParse([place, place]).success).toBe(true);
    expect(JobPlacesInputSchema.safeParse(Array.from({ length: 51 }, () => place)).success).toBe(false);
  });

  it('a section is added in at least one branch, each once', () => {
    const base = { departmentCatalogId: id(1), name };
    expect(AddChartSectionSchema.safeParse({ ...base, branchIds: [id(5)] }).success).toBe(true);
    expect(AddChartSectionSchema.safeParse({ ...base, branchIds: [] }).success).toBe(false);
    expect(AddChartSectionSchema.safeParse({ ...base, branchIds: [id(5), id(5)] }).success).toBe(false);
    expect(AddChartSectionSchema.safeParse({ ...base, branchIds: [id(5)], name: { ar: 'الخزينة', en: '' } }).success).toBe(
      false,
    );
  });

  it('rename and stop carry the section entry version', () => {
    expect(RenameChartSectionSchema.safeParse({ name, version: 0 }).success).toBe(true);
    expect(RenameChartSectionSchema.safeParse({ name }).success).toBe(false);
    expect(StopChartSectionSchema.safeParse({ structure: 'branches', version: 3 }).success).toBe(true);
    expect(StopChartSectionSchema.safeParse({ structure: 'branches' }).success).toBe(false);
  });
});
