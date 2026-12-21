import type { PublicRegistrationStatus } from "@/services/registration/registrationConfirmation.functions";

interface RegistrationStatusDesignProps {
  status: PublicRegistrationStatus;
  token: string;
  registerAgainHref?: string | null;
  organizerContact?: { name: string | null; phone: string | null; email: string | null } | null;
  onRefresh?: () => void | Promise<void>;
  banner?: React.ReactNode;
}

declare const RegistrationStatusDesign: (
  props: RegistrationStatusDesignProps,
) => React.ReactElement;

export default RegistrationStatusDesign;
