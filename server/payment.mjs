import crypto from 'node:crypto';
import { config } from './config.mjs';

/**
 * Creates a signed test-mode payment intent mirroring Razorpay order creation.
 * IMPORTANT: Creating an intent NEVER marks the payment or order as paid.
 * Verification requires a valid HMAC-SHA256 signature computed with the server webhook secret.
 */
export function createPaymentIntent({ orderNumber, amountInr }) {
  const suffix = crypto.randomBytes(6).toString('hex');
  const providerOrderId = `order_test_${suffix}`;
  return {
    provider: config.paymentProviderName,
    key_id: config.paymentKeyId,
    mode: config.paymentMode,
    provider_order_id: providerOrderId,
    amount_paise: Math.round(Number(amountInr) * 100),
    amount_inr: Number(amountInr),
    currency: 'INR',
    receipt: orderNumber,
  };
}

export function computePaymentSignature(providerOrderId, providerPaymentId) {
  return crypto
    .createHmac('sha256', config.paymentWebhookSecret)
    .update(`${providerOrderId}|${providerPaymentId}`)
    .digest('hex');
}

export function verifyPaymentSignature(providerOrderId, providerPaymentId, signature) {
  if (!providerOrderId || !providerPaymentId || !signature) return false;
  const expected = computePaymentSignature(providerOrderId, providerPaymentId);
  try {
    const a = Buffer.from(String(signature), 'hex');
    const b = Buffer.from(expected, 'hex');
    if (a.length !== b.length || a.length === 0) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/**
 * Generates a simulated signed gateway callback payload for TEST mode ONLY.
 * In live production mode, signatures must ONLY come directly from Razorpay / Cashfree / Stripe webhooks.
 */
export function simulateTestGatewayCallback(providerOrderId, outcome = 'success') {
  if (config.paymentMode !== 'test') {
    throw new Error('Test gateway simulation is disabled outside test mode.');
  }
  const providerPaymentId = `pay_test_${crypto.randomBytes(6).toString('hex')}`;
  if (outcome !== 'success') {
    return {
      provider_order_id: providerOrderId,
      provider_payment_id: providerPaymentId,
      signature: 'invalid_failed_attempt',
      outcome: 'failed',
    };
  }
  return {
    provider_order_id: providerOrderId,
    provider_payment_id: providerPaymentId,
    signature: computePaymentSignature(providerOrderId, providerPaymentId),
    outcome: 'success',
  };
}

export function generateRefundId() {
  return `rfnd_test_${crypto.randomBytes(6).toString('hex')}`;
}
