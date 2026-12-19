import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import ExcelJS from 'exceljs';
import Redis from 'ioredis';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { AdminProvisioningService } from '../src/modules/auth/services/admin-provisioning.service';
import { REDIS } from '../src/modules/auth/services/rate-limit.service';
import { MailService } from '../src/modules/mail/mail.service';
import type { MailMessage } from '../src/modules/mail/mail.templates';
import {
  type MessageTemplate,
  type PhoneNumberOutcome,
  type SendOutcome,
  type WaCampaignApi,
  WaCampaignClient,
} from '../src/modules/whatsapp-campaigns/services/whatsapp-graph.client';

const ORIGIN = 'http://localhost:3000';
const PASSWORD = 'قصر الضيافة 2026 مساءً';
const CAMPAIGNS = '/api/admin/wa-campaigns/campaigns';
const ACCOUNT = '/api/admin/wa-campaigns/account';

const APPROVED: MessageTemplate = {
  id: 'tpl-1',
  name: 'order_update',
  language: 'ar',
  category: 'UTILITY',
  status: 'APPROVED',
  rejectedReason: null,
  body: 'مرحباً {{1}}، طلبك جاهز.',
  buttons: [],
  headerFormat: null,
  headerText: null,
  footer: null,
  buttonTypes: [],
  dynamicUrlButton: false,
};

/**
 * Scripted Meta: the outcome per recipient is set by the test. Every call is
 * recorded so the test can prove what was (and was not) sent.
 */
class ScriptedMeta extends WaCampaignClient {
  readonly sends: string[] = [];
  readonly outcomes = new Map<string, SendOutcome>();

  reset() {
    this.sends.length = 0;
    this.outcomes.clear();
  }

  forAccount(): WaCampaignApi {
    const sends = this.sends;
    const outcomes = this.outcomes;
    const unused = () => {
      throw new Error('not used in this test');
    };
    return {
      getPhoneNumber: (): Promise<PhoneNumberOutcome> =>
        Promise.resolve({
          ok: true,
          displayPhoneNumber: '+966 50 000 0000',
          verifiedName: 'Athar',
          qualityRating: 'GREEN',
        }),
      subscribeApp: () => Promise.resolve({ ok: true }),
      listTemplates: () => Promise.resolve({ ok: true, templates: [APPROVED] }),
      createTemplate: unused,
      deleteTemplate: unused,
      sendTemplate: (to: string) => {
        sends.push(to);
        return Promise.resolve(
          outcomes.get(to) ?? {
            outcome: 'SENT',
            messageId: `wamid.${to}`,
          },
        );
      },
      sendText: unused,
      sendImage: unused,
      sendDocument: unused,
      uploadMedia: unused,
      uploadTemplateSample: unused,
      downloadMedia: unused,
    } as unknown as WaCampaignApi;
  }
}

class CapturingMail {
  sent: Array<{ to: string; message: MailMessage }> = [];
  sendLater(to: string, message: MailMessage) {
    this.sent.push({ to, message });
  }
  send(to: string, message: MailMessage) {
    this.sent.push({ to, message });
    return Promise.resolve();
  }
}

async function excel(rows: Array<[string, string]>): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Recipients');
  sheet.addRow(['phone', 'name']);
  for (const row of rows) sheet.addRow(row);
  return Buffer.from(await book.xlsx.writeBuffer());
}

describe('WhatsApp campaign sending (e2e, scripted Meta)', () => {
  let app: NestExpressApplication;
  let mail: CapturingMail;
  let meta: ScriptedMeta;
  let adminAccess: string;
  let db: DataSource;

  const csrf = (req: request.Test) =>
    req.set('Origin', ORIGIN).set('X-Requested-With', 'athar-events');
  const server = () => request(app.getHttpServer());
  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${adminAccess}`);

  /** Waits until the campaign leaves `sending` (the processor runs every 2 s). */
  async function waitForStatus(
    id: string,
    status: string,
    timeoutMs = 30_000,
  ): Promise<{ status: string; sentCount: number; failedCount: number }> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const res = await as(server().get(`${CAMPAIGNS}/${id}`)).expect(200);
      const campaign = res.body.data as {
        status: string;
        sentCount: number;
        failedCount: number;
      };
      if (campaign.status === status) return campaign;
      if (Date.now() > deadline) {
        throw new Error(`campaign stuck in ${campaign.status}`);
      }
      await new Promise((r) => setTimeout(r, 500));
    }
  }

  beforeAll(async () => {
    mail = new CapturingMail();
    meta = new ScriptedMeta();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService)
      .useValue(mail)
      .overrideProvider(WaCampaignClient)
      .useValue(meta)
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureApp(app);
    await app.init();
    db = app.get(DataSource);
    await db.dropDatabase();
    await db.runMigrations();
    await app.get<Redis>(REDIS).flushdb();

    await app
      .get(AdminProvisioningService)
      .provision('admin@example.com', 'المدير', { promote: false });
    const invite = mail.sent
      .map((m) => /#token=([\w-]+)/.exec(m.message.text)?.[1])
      .find(Boolean);
    await csrf(server().post('/api/auth/accept-invite'))
      .send({ token: invite, password: PASSWORD })
      .expect(200);
    const login = await csrf(server().post('/api/auth/login'))
      .send({ email: 'admin@example.com', password: PASSWORD })
      .expect(200);
    adminAccess = login.body.data.accessToken as string;

    await as(csrf(server().put(ACCOUNT)))
      .send({
        wabaId: '123456789012345',
        phoneNumberId: '987654321098765',
        appId: '555555555555555',
        accessToken: 'test-access-token-0123456789',
        appSecret: 'test-app-secret-0123456789',
      })
      .expect(200);
  });

  beforeEach(() => meta.reset());

  afterAll(async () => {
    await app.close();
  });

  async function draftWithAudience(
    name: string,
    rows: Array<[string, string]>,
  ): Promise<string> {
    const created = await as(csrf(server().post(CAMPAIGNS)))
      .send({ name })
      .expect(201);
    const id = created.body.data.id as string;
    await as(csrf(server().patch(`${CAMPAIGNS}/${id}`)))
      .send({
        templateName: 'order_update',
        templateLanguage: 'ar',
        bodyParameters: [{ source: 'column', value: 'name' }],
      })
      .expect(200);
    await as(csrf(server().post(`${CAMPAIGNS}/${id}/audience/excel`)))
      .attach('file', await excel(rows), {
        filename: 'recipients.xlsx',
        contentType:
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      .expect(201);
    return id;
  }

  it('sends each recipient once and records per-message outcomes', async () => {
    const id = await draftWithAudience('إرسال تجريبي', [
      ['+966501111111', 'سارة'],
      ['+966502222222', 'فهد'],
      ['+966503333333', 'نورة'],
    ]);
    meta.outcomes.set('+966502222222', { outcome: 'UNKNOWN', code: 'timeout' });
    meta.outcomes.set('+966503333333', { outcome: 'FAILED', code: '131026' });

    await as(csrf(server().post(`${CAMPAIGNS}/${id}/send`))).expect(200);
    const done = await waitForStatus(id, 'completed');

    expect(done.sentCount).toBe(1);
    // The campaign total counts unknown sends as not delivered; stats show them apart.
    expect(done.failedCount).toBe(2);
    const stats = await as(server().get(`${CAMPAIGNS}/${id}/stats`)).expect(
      200,
    );
    expect(stats.body.data.unknown).toBe(1);

    const rows = await as(server().get(`${CAMPAIGNS}/${id}/recipients`)).expect(
      200,
    );
    const items = rows.body.data.items as Array<{
      phone: string;
      status: string;
    }>;
    const byPhone: Record<string, string> = Object.fromEntries(
      items.map((r) => [r.phone, r.status]),
    );
    expect(byPhone['+966501111111']).toBe('sent');
    expect(byPhone['+966502222222']).toBe('unknown');
    expect(byPhone['+966503333333']).toBe('failed');

    // An ambiguous send is never repeated automatically.
    expect(meta.sends.filter((p) => p === '+966502222222')).toHaveLength(1);
    expect(meta.sends.filter((p) => p === '+966501111111')).toHaveLength(1);
  });

  it('refuses to pause a completed campaign', async () => {
    const id = await draftWithAudience('إيقاف واستئناف', [
      ['+966504444444', 'ريم'],
    ]);
    await as(csrf(server().post(`${CAMPAIGNS}/${id}/send`))).expect(200);
    await waitForStatus(id, 'completed');

    // A completed campaign cannot be paused.
    const pause = await as(csrf(server().post(`${CAMPAIGNS}/${id}/pause`)));
    expect(pause.status).toBeGreaterThanOrEqual(400);
    expect(pause.status).toBeLessThan(500);
  });
});
