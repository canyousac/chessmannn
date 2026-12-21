// Data-source boundary for the onboarding demo: the production tournament
// page renders inside its own QueryClient whose reads resolve from the demo
// dataset and whose mutations are always rejected. No component changes.

import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import { DEMO_READ_ONLY_MESSAGE, resolveDemoQuery } from "@/lib/onboarding/demo-tournament";

type DemoResolver = (key: readonly unknown[]) => unknown;

type AnyQuery = {
  setOptions: (o: Record<string, unknown>) => void;
  options: Record<string, unknown>;
};

class DemoQueryCache extends QueryCache {
  constructor(private readonly resolve: DemoResolver) {
    super();
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  build(client: any, options: any, state?: any): any {
    const query = super.build(client, options, state);
    const key = options.queryKey as readonly unknown[];
    const resolve = this.resolve;
    const demo = resolve(key);
    if (demo === undefined) return query;
    const q = query as unknown as AnyQuery;
    const original = q.setOptions.bind(q);
    // Every later setOptions (observer refreshes) keeps the demo source.
    q.setOptions = (o) =>
      original({ ...o, queryFn: async () => resolve(key) ?? null, retry: false });
    q.setOptions(q.options);
    return query;
  }
}

class DemoMutationCache extends MutationCache {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  build(client: any, options: any, state?: any): any {
    return super.build(
      client,
      {
        ...options,
        onMutate: undefined,
        mutationFn: async () => {
          throw new Error(DEMO_READ_ONLY_MESSAGE);
        },
        retry: false,
      },
      state,
    );
  }
}

export function createDemoQueryClient(
  parent?: QueryClient,
  resolve: DemoResolver = resolveDemoQuery,
) {
  return new QueryClient({
    queryCache: new DemoQueryCache(resolve) as unknown as QueryCache,
    mutationCache: new DemoMutationCache() as unknown as MutationCache,
    defaultOptions: {
      queries: { ...parent?.getDefaultOptions().queries, staleTime: Infinity, retry: false },
    },
  });
}

export function DemoQueryProvider({
  children,
  resolve,
}: {
  children: ReactNode;
  /** Defaults to the in-workspace onboarding resolver. */
  resolve?: DemoResolver;
}) {
  const parent = useQueryClient();
  const [client] = useState(() => createDemoQueryClient(parent, resolve));
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
