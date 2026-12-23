// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import {
  type InquiryPersonParam,
  type InquirySummaryQuery,
  type ListInquiryQuery,
} from '@ecms/contracts';
import { ok, okPage, validated } from '../../../platform/web';
import { authContext } from '../../../platform/auth';
import { inquiryService } from './inquiry.service';

export const getInquirySummary = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, InquirySummaryQuery>(req);
  ok(res, await inquiryService.summary(authContext(req), query.search));
};

export const listInquiry = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListInquiryQuery>(req);
  okPage(res, await inquiryService.list(authContext(req), query), (row) => row);
};

export const getInquiryPerson = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, InquiryPersonParam>(req);
  ok(res, await inquiryService.person(authContext(req), params));
};
