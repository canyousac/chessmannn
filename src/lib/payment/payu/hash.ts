// Phase 9.1 — PayU Hosted Checkout hashing (server-side only).
//
// Official spec (SHA-512, lowercase hex):
//   request:  key|txnid|amount|productinfo|firstname|email|udf1|udf2|udf3|udf4|udf5||||||SALT
//   response: SALT|status||||||udf5|udf4|udf3|udf2|udf1|email|firstname|productinfo|amount|txnid|key
// Used by checkout (9.2) and response verification (9.3).

import { createHash, timingSafeEqual } from "crypto";

export interface PayuHashFields {
  key: string;
  txnid: string;
  amount: string;
  productinfo: string;
  firstname: string;
  email: string;
  udf1?: string;
  udf2?: string;
  udf3?: string;
  udf4?: string;
  udf5?: string;
}

export interface PayuResponseHashFields extends PayuHashFields {
  status: string;
  /** PayU prepends `additionalCharges|` to the reverse hash when present (returns and webhooks). */
  additionalCharges?: string | null;
}

export function payuSha512(input: string): string {
  return createHash("sha512").update(input, "utf8").digest("hex");
}

export function buildPayuRequestHashString(f: PayuHashFields, salt: string): string {
  return [
    f.key,
    f.txnid,
    f.amount,
    f.productinfo,
    f.firstname,
    f.email,
    f.udf1 ?? "",
    f.udf2 ?? "",
    f.udf3 ?? "",
    f.udf4 ?? "",
    f.udf5 ?? "",
    "",
    "",
    "",
    "",
    "",
    salt,
  ].join("|");
}

export function buildPayuResponseHashString(f: PayuResponseHashFields, salt: string): string {
  const prefix = f.additionalCharges ? [f.additionalCharges] : [];
  return [
    ...prefix,
    salt,
    f.status,
    "",
    "",
    "",
    "",
    "",
    f.udf5 ?? "",
    f.udf4 ?? "",
    f.udf3 ?? "",
    f.udf2 ?? "",
    f.udf1 ?? "",
    f.email,
    f.firstname,
    f.productinfo,
    f.amount,
    f.txnid,
    f.key,
  ].join("|");
}

export function generatePayuRequestHash(f: PayuHashFields, salt: string): string {
  return payuSha512(buildPayuRequestHashString(f, salt));
}

export function generatePayuResponseHash(f: PayuResponseHashFields, salt: string): string {
  return payuSha512(buildPayuResponseHashString(f, salt));
}

/** Constant-time comparison of a received response hash. */
export function verifyPayuResponseHash(
  f: PayuResponseHashFields,
  salt: string,
  received: string,
): boolean {
  const expected = Buffer.from(generatePayuResponseHash(f, salt), "utf8");
  const actual = Buffer.from((received ?? "").trim().toLowerCase(), "utf8");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
