import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";

function sanitizeProviderError(error: unknown) {
  // WorkOS maps transport/GraphQL failures to these errors before handing
  // them to React Query; profile/password dialogs display their message verbatim.
  // Keep typed validation failures intact for password and verification fields.
  if (!(error instanceof Error) || !["ApiError", "FetchError"].includes(error.name)) return;
  error.message = "Your account request could not be confirmed. Reload to check your account before trying again.";
  error.stack = undefined;
  if ("context" in error) error.context = undefined;
}

export function createAccountWidgetClient() {
  return new QueryClient({
    queryCache: new QueryCache({ onError: sanitizeProviderError }),
    mutationCache: new MutationCache({ onError: sanitizeProviderError }),
    defaultOptions: {
      queries: { retry: false, networkMode: "always" },
      mutations: { retry: false, networkMode: "always" },
    },
  });
}
