// Pure validation & normalization for Work With Us studio inquiries.
// Shared between the storefront and the submit-inquiry Edge Function.

export const ALLOWED_SERVICE_TYPES = ['Full Service', 'Virtual Design'] as const;
export type ServiceTypeLabel = (typeof ALLOWED_SERVICE_TYPES)[number];

export class InquiryValidationError extends Error {}

export interface ValidatedInquiry {
  service_type: ServiceTypeLabel;
  city: string;
  state: string;
  sqft: string;
  start_timeline: string;
  completion_timeline: string;
  portfolio_alignment: string | null;
  pinterest_url: string | null;
  reason: string;
}

export function serviceKeyToLabel(service?: 'virtual' | 'full'): ServiceTypeLabel {
  return service === 'virtual' ? 'Virtual Design' : 'Full Service';
}

export function serviceLabelToKey(label?: string): 'virtual' | 'full' {
  return label === 'Virtual Design' ? 'virtual' : 'full';
}

const clean = (v: unknown, max = 500): string =>
  typeof v === 'string' ? v.trim().slice(0, max) : '';

export function validateInquiryPayload(raw: unknown): ValidatedInquiry {
  if (!raw || typeof raw !== 'object') {
    throw new InquiryValidationError('Invalid inquiry submission.');
  }
  const b = raw as Record<string, unknown>;

  // Honeypot field
  if (clean(b.company, 100).length > 0) {
    throw new InquiryValidationError('Submission blocked.');
  }

  const serviceTypeRaw = clean(b.serviceType ?? b.service_type, 50);
  const service_type: ServiceTypeLabel =
    serviceTypeRaw === 'Virtual Design' ? 'Virtual Design' : 'Full Service';

  const city = clean(b.city, 120);
  if (city.length < 2) {
    throw new InquiryValidationError('Please enter your city.');
  }

  const state = clean(b.state, 100);
  if (!state) {
    throw new InquiryValidationError('Please select your state.');
  }

  const sqft = clean(b.sqft, 80);
  if (!sqft) {
    throw new InquiryValidationError('Please select the approximate size of your home.');
  }

  const start_timeline = clean(b.start ?? b.start_timeline, 80);
  if (!start_timeline) {
    throw new InquiryValidationError('Please select when you would like to start.');
  }

  const completion_timeline = clean(b.completion ?? b.completion_timeline, 80);
  if (!completion_timeline) {
    throw new InquiryValidationError('Please select your target completion timeline.');
  }

  const pinterestRaw = clean(b.pinterest ?? b.pinterest_url, 500);
  let pinterest_url: string | null = null;
  if (pinterestRaw) {
    if (!/^https?:\/\/.+/i.test(pinterestRaw)) {
      throw new InquiryValidationError('Pinterest link must start with http:// or https://');
    }
    pinterest_url = pinterestRaw;
  }

  const reason = clean(b.reason, 2000);
  if (reason.length < 10) {
    throw new InquiryValidationError('Please tell us a bit more about your project (at least 10 characters).');
  }

  const portfolio_alignment = clean(b.portfolio ?? b.portfolio_alignment, 200) || null;

  return {
    service_type,
    city,
    state,
    sqft,
    start_timeline,
    completion_timeline,
    portfolio_alignment,
    pinterest_url,
    reason,
  };
}
