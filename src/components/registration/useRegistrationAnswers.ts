import { useCallback, useEffect, useState } from "react";

import { defaultAnswers, type NormalizedField } from "@/lib/registration/fieldRegistry";
import type { FieldValue } from "@/lib/registration/fieldTypes";
import type { RegistrationAnswers } from "@/lib/registration/validation";

export function useRegistrationAnswers(fields: readonly NormalizedField[]) {
  const [answers, setAnswers] = useState<RegistrationAnswers>({});

  useEffect(() => {
    setAnswers((current) => {
      const initialized = { ...defaultAnswers(fields) };
      for (const field of fields) {
        if (Object.prototype.hasOwnProperty.call(current, field.key)) {
          initialized[field.key] = current[field.key]!;
        }
      }
      return initialized;
    });
  }, [fields]);

  const handleChange = useCallback((key: string, value: FieldValue) => {
    setAnswers((current) => ({ ...current, [key]: value }));
  }, []);

  return { answers, setAnswers, handleChange };
}
