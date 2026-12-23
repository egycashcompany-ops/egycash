// Sending a stored file's bytes as the answer, and closing the file however the reading ends.
//
// `stream.pipe(res)` closes it only when the last byte is read. A reader who leaves first (a page
// closed, a picture scrolled past) left it open for as long as the process ran, and a process may
// hold only so many. `pipeline` closes both ends, except in one case: Node 24 refuses a response
// that was closed before it began and does not touch the file, so it is closed here.
import { type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { type Response } from 'express';
import { logger } from '../logging/logger';

/**
 * Set the headers first: once the bytes have started there is no error page to send. A store that
 * fails midway drops the connection, so the reader sees a failed download and never half a file.
 * Never rejects; a failure of ours is logged with `fileId`, a reader who left is not a failure.
 */
export const sendFile = async (res: Response, file: Readable, fileId: string): Promise<void> => {
  await pipeline(file, res).catch((error: unknown) => {
    // An error it raises as it closes is heard here, or it would end the process.
    file.on('error', () => undefined).destroy();
    const { code } = error as NodeJS.ErrnoException;
    const left = code === 'ERR_STREAM_PREMATURE_CLOSE' || code === 'ERR_STREAM_UNABLE_TO_PIPE';
    if (!left) logger.error({ err: error, fileId }, 'file read failed midway');
  });
};
