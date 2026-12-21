import { describe, expect, it } from "vitest";

import { addField, paletteItems } from "@/lib/registration/builder";
import {
  PHOTO_MAX_BYTES,
  invalidPhotoAnswerKeys,
  isPhotoField,
  photoObjectPath,
  validatePhotoFile,
} from "@/lib/registration/photo";

const ORG = "11111111-1111-4111-8111-111111111111";
const FORM = "22222222-2222-4222-8222-222222222222";
const OTHER_FORM = "33333333-3333-4333-8333-333333333333";
const FILE_ID = "44444444-4444-4444-8444-444444444444";

describe("photo field", () => {
  it("is offered in the Upload group and can be added", () => {
    const item = paletteItems().find((entry) => entry.type === "photo");
    expect(item).toMatchObject({ label: "Photo", group: "upload", reserved: false });
    const { added } = addField([], "photo");
    expect(added.type).toBe("file");
    expect(added.label).toBe("Photo");
    expect(isPhotoField(added)).toBe(true);
  });

  it("does not offer Payment screenshot, which the UPI QR payment step collects", () => {
    expect(paletteItems().some((entry) => entry.type === "payment_screenshot")).toBe(false);
  });

  it("accepts only JPG, PNG or WebP up to 5 MB", () => {
    expect(validatePhotoFile({ type: "image/jpeg", size: 1000 })).toBeNull();
    expect(validatePhotoFile({ type: "application/pdf", size: 1000 })).not.toBeNull();
    expect(validatePhotoFile({ type: "image/png", size: PHOTO_MAX_BYTES + 1 })).not.toBeNull();
  });

  it("rejects photo answers not uploaded for this form", () => {
    const { added } = addField([], "photo");
    const path = photoObjectPath({
      organizationId: ORG,
      formId: FORM,
      contentType: "image/jpeg",
      id: FILE_ID,
    });
    const answer = (p: string) => ({ [added.key]: { path: p, name: "me.jpg", size: 10 } });
    expect(invalidPhotoAnswerKeys([added], answer(path), FORM)).toEqual([]);
    expect(invalidPhotoAnswerKeys([added], answer(path), OTHER_FORM)).toEqual([added.key]);
    expect(invalidPhotoAnswerKeys([added], answer("me.jpg"), FORM)).toEqual([added.key]);
    expect(invalidPhotoAnswerKeys([added], {}, FORM)).toEqual([]);
  });
});
