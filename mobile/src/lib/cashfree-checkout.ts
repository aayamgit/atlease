import type { GatewayOrderDTO } from '@atlease/shared';
import { CFEnvironment, CFSession } from 'cashfree-pg-api-contract';
import { CFPaymentGatewayService, type CFErrorResponse } from 'react-native-cashfree-pg-sdk';

export interface CheckoutOutcome {
  orderId: string;
  /** Message from Cashfree when the checkout closed with an error or was cancelled. */
  error: string | null;
}

/**
 * Opens Cashfree's checkout for an order and resolves when it closes. Closing without error does
 * NOT mean the payment succeeded: the caller must ask our server to verify the order.
 */
export function openCashfreeCheckout(order: GatewayOrderDTO): Promise<CheckoutOutcome> {
  return new Promise((resolve, reject) => {
    try {
      CFPaymentGatewayService.setCallback({
        onVerify(orderID: string) {
          CFPaymentGatewayService.removeCallback();
          resolve({ orderId: orderID, error: null });
        },
        onError(error: CFErrorResponse, orderID: string) {
          CFPaymentGatewayService.removeCallback();
          resolve({ orderId: orderID || order.orderId, error: error.getMessage() || 'Payment was not completed' });
        },
      });
      const environment = order.environment === 'production' ? CFEnvironment.PRODUCTION : CFEnvironment.SANDBOX;
      CFPaymentGatewayService.doWebPayment(new CFSession(order.paymentSessionId, order.orderId, environment));
    } catch (err) {
      // The native module is missing in Expo Go or in an app build made before Cashfree was added.
      reject(err instanceof Error ? err : new Error('Online payment is not available in this app version'));
    }
  });
}
