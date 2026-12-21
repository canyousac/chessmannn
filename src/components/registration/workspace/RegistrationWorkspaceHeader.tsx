import type { ReactNode } from "react";

import { CenterPill, CenterTitleRow } from "@/components/registration/center/CenterShell";
import { STATUS_LABELS, STATUS_TONES } from "./status";
import type { RegistrationFormStatus } from "@/services/registration/registration.types";

interface Props {
  title: string;
  description: ReactNode;
  status: RegistrationFormStatus;
  actions: ReactNode;
  meta?: ReactNode;
}

export function RegistrationWorkspaceHeader({ title, description, status, actions, meta }: Props) {
  return (
    <CenterTitleRow
      className="grid-cols-1 [&_h1]:break-words [&>div:last-child]:justify-end sm:grid sm:grid-cols-[minmax(0,1fr)_auto]"
      title={title}
      titleExtra={<CenterPill tone={STATUS_TONES[status]}>{STATUS_LABELS[status]}</CenterPill>}
      description={description}
      actions={actions}
      meta={meta}
    />
  );
}
