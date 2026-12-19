import { WaCampaignAccountsService } from './whatsapp-accounts.service';

type Env = Record<string, string | undefined>;

const ENV: Env = {
  WHATSAPP_PHONE_NUMBER_ID: '123456789012',
  WHATSAPP_WABA_ID: '987654321098',
  WHATSAPP_ACCESS_TOKEN: 'token-abc',
  WHATSAPP_APP_SECRET: 'secret-abc',
  WHATSAPP_VERIFY_TOKEN: 'verify-abc',
  API_PUBLIC_URL: 'https://api.example.test',
};

function build(env: Env) {
  const saved: Record<string, unknown>[] = [];
  const repository = {
    findOneBy: jest.fn().mockResolvedValue(null),
    create: (value: Record<string, unknown>) => value,
    save: jest.fn((value: Record<string, unknown>) => {
      saved.push(value);
      return Promise.resolve(value);
    }),
  };
  const secrets = {
    encrypt: (value: string) => `enc:${value}`,
    decryptSafe: (value: string | null | undefined) =>
      value ? value.replace(/^enc:/, '') : null,
    mask: (value: string | null) => value,
  };
  const config = { get: (key: string) => env[key] };
  const service = new WaCampaignAccountsService(
    repository as never,
    {} as never,
    secrets as never,
    {} as never,
    config as never,
  );
  return { service, saved };
}

describe('WaCampaignAccountsService (invitation settings as the campaign number)', () => {
  it('copies the invitation number into the platform row on startup', async () => {
    const { service, saved } = build(ENV);
    await service.syncFromEnv();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      workspaceId: null,
      phoneNumberId: '123456789012',
      wabaId: '987654321098',
      accessTokenEncrypted: 'enc:token-abc',
      appSecretEncrypted: 'enc:secret-abc',
      verifyTokenEncrypted: 'enc:verify-abc',
    });
    expect(saved[0].verifiedAt).toBeInstanceOf(Date);
  });

  it('does nothing when the invitation settings are incomplete', async () => {
    const { service, saved } = build({
      ...ENV,
      WHATSAPP_ACCESS_TOKEN: undefined,
    });
    await service.syncFromEnv();
    expect(saved).toHaveLength(0);
    expect(service.isManagedByEnv()).toBe(false);
  });

  it('points the webhook at the invitation route when managed by env', () => {
    const managed = build(ENV).service;
    expect(managed.isManagedByEnv()).toBe(true);
    expect(managed.webhookUrl()).toBe(
      'https://api.example.test/api/whatsapp/webhook',
    );
    const manual = build({ ...ENV, WHATSAPP_WABA_ID: undefined }).service;
    expect(manual.webhookUrl()).toBe(
      'https://api.example.test/api/wa-campaigns/webhook',
    );
  });

  it('refuses manual save and removal while managed by env', async () => {
    const { service } = build(ENV);
    await expect(
      service.save(null, {
        wabaId: 'x',
        phoneNumberId: 'y',
      }),
    ).rejects.toThrow();
    await expect(service.remove(null)).rejects.toThrow();
  });
});
