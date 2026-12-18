export type LegalKind = 'TERMS' | 'PRIVACY';

export type LegalLocale = {
  menuLabel: string;
  title: string;
  body: string;
};

export type LegalContent = {
  kind: LegalKind;
  en: LegalLocale;
  ar: LegalLocale;
  updatedAt: string;
};
