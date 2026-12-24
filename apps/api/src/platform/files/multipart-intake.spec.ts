// A module's multipart intake (administration-module-design §11.2): the cap sits 5 MB above its category's limit and
// never above the deployment's own, so the category is the limit a user meets; a body that is not
// one file under `file` is the client's mistake, told as such; and an Arabic file name multer read as
// latin1 comes back as the person typed it, while a name that was never mangled is left alone.
import express, { type NextFunction, type Request, type Response } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { AppError } from '../../shared/errors';
import { multipartUpload, uploadCapMb, uploadedFileName } from './multipart-intake';

describe('the multipart cap', () => {
  it('is the category’s limit plus 5 MB — 15 over 10, 25 over 20', () => {
    expect(uploadCapMb(10, 25)).toBe(15);
    expect(uploadCapMb(20, 25)).toBe(25);
  });

  it('never rises above the deployment’s MAX_UPLOAD_MB', () => {
    expect(uploadCapMb(10, 12)).toBe(12);
    expect(uploadCapMb(20, 20)).toBe(20);
  });
});

describe('the intake', () => {
  const app = express();
  // A category of 0 MB, so that the cap is the margin alone: 5 MB.
  app.post('/', multipartUpload(0), (req, res) => {
    res.json({ size: req.file?.size ?? null });
  });
  // The app's own handler sends any other error as 500 (`infrastructure/http/error-handler.ts`).
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof AppError) {
      res.status(error.httpStatus).json({ code: error.code, details: error.details });
    } else {
      res.status(500).json({ code: 'INTERNAL' });
    }
  });
  const post = () => request(app).post('/');
  const file = Buffer.from('%PDF-1.4');
  const said = (res: { status: number; body: unknown }): unknown[] => {
    const body = res.body as { code: string; details?: { field: string; code: string }[] };
    return [res.status, body.code, body.details?.map((one) => `${one.field}:${one.code}`)];
  };

  it('takes one file under `file`, and leaves a body without one to its route', async () => {
    expect((await post().attach('file', file, 'a.pdf')).body).toEqual({ size: file.length });
    expect((await post().field('version', '1')).body).toEqual({ size: null });
  });

  it('refuses one over the cap: 422 FILE_TOO_LARGE', async () => {
    const large = Buffer.alloc(5 * 1024 * 1024 + 1);
    expect(said(await post().attach('file', large, 'a.pdf'))).toEqual([
      422,
      'FILE_TOO_LARGE',
      undefined,
    ]);
  });

  it('answers 400 to every body it cannot read as that one file, never 500', async () => {
    const part = 'Content-Disposition: form-data; name="file"; filename="a.pdf"';
    for (const [what, sent] of [
      ['another part name', post().attach('paper', file, 'a.pdf')],
      ['two files', post().attach('file', file, 'a.pdf').attach('file', file, 'b.pdf')],
      [
        'a body cut short',
        post()
          .set('Content-Type', 'multipart/form-data; boundary=x')
          .send(`--x\r\n${part}\r\n\r\n%`),
      ],
      ['no boundary', post().set('Content-Type', 'multipart/form-data').send('--x')],
    ] as const) {
      expect(said(await sent), what).toEqual([400, 'VALIDATION_FAILED', ['file:INVALID']]);
    }
  });
});

describe('the uploaded file’s name', () => {
  it('turns a latin1-read Arabic name back into the one the person gave', () => {
    const typed = 'السجل التجاري.pdf';
    const asMulterReadsIt = Buffer.from(typed, 'utf8').toString('latin1');
    expect(asMulterReadsIt).not.toBe(typed);
    expect(uploadedFileName(asMulterReadsIt)).toBe(typed);
  });

  it('leaves a plain or an already-decoded name as it came', () => {
    expect(uploadedFileName('registry.pdf')).toBe('registry.pdf');
    expect(uploadedFileName('البطاقة الضريبية.png')).toBe('البطاقة الضريبية.png');
  });

  it('keeps a latin1 name that is not UTF-8 underneath, rather than making it worse', () => {
    expect(uploadedFileName('café.pdf')).toBe('café.pdf');
  });

  it('answers an empty name for none', () => {
    expect(uploadedFileName(undefined)).toBe('');
    expect(uploadedFileName('')).toBe('');
  });
});
