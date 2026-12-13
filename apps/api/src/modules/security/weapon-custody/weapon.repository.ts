import { Types, type FilterQuery } from 'mongoose';
import { BaseRepository } from '../../../shared/base/base.repository';
import { type ScopeSelector } from '../../../shared/types';
import { SecurityWeaponModel, type SecurityWeaponDoc } from './weapon.model';

const oid = (id: string): Types.ObjectId => new Types.ObjectId(id);

/** Regex-escaped, because a serial may hold any character the armourer stamped. */
const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * «في العهدة» / «في الخزينة» as a QUERY over the history, since neither is stored.
 *
 * `handovers` with an entry whose `returnedAt` is null is a weapon somebody has. `$elemMatch` is
 * what makes that one entry rather than "some entry has no return AND some entry is open" — the
 * two read the same in English and differently in Mongo.
 */
const stateFilter = (state: 'held' | 'free' | undefined): FilterQuery<SecurityWeaponDoc> => {
  if (state === undefined) return {};
  const open = { handovers: { $elemMatch: { returnedAt: null } } };
  return state === 'held' ? open : { handovers: { $not: { $elemMatch: { returnedAt: null } } } };
};

class SecurityWeaponRepository extends BaseRepository<SecurityWeaponDoc> {
  constructor() {
    // Branch-scoped on the weapon's own branch: a branch-scoped reader sees the weapons kept at
    // their branch, not the ones held by their people — a weapon is an asset with a place.
    super(SecurityWeaponModel, { branchField: 'branchId' });
  }

  /** One live weapon by its serial — what the import matches on, and the duplicate guard. */
  async findBySerialSystem(serial: string): Promise<SecurityWeaponDoc | null> {
    return this.model
      .findOne({ serial: serial.trim(), isDeleted: false })
      .lean<SecurityWeaponDoc>()
      .exec();
  }

  /**
   * The register's page. Every list filter is ORed within itself and ANDed with the others, which
   * is what a reader asking «طرز 910 أو 920، في طنطا، وفي العهدة» means.
   *
   * `since` sorts by the OPEN handover's day. A weapon in the safe has none, so it sorts as a
   * missing value — last ascending — which is where a reader scanning «مسلَّم من» expects it.
   */
  async search(params: {
    search?: string | undefined;
    models?: readonly string[] | undefined;
    branchIds?: readonly string[] | undefined;
    state?: 'held' | 'free' | undefined;
    holderEmployeeId?: string | undefined;
    sortBy: 'serial' | 'model' | 'since';
    sortDir: 'asc' | 'desc';
    page: number;
    pageSize: number;
    scope?: ScopeSelector | undefined;
  }): Promise<{ items: SecurityWeaponDoc[]; total: number }> {
    const clauses: FilterQuery<SecurityWeaponDoc>[] = [];
    if (params.search !== undefined && params.search !== '')
      clauses.push({ serial: new RegExp(escapeRegExp(params.search), 'i') });
    // EMPTY IS NOBODY, never everybody — the posture every filter in this codebase takes.
    if (params.models !== undefined) clauses.push({ model: { $in: [...params.models] } });
    if (params.branchIds !== undefined)
      clauses.push({ branchId: { $in: params.branchIds.map(oid) } });
    const state = stateFilter(params.state);
    if (Object.keys(state).length > 0) clauses.push(state);
    if (params.holderEmployeeId !== undefined)
      clauses.push({
        handovers: { $elemMatch: { employeeId: oid(params.holderEmployeeId), returnedAt: null } },
      });

    const filter = this.baseFilter(
      params.scope,
      clauses.length === 0 ? {} : ({ $and: clauses } as FilterQuery<SecurityWeaponDoc>),
    );
    const dir = params.sortDir === 'desc' ? -1 : 1;
    const sort: Record<string, 1 | -1> =
      params.sortBy === 'model'
        ? { model: dir, serial: 1 }
        : params.sortBy === 'since'
          ? { openedAt: dir, serial: 1 }
          : { serial: dir };

    const [items, total] = await Promise.all([
      this.model
        .aggregate<SecurityWeaponDoc>([
          { $match: filter },
          // The open handover's day, for the sort only — the service derives the holder itself.
          {
            $set: {
              openedAt: {
                $max: {
                  $map: {
                    input: {
                      $filter: {
                        input: '$handovers',
                        as: 'h',
                        cond: { $eq: ['$$h.returnedAt', null] },
                      },
                    },
                    as: 'h',
                    in: '$$h.at',
                  },
                },
              },
            },
          },
          { $sort: sort },
          { $skip: (params.page - 1) * params.pageSize },
          { $limit: params.pageSize },
          { $unset: 'openedAt' },
        ])
        .exec(),
      this.model.countDocuments(filter).exec(),
    ]);
    return { items, total };
  }

  /**
   * Which models and branches the register actually holds, under the reader's own scope (SEC-1b's
   * rule, applied here): a filter offering a model nobody owns is a filter whose every other pick
   * empties the table, and the reader learns to distrust it rather than to read it.
   */
  async filterOptions(scope?: ScopeSelector): Promise<{ models: string[]; branchIds: string[] }> {
    const [row] = await this.model
      .aggregate<{ models: string[]; branchIds: (Types.ObjectId | null)[] }>([
        { $match: this.baseFilter(scope, {}) },
        {
          $group: {
            _id: null,
            models: { $addToSet: '$model' },
            branchIds: { $addToSet: '$branchId' },
          },
        },
      ])
      .exec();
    return {
      models: (row?.models ?? []).filter((m) => m !== null && m !== '').sort((a, b) => a.localeCompare(b, 'ar')),
      branchIds: (row?.branchIds ?? []).filter((b) => b !== null).map(String),
    };
  }
}

export const securityWeaponRepository = new SecurityWeaponRepository();
