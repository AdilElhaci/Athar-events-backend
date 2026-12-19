import { createHmac } from 'node:crypto';
import {
  isOptOutText,
  mediaOf,
  normalizeKeyword,
  validSignature,
} from './whatsapp-webhook.service';

describe('webhook helpers', () => {
  const secret = 'app-secret';
  const body = Buffer.from('{"object":"whatsapp_business_account"}');
  const sign = (data: Buffer, key = secret) =>
    `sha256=${createHmac('sha256', key).update(data).digest('hex')}`;

  it('accepts only the HMAC of the raw body', () => {
    expect(validSignature(secret, body, sign(body))).toBe(true);
    expect(validSignature(secret, body, sign(body, 'other'))).toBe(false);
    expect(validSignature(secret, body, 'sha256=abc')).toBe(false);
    expect(validSignature(secret, undefined, sign(body))).toBe(false);
    expect(validSignature(secret, body, undefined)).toBe(false);
  });

  it('recognises opt-out words only as the whole message', () => {
    expect(isOptOutText('STOP')).toBe(true);
    expect(isOptOutText('  إيقاف  ')).toBe(true);
    expect(isOptOutText('ايقاف العروض!')).toBe(true);
    expect(isOptOutText('Stop promotions')).toBe(true);
    expect(isOptOutText('please stop calling')).toBe(false);
    expect(isOptOutText('')).toBe(false);
    expect(normalizeKeyword('إلغاءُ')).toBe('الغاء');
  });

  it('reads the file of a media message', () => {
    expect(
      mediaOf('image', {
        image: { id: '123456', mime_type: 'image/jpeg', caption: 'hi' },
      }),
    ).toMatchObject({
      metaMediaId: '123456',
      mimeType: 'image/jpeg',
      caption: 'hi',
    });
    expect(mediaOf('text', { text: { body: 'x' } })).toBeNull();
    expect(mediaOf('image', { image: { id: '../etc' } })).toBeNull();
  });
});
