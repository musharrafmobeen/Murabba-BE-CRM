import { accountManagementCatalog } from './account-management.copy.js';

describe('accountManagementCatalog', () => {
  it('lists change-mobile and delete options for a user', () => {
    const cat = accountManagementCatalog({ isAdvertiser: false, phone: '+9665' });
    expect(cat.role).toBe('USER');
    expect(cat.phone).toBe('+9665');
    expect(cat.options.map((o) => o.key)).toEqual(['changeMobile', 'deleteAccount']);
    expect(cat.deleteWarning.retentionNotice.en).not.toMatch(/ads/i);
  });

  it('warns advertisers that ads will be unpublished', () => {
    const cat = accountManagementCatalog({ isAdvertiser: true, phone: '+9665' });
    expect(cat.role).toBe('ADVERTISER');
    expect(cat.deleteWarning.retentionNotice.en).toMatch(/ads will be unpublished/i);
  });

  it('every label is bilingual', () => {
    const walk = (v: unknown): void => {
      if (v && typeof v === 'object') {
        const o = v as Record<string, unknown>;
        if ('en' in o && 'ar' in o) {
          expect(String(o.en)).toBeTruthy();
          expect(String(o.ar)).toBeTruthy();
          return;
        }
        Object.values(o).forEach(walk);
      }
    };
    walk(accountManagementCatalog({ isAdvertiser: true, phone: '' }));
  });
});
