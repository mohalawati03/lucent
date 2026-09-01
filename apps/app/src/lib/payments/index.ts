/**
 * The payments money engine (§8.5). The payments UI imports the engine functions
 * and the shared method schema from here; the record path is staff-writable and
 * the reverse/restore path is manager-only, each a single atomic RPC (0014).
 */
export { recordPayment, reversePayment, restorePayment } from "./engine"
export {
  PAYMENT_METHODS,
  METHODS_WITH_REFERENCE,
  paymentMethodSchema,
  recordPaymentSchema,
  type PaymentMethod,
  type RecordPaymentArgs,
} from "./schema"
