// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import {
  type CreateInquiryNote,
  type InquiryNoteParam,
  type InquiryPersonParam,
  type InquirySummaryQuery,
  type ListInquiryQuery,
  type UpdateInquiryNote,
} from '@ecms/contracts';
import { created, noContent, ok, okPage, validated } from '../../../platform/web';
import { authContext } from '../../../platform/auth';
import { inquiryNoteService } from './inquiry-note.service';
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

export const addInquiryNote = async (req: Request, res: Response): Promise<void> => {
  const { params, body } = validated<CreateInquiryNote, never, InquiryPersonParam>(req);
  created(res, await inquiryNoteService.add(authContext(req), params, body));
};

export const editInquiryNote = async (req: Request, res: Response): Promise<void> => {
  const { params, body } = validated<UpdateInquiryNote, never, InquiryNoteParam>(req);
  ok(res, await inquiryNoteService.edit(authContext(req), params.noteId, body));
};

export const removeInquiryNote = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, InquiryNoteParam>(req);
  await inquiryNoteService.remove(authContext(req), params.noteId);
  noContent(res);
};
