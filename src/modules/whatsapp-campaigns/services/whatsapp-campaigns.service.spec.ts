import { resolveParameters } from './whatsapp-campaigns.service';
import { renderTemplate } from './whatsapp-inbox.service';

describe('campaign parameters', () => {
  it('maps each {{n}} to text, the name or a sheet column', () => {
    const values = resolveParameters(
      [
        { source: 'column', value: 'name' },
        { source: 'text', value: '20%' },
        { source: 'column', value: 'city' },
        { source: 'column', value: 'missing' },
      ],
      { name: 'Sara', variables: { city: 'Riyadh' } },
    );
    expect(values).toEqual(['Sara', '20%', 'Riyadh', '']);
  });

  it('renders the message shown in the thread', () => {
    expect(
      renderTemplate('Offer', 'Hi {{1}}, {{2}} off', null, ['Sara', '20%']),
    ).toBe('Offer\n\nHi Sara, 20% off');
  });
});
