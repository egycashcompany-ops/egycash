// The loop of the module's daily sweeps (P2 plan §11.2; P3 plan §11). It lives in
// `shared/base/daily-sweep.ts`, where Marketing's contracts use it too; here it logs as this module's.
import { type Types } from 'mongoose';
import { runDailySweep as sweepOf, type DailySweep } from '../../../shared/base/daily-sweep';

export const runDailySweep = <Doc extends { _id: Types.ObjectId }, Outcome extends string>(
  sweep: Omit<DailySweep<Doc, Outcome>, 'module'>,
): Promise<void> => sweepOf({ ...sweep, module: 'administration' });
