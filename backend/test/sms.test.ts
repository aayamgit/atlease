import { afterEach, describe, expect, it, vi } from 'vitest';
import { smsGatewayHubProvider } from '../src/modules/auth/sms';

const config = {
  apiUrl: 'https://www.smsgatewayhub.com/api/mt/SendSMS',
  apiKey: 'test-key',
  senderId: 'ATLEAS',
  entityId: '1201000000000000001',
  templateId: '1207000000000000002',
  template: '{otp} is your OTP for Atlease. Valid for 10 minutes.',
  channel: '2',
};

afterEach(() => vi.unstubAllGlobals());

describe('SMSGatewayHub OTP SMS', () => {
  it('sends the DLT template with the code, sender and template ids', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ErrorCode: '000', ErrorMessage: 'Done', JobId: '42' })));
    vi.stubGlobal('fetch', fetchMock);
    await smsGatewayHubProvider(config).sendOtp('+919876543210', '482913');

    const url = new URL(String((fetchMock.mock.calls[0] as unknown[])[0]));
    expect(url.origin + url.pathname).toBe(config.apiUrl);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      APIKey: 'test-key',
      senderid: 'ATLEAS',
      number: '919876543210',
      text: '482913 is your OTP for Atlease. Valid for 10 minutes.',
      EntityId: config.entityId,
      dlttemplateid: config.templateId,
      channel: '2',
    });
  });

  it('reports a rejected message as a failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ErrorCode: '13', ErrorMessage: 'Invalid template' }))));
    await expect(smsGatewayHubProvider(config).sendOtp('+919876543210', '111111')).rejects.toThrow('Could not send the OTP SMS');
  });
});
