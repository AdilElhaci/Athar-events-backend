import type { MessageTemplate } from '../services/whatsapp-graph.client';
import {
  bodyVariablesValid,
  campaignSendable,
  cleanParameter,
  fillVariables,
  inboxSendable,
  parameterValid,
  plainLine,
  variableCount,
} from './template-rules';

const template = (over: Partial<MessageTemplate> = {}): MessageTemplate =>
  ({
    id: '1',
    name: 'offer',
    language: 'ar',
    status: 'APPROVED',
    category: 'MARKETING',
    body: 'Hello {{1}}, see our offer today',
    headerFormat: null,
    headerText: null,
    footer: null,
    buttonTypes: [],
    dynamicUrlButton: false,
    ...over,
  }) as MessageTemplate;

describe('template rules', () => {
  it('counts and fills variables', () => {
    expect(variableCount('a {{1}} b {{3}}')).toBe(3);
    expect(variableCount(null)).toBe(0);
    expect(fillVariables('Hi {{1}} and {{2}}', ['Sara'])).toBe(
      'Hi Sara and {{2}}',
    );
  });

  it('checks Meta body variable rules', () => {
    expect(bodyVariablesValid('Hello {{1}}, welcome', ['Sara'])).toBe(true);
    expect(bodyVariablesValid('Hello {{2}}, welcome', ['Sara'])).toBe(false);
    expect(bodyVariablesValid('{{1}} welcome', ['Sara'])).toBe(false);
    expect(bodyVariablesValid('Welcome {{1}}.', ['Sara'])).toBe(false);
    expect(bodyVariablesValid('Hello {{1}} x', [])).toBe(false);
    expect(bodyVariablesValid('Hello {x}} there', [])).toBe(false);
  });

  it('accepts one plain line for header and footer', () => {
    expect(plainLine(undefined)).toBe(true);
    expect(plainLine('Offer')).toBe(true);
    expect(plainLine('a\nb')).toBe(false);
    expect(plainLine('Hi {{1}}')).toBe(false);
  });

  it('cleans parameters the way Meta accepts them', () => {
    expect(parameterValid('ok')).toBe(true);
    expect(parameterValid('a\nb')).toBe(false);
    expect(parameterValid('a      b')).toBe(false);
    expect(parameterValid('   ')).toBe(false);
    expect(parameterValid(cleanParameter('a\n\tb      c'))).toBe(true);
  });

  it('decides which templates campaigns and the inbox can send', () => {
    expect(campaignSendable(template())).toBe(true);
    expect(campaignSendable(template({ status: 'PENDING' }))).toBe(false);
    expect(campaignSendable(template({ category: 'AUTHENTICATION' }))).toBe(
      false,
    );
    expect(campaignSendable(template({ dynamicUrlButton: true }))).toBe(false);
    expect(campaignSendable(template({ headerFormat: 'IMAGE' }))).toBe(true);
    expect(inboxSendable(template({ headerFormat: 'IMAGE' }))).toBe(false);
    expect(
      campaignSendable(
        template({ headerFormat: 'TEXT', headerText: 'Hi {{1}}' }),
      ),
    ).toBe(false);
  });
});
