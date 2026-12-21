import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import type { RegistrationCouponApplication } from "@/services/registration/registrationCoupon";
import { validatePublicRegistrationCoupon } from "@/services/registration/publicRegistrationCoupon.functions";

export function useRegistrationCoupon(token: string) {
  const validateCoupon = useServerFn(validatePublicRegistrationCoupon);
  const [application, setApplication] = useState<RegistrationCouponApplication | null>(null);
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (code: string) => validateCoupon({ data: { token, code } }),
    onSuccess: (value) => {
      setApplication(value);
      setError(null);
    },
    onError: (cause: Error) => {
      setApplication(null);
      setError(cause.message || "This coupon code is not valid for this registration.");
    },
  });

  function apply(code: string) {
    setError(null);
    mutation.mutate(code);
  }

  function remove() {
    mutation.reset();
    setApplication(null);
    setError(null);
  }

  return {
    application,
    error,
    pending: mutation.isPending,
    apply,
    remove,
  };
}
