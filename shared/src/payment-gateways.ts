import type { GatewayConfigDTO } from './api-types';

/** Where a hostel's online payments go. */
export type HostelKeysSource = 'own' | 'business' | 'none';

/** One hostel's Cashfree setup in the admin panel. */
export interface HostelGatewayDTO {
  hostelId: string;
  name: string;
  code: string;
  /** Keys saved for this hostel only (configured false when it has none). */
  own: GatewayConfigDTO;
  /** Which keys its tenants pay with: its own, the business's, or none (cash only). */
  uses: HostelKeysSource;
}

/** A business's Cashfree keys: one set for all hostels, and any hostel's own set. */
export interface PaymentGatewaysDTO {
  business: GatewayConfigDTO;
  hostels: HostelGatewayDTO[];
}
