// The card photos HR picks on «new applicant» are filed with the applicant whether or not anyone
// pressed «extract». Before, only a scan uploaded them, so a card picked and saved without a read
// vanished: nothing in the applicant's documents, nothing for the automatic crop and turn.
//
// Made-up bytes only — no real card is needed to say which upload is filed.
import { describe, expect, it, vi } from 'vitest';
import { cardFilesToRegister, type ScannedCardFile } from './ApplicantNationalIdOcr';

const photo = (name: string): File => new File([`made-up ${name}`], name, { type: 'image/jpeg' });

/** An upload that hands back a new id per call, and records what it was given. */
const uploader = (): { upload: (file: File) => Promise<string>; sent: string[] } => {
  const sent: string[] = [];
  const upload = vi.fn(async (file: File) => {
    sent.push(file.name);
    return `new-${file.name}`;
  });
  return { upload, sent };
};

describe('cardFilesToRegister', () => {
  it('uploads both sides when the card was picked but never read', async () => {
    const front = photo('front.jpg');
    const back = photo('back.jpg');
    const { upload, sent } = uploader();

    const cards = await cardFilesToRegister({ front, back }, [], upload);

    expect(cards.map((c) => [c.id, c.side])).toEqual([
      ['new-front.jpg', 'front'],
      ['new-back.jpg', 'back'],
    ]);
    expect(sent).toEqual(['front.jpg', 'back.jpg']);
  });

  it('reuses what the scan uploaded, the holder’s photo included, and uploads nothing again', async () => {
    const front = photo('front.jpg');
    const back = photo('back.jpg');
    const scanned: ScannedCardFile[] = [
      { id: 'scan-front', side: 'front', from: front },
      { id: 'scan-back', side: 'back', from: back },
      { id: 'scan-portrait', side: 'portrait', from: front },
    ];
    const { upload, sent } = uploader();

    const cards = await cardFilesToRegister({ front, back }, scanned, upload);

    expect(cards.map((c) => [c.id, c.side])).toEqual([
      ['scan-front', 'front'],
      ['scan-back', 'back'],
      ['scan-portrait', 'portrait'],
    ]);
    expect(sent).toEqual([]);
  });

  it('files a front replaced after the scan, not the one that was read, and drops its photo', async () => {
    const readFront = photo('front-1.jpg');
    const newFront = photo('front-2.jpg');
    const back = photo('back.jpg');
    const scanned: ScannedCardFile[] = [
      { id: 'scan-front', side: 'front', from: readFront },
      { id: 'scan-back', side: 'back', from: back },
      { id: 'scan-portrait', side: 'portrait', from: readFront },
    ];
    const { upload, sent } = uploader();

    const cards = await cardFilesToRegister({ front: newFront, back }, scanned, upload);

    expect(cards.map((c) => [c.id, c.side])).toEqual([
      ['new-front-2.jpg', 'front'],
      ['scan-back', 'back'],
    ]);
    expect(sent).toEqual(['front-2.jpg']);
  });

  it('leaves out a side removed after the scan', async () => {
    const front = photo('front.jpg');
    const back = photo('back.jpg');
    const scanned: ScannedCardFile[] = [
      { id: 'scan-front', side: 'front', from: front },
      { id: 'scan-back', side: 'back', from: back },
      { id: 'scan-portrait', side: 'portrait', from: front },
    ];
    const { upload } = uploader();

    const cards = await cardFilesToRegister({ front: null, back }, scanned, upload);

    expect(cards.map((c) => [c.id, c.side])).toEqual([['scan-back', 'back']]);
  });

  it('files a single side on its own', async () => {
    const { upload } = uploader();
    const cards = await cardFilesToRegister({ front: null, back: photo('back.jpg') }, [], upload);
    expect(cards.map((c) => c.side)).toEqual(['back']);
  });

  it('files nothing, and uploads nothing, when no photo was picked', async () => {
    const { upload, sent } = uploader();
    expect(await cardFilesToRegister({ front: null, back: null }, [], upload)).toEqual([]);
    expect(sent).toEqual([]);
  });

  it('fails when an upload fails, so the form registers no applicant without the card', async () => {
    const upload = vi.fn(async () => {
      throw new Error('network down');
    });
    await expect(
      cardFilesToRegister({ front: photo('front.jpg'), back: null }, [], upload),
    ).rejects.toThrow('network down');
  });
});
