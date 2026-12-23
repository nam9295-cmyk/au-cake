export const KEEPSAKE_INFORMATION: Partial<Record<string, Record<'en' | 'ko', { description: string; story: string; care: string }>>>;
export const DOT_CAKE_INFORMATION: Record<'en' | 'ko', { description: string; care: string }>;
type AuSeoSite = { brand?: string; socialProfiles: string[]; organizationDescription?: string };
export function auOrganizationSchema(siteUrl: string, site: AuSeoSite, now?: Date): Record<string, unknown>;
export function renewalSeoPages(
  siteUrl: string,
  content?: {
    site: AuSeoSite;
    home: {
      title: string;
      description: string;
      faq: Array<{ question: string; answer: string }>;
    };
    cakes?: unknown;
    cakePages: Record<string, unknown>;
  },
  home?: typeof import('../../../src/content/au-home-v02.json'),
  at?: Date | string | number,
): Record<
  string,
  {
    title: string;
    description: string;
    canonical: string;
    robots: string;
    noindex: boolean;
    imageAlt: string;
    ogType?: "website" | "product";
    output: string;
    extensionlessAlias: boolean;
    image?: string;
    imageType?: string;
    imageWidth?: number;
    imageHeight?: number;
    omitImage?: boolean;
    structuredData: Array<Record<string, unknown>>;
    fallbackHtml: string;
  }
>;

export function renderRenewalLlms(siteUrl:string,additionalEntries?:string[],at?:Date | string | number):string
export const INDIVIDUAL_PACKAGING_COPY: Record<'en' | 'ko', string>;
export function seoRobots(config: {noindex?: boolean; robots?: string}): string;
export const MOCHI_PUBLIC_INFORMATION: Record<'en' | 'ko', string[]>;
export const CLASS_ARCHIVE_COPY: Record<'en' | 'ko', {title:string;intro:string;courses:string;link:string;archive:string}>;
export function classArchiveSeo(siteUrl:string): {title:string;description:string;canonical:string;robots:string;structuredData:Array<Record<string,unknown>>;fallbackHtml:string};
