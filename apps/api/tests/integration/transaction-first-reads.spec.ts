// The reads that OPEN a transaction run one after the other (mongoose 9, MongoDB driver 7).
//
// Driver 7 marks a transaction «in progress» only when its first reply comes back; driver 6 did
// it when the first command was built. So two reads started together as a transaction's first
// operations both carry `startTransaction`, and a replica set refuses the second: «Only servers
// in a sharded cluster can start a new transaction at the active transaction number». Each case
// below is one place that used to start its transaction with two reads in `Promise.all`, and pins
// what that place answered on driver 6. The connection pool is warmed first, so the two commands
// really do leave together instead of the second one waiting for a fresh connection.
//
// Synthetic rows only: no real car, card, bank or person.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Types } from 'mongoose';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { moduleManifests } from '../../src/modules';
import { getCache } from '../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { unitOfWork } from '../../src/platform/kernel/unit-of-work';
import { type AuthContext } from '../../src/shared/types';
import { fleetOdometerRepository } from '../../src/modules/fleet/odometer/odometer.repository';
import {
  FleetOdometerLogModel,
  type FleetOdometerLogDoc,
} from '../../src/modules/fleet/odometer/odometer.model';
import { fleetFuelCardService } from '../../src/modules/fleet/fuel-cards/fuel-card.service';
import { atmStandardLoadService } from '../../src/modules/atm/settlements/standard-loads/standard-load.service';
import { AtmStandardLoadModel } from '../../src/modules/atm/settlements/standard-loads/standard-load.model';
import { AtmCassetteLayoutModel } from '../../src/modules/atm/settlements/layouts/cassette-layout.model';

let replSet: MongoMemoryReplSet | null = null;

/** Each case runs several times: one lucky ordering must not pass for a fix. */
const ROUNDS = 5;

/** Enough idle connections that the two reads of a transaction each find one at once. */
const warmPool = async (): Promise<void> => {
  await Promise.all(
    Array.from({ length: 8 }, () => FleetOdometerLogModel.countDocuments().exec()),
  );
};

beforeAll(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await bootPlatform({
    mongoUri: replSet.getUri(`ecms-tx-first-reads-${Date.now()}`),
    modules: moduleManifests,
  });
});

afterAll(async () => {
  await getCache().close();
  await disconnectMongo();
  await replSet?.stop();
});

describe('odometer — the chain look-ups inside a transaction', () => {
  it('chainBounds, as a transaction’s first operation, answers the empty bracket', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      await warmPool();
      const bounds = await unitOfWork((session) =>
        fleetOdometerRepository.chainBounds(
          String(new Types.ObjectId()),
          new Date('2026-10-15T00:00:00.000Z'),
          session,
        ),
      );
      expect(bounds).toEqual({ lower: null, upper: null });
    }
  });

  it('findNeighbors, as a transaction’s first operation, answers no neighbours', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      await warmPool();
      const entry = {
        _id: new Types.ObjectId(),
        vehicleId: new Types.ObjectId(),
        date: new Date('2026-10-15T00:00:00.000Z'),
      } as FleetOdometerLogDoc;
      const neighbours = await unitOfWork((session) =>
        fleetOdometerRepository.findNeighbors(entry, session),
      );
      expect(neighbours).toEqual({ prev: null, next: null });
    }
  });
});

describe('fuel cards — the two cards of a transfer', () => {
  it('a transfer between two cards that do not exist is «card not found» (404)', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      await warmPool();
      await expect(
        fleetFuelCardService.transfer(
          {
            fromCardId: String(new Types.ObjectId()),
            toCardId: String(new Types.ObjectId()),
            amount: 10,
          },
          String(new Types.ObjectId()),
        ),
      ).rejects.toMatchObject({ httpStatus: 404, message: 'card not found' });
    }
  });

  it('a batch transfer between two cards that do not exist is «card not found» (404)', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      await warmPool();
      await expect(
        fleetFuelCardService.transferBatch(
          {
            transfers: [
              {
                fromCardId: String(new Types.ObjectId()),
                targets: [{ toCardId: String(new Types.ObjectId()), amount: 10 }],
              },
            ],
          },
          String(new Types.ObjectId()),
        ),
      ).rejects.toMatchObject({ httpStatus: 404, message: 'card not found' });
    }
  });
});

describe('ATM standard loads — the in-use check of a removal', () => {
  it('removing a standard load a layout still points at is refused as in use (409)', async () => {
    const branchId = new Types.ObjectId();
    const ctx: AuthContext = {
      userId: String(new Types.ObjectId()),
      sessionId: 's',
      branchId: null,
      departmentId: null,
      sectionId: null,
      locale: 'en',
      permissions: {
        'atmCassetteLayout.view': 'organization',
        'atmCassetteLayout.manage': 'organization',
      },
      permissionVersion: 1,
      isPrivileged: false,
    };
    for (let round = 0; round < ROUNDS; round += 1) {
      // Raw rows: only the fields the removal reads.
      const loadId = new Types.ObjectId();
      await AtmStandardLoadModel.collection.insertOne({
        _id: loadId,
        branchId,
        bankCode: 'SYN',
        label: null,
        isDefault: false,
        order: round,
        notes: [{ denomination: 100, notes: 1 }],
        isDeleted: false,
        __v: 0,
      });
      await AtmCassetteLayoutModel.collection.insertOne({
        _id: new Types.ObjectId(),
        machineId: new Types.ObjectId(),
        standardLoadId: loadId,
        branchId,
        isDeleted: false,
      });
      await warmPool();
      await expect(atmStandardLoadService.remove(String(loadId), 0, ctx)).rejects.toMatchObject({
        httpStatus: 409,
      });
    }
  });
});
