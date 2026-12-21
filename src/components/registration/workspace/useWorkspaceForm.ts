// Registration workspace — shared read of one registration form.
//
// Every tab of /registrations/$formId reads the form from the same cached
// organization-level query, so no tab needs tournament-scoped routing.

import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import {
  listRegistrationForms,
  type WorkspaceForm,
} from "@/services/registration/registrationWorkspace.functions";

export function useWorkspaceForm(formId: string): {
  form: WorkspaceForm | undefined;
  isLoading: boolean;
  /** A failed read is reported as an error, never as "form not found". */
  error: Error | null;
  isFetching: boolean;
  retry: () => void;
} {
  const forms = useServerFn(listRegistrationForms);
  const query = useQuery({
    queryKey: ["registration-workspace", "forms"],
    queryFn: () => forms({ data: undefined }),
  });

  return {
    form: (query.data ?? []).find((row) => row.id === formId),
    isLoading: query.isLoading,
    error: (query.error as Error | null) ?? null,
    isFetching: query.isFetching,
    retry: () => void query.refetch(),
  };
}
