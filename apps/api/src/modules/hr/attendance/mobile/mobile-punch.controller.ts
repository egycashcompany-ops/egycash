// Thin HTTP mapping only (ADR-003): the employee's own phone check-in. No id is read from the
// request — the employee is the signed-in account's, resolved in the service.
import { type Request, type Response } from 'express';
import {
  PHONE_DESKTOP_SITE_HEADER,
  type ConfirmMobileDevice,
  type MobilePunch,
  type MobilePunchOptions,
  type MobilePunchPlaceQuery,
  type RegisterMobileDevice,
  type ReportClientPunchRefusal,
} from '@ecms/contracts';
import { noContent, ok, validated } from '../../../../platform/web';
import { authContext } from '../../../../platform/auth';
import { mobilePunchService, type MobileClient } from './mobile-punch.service';

/**
 * What the browser says it is — the user-agent, the mobile client hint, and the page's own word that
 * this is a phone asking for the desktop site — and where from.
 */
const clientOf = (req: Request): MobileClient => ({
  userAgent: req.get('user-agent') ?? null,
  clientHintMobile: req.get('sec-ch-ua-mobile') ?? null,
  phoneDesktopSite: req.get(PHONE_DESKTOP_SITE_HEADER) ?? null,
  ip: req.ip ?? null,
});

export const getMyMobileAttendance = async (req: Request, res: Response): Promise<void> => {
  ok(res, await mobilePunchService.me(authContext(req)));
};

export const mobileDeviceOptions = async (req: Request, res: Response): Promise<void> => {
  ok(res, await mobilePunchService.deviceOptions(authContext(req), clientOf(req)));
};

export const registerMobileDevice = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<RegisterMobileDevice, never, never>(req);
  ok(res, await mobilePunchService.registerDevice(authContext(req), clientOf(req), body));
};

export const mobileDeviceConfirmOptions = async (req: Request, res: Response): Promise<void> => {
  ok(res, await mobilePunchService.confirmOptions(authContext(req), clientOf(req)));
};

export const confirmMobileDevice = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<ConfirmMobileDevice, never, never>(req);
  ok(res, await mobilePunchService.confirmDevice(authContext(req), clientOf(req), body));
};

export const mobilePunchOptions = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<MobilePunchOptions, never, never>(req);
  ok(res, await mobilePunchService.punchOptions(authContext(req), body));
};

export const mobilePunchPlace = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<MobilePunchPlaceQuery, never, never>(req);
  ok(res, await mobilePunchService.place(authContext(req), body));
};

export const mobilePunch = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<MobilePunch, never, never>(req);
  ok(res, await mobilePunchService.punch(authContext(req), clientOf(req), body));
};

export const reportClientPunchRefusal = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<ReportClientPunchRefusal, never, never>(req);
  await mobilePunchService.reportClientRefusal(authContext(req), clientOf(req), body);
  noContent(res);
};
