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

const ORIGIN = 'http://localhost:3000';
const PASSWORD = 'قصر الضيافة 2026 مساءً';
const CAMPAIGNS = '/api/admin/wa-campaigns/campaigns';
const ACCOUNT = '/api/admin/wa-campaigns/account';
const WEBHOOK = '/api/wa-campaigns/webhook';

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

/** Excel file with a phone column and a name column, as the dashboard uploads it. */
async function excel(rows: Array<[string, string]>): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Recipients');
  sheet.addRow(['phone', 'name']);
  for (const row of rows) sheet.addRow(row);
  return Buffer.from(await book.xlsx.writeBuffer());
}

describe('WhatsApp campaigns (e2e)', () => {
  let app: NestExpressApplication;
  let mail: CapturingMail;
  let adminAccess: string;
  let db: DataSource;

  const csrf = (req: request.Test) =>
    req.set('Origin', ORIGIN).set('X-Requested-With', 'athar-events');
  const server = () => request(app.getHttpServer());
  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${adminAccess}`);

  async function login(email: string) {
    const res = await csrf(server().post('/api/auth/login'))
      .send({ email, password: PASSWORD })
      .expect(200);
    return res.body.data.accessToken as string;
  }

  beforeAll(async () => {
    mail = new CapturingMail();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService)
      .useValue(mail)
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
    adminAccess = await login('admin@example.com');
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers 401 without a session', async () => {
    await server().get(CAMPAIGNS).expect(401);
    await server().get(ACCOUNT).expect(401);
  });

  it('shows no connected number before setup', async () => {
    const res = await as(server().get(ACCOUNT)).expect(200);
    expect(res.body.data).toBeNull();
  });

  it('creates a draft and lists it', async () => {
    const created = await as(csrf(server().post(CAMPAIGNS)))
      .send({ name: 'عرض نهاية الأسبوع' })
      .expect(201);
    const id = created.body.data.id as string;
    expect(created.body.data.status).toBe('draft');

    const list = await as(server().get(CAMPAIGNS)).expect(200);
    expect(list.body.data.items.map((c: { id: string }) => c.id)).toContain(id);
  });

  it('imports an Excel audience and reports it', async () => {
    const draft = await as(csrf(server().post(CAMPAIGNS)))
      .send({ name: 'قائمة الاستيراد' })
      .expect(201);
    const id = draft.body.data.id as string;

    const file = await excel([
      ['+966501234567', 'سارة'],
      ['0551234567', 'فهد'],
      ['not-a-phone', 'خطأ'],
    ]);
    const res = await as(
      csrf(server().post(`${CAMPAIGNS}/${id}/audience/excel`)),
    )
      .attach('file', file, {
        filename: 'recipients.xlsx',
        contentType:
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      .expect(201);
    expect(res.body.data.imported).toBe(2);
    expect(res.body.data.invalid).toHaveLength(1);

    const recipients = await as(
      server().get(`${CAMPAIGNS}/${id}/recipients`),
    ).expect(200);
    const phones = recipients.body.data.items.map(
      (r: { phone: string }) => r.phone,
    );
    expect(phones).toEqual(
      expect.arrayContaining(['+966501234567', '+966551234567']),
    );
  });

  it('refuses to launch without a connected number and template', async () => {
    const draft = await as(csrf(server().post(CAMPAIGNS)))
      .send({ name: 'بدون قالب' })
      .expect(201);
    const res = await as(
      csrf(server().post(`${CAMPAIGNS}/${draft.body.data.id}/send`)),
    );
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  });

  it('rejects a webhook handshake with the wrong verify token', async () => {
    await server()
      .get(WEBHOOK)
      .query({
        'hub.mode': 'subscribe',
        'hub.verify_token': 'wrong-token',
        'hub.challenge': '12345',
      })
      .expect(403);
  });
});
