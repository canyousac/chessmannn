// Cashfree Phase 5 — registration identity -> Cashfree customer_details mapping.
//
// Regression cover for the production `invalid_customer` failure: a normal
// ChessManager registration must produce valid customer details, email must be
// optional (Cashfree only requires customer_id + customer_phone), and genuinely
// missing data must still be rejected. No network, no Supabase, no credential.

import { describe, expect, it } from "vitest";

import { buildCashfreeCustomerDetails } from "@/lib/payment/cashfree/customer";
import { loadRegistrationIdentity } from "@/services/payment/cashfreeGateway.server";

const REGISTRATION_ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

interface FakeRow {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  public_token: string;
  form_id: string | null;
  answers: Record<string, unknown> | null;
}

/** Minimal Supabase double covering the two selects the identity loader makes. */
function fakeSupabase(
  row: FakeRow | null,
  fields: { field_key: string; field_type: string; position: number }[] = [],
) {
  const client = {
    from(table: string) {
      if (table === "registrations") {
        const builder = {
          select: () => builder,
          eq: () => builder,
          maybeSingle: () => Promise.resolve({ data: row, error: null }),
        };
        return builder;
      }
      const builder = {
        select: () => builder,
        eq: () => builder,
        in: () => builder,
        order: () => Promise.resolve({ data: fields, error: null }),
      };
      return builder;
    },
  };
  return client as unknown as Parameters<typeof loadRegistrationIdentity>[0];
}

function baseRow(overrides: Partial<FakeRow> = {}): FakeRow {
  return {
    id: REGISTRATION_ID,
    full_name: "Aarav Sharma",
    email: "aarav@example.com",
    phone: "+91 98765-43210",
    public_token: "tok_abc",
    form_id: "form-1",
    answers: {},
    ...overrides,
  };
}

describe("Cashfree customer identity mapping", () => {
  it("1. a normal registration produces valid Cashfree customer details", async () => {
    const identity = await loadRegistrationIdentity(fakeSupabase(baseRow()), REGISTRATION_ID);
    expect(identity).not.toBeNull();

    const details = buildCashfreeCustomerDetails({
      customerId: `reg_${REGISTRATION_ID.replace(/-/g, "")}`,
      name: identity!.full_name,
      email: identity!.email,
      phone: identity!.phone,
    });
    expect(details).toEqual({
      customer_id: `reg_${REGISTRATION_ID.replace(/-/g, "")}`,
      customer_name: "Aarav Sharma",
      customer_email: "aarav@example.com",
      customer_phone: "9876543210",
    });
  });

  it("2. email is optional — a registration without an email still checks out", () => {
    const details = buildCashfreeCustomerDetails({
      customerId: "reg_1",
      name: "Aarav Sharma",
      email: null,
      phone: "9876543210",
    });
    expect(details.customer_email).toBeUndefined();
    expect(details.customer_phone).toBe("9876543210");
  });

  it("3. genuinely missing required data still returns invalid_customer", () => {
    expect(() =>
      buildCashfreeCustomerDetails({
        customerId: "reg_1",
        name: "Aarav Sharma",
        email: "aarav@example.com",
        phone: null,
      }),
    ).toThrowError(/customer details/i);
    expect(() =>
      buildCashfreeCustomerDetails({
        customerId: "reg_1",
        name: "",
        email: null,
        phone: "9876543210",
      }),
    ).toThrowError(/customer details/i);
    // A supplied but unusable email is still rejected — validation is not weakened.
    expect(() =>
      buildCashfreeCustomerDetails({
        customerId: "reg_1",
        name: "Aarav Sharma",
        email: "nope",
        phone: "9876543210",
      }),
    ).toThrowError(/customer details/i);
  });

  it("4. contact answered under a custom field key is recovered by field type", async () => {
    const identity = await loadRegistrationIdentity(
      fakeSupabase(
        baseRow({
          email: null,
          phone: null,
          answers: { mobile: "+91 98765 43210", contact_mail: "aarav@example.com" },
        }),
        [
          { field_key: "contact_mail", field_type: "email", position: 1 },
          { field_key: "mobile", field_type: "phone", position: 2 },
        ],
      ),
      REGISTRATION_ID,
    );
    expect(identity?.phone).toBe("+91 98765 43210");
    expect(identity?.email).toBe("aarav@example.com");
  });

  it("5. no fallback value is invented when the registration truly has no phone", async () => {
    const identity = await loadRegistrationIdentity(
      fakeSupabase(baseRow({ email: null, phone: null, answers: {} }), [
        { field_key: "mobile", field_type: "phone", position: 1 },
      ]),
      REGISTRATION_ID,
    );
    expect(identity?.phone).toBeNull();
    expect(() =>
      buildCashfreeCustomerDetails({
        customerId: "reg_1",
        name: identity!.full_name,
        email: identity!.email,
        phone: identity!.phone,
      }),
    ).toThrowError(/customer details/i);
  });
});
