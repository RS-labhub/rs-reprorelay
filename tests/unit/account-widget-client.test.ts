import { afterEach, expect, it } from "vitest";
import { onlineManager, type QueryClient } from "@tanstack/react-query";
import { createAccountWidgetClient } from "../../src/lib/ui/account-widget-client";

const clients: QueryClient[] = [];
function client() {
  const value = createAccountWidgetClient();
  clients.push(value);
  return value;
}
afterEach(() => { clients.splice(0).forEach(value => value.clear()); onlineManager.setOnline(true); });

it("sanitizes failed provider mutations before widget callbacks see their message or context", async () => {
  const provider = Object.assign(new Error("synthetic private provider details"), { name: "ApiError", context: { raw: "private context" } });
  let displayed = "";
  const value = client();
  const mutation = value.getMutationCache().build(value, {
    mutationFn: async () => { throw provider; },
    onError: error => { displayed = error instanceof Error ? error.message : ""; },
  });
  await expect(mutation.execute(undefined)).rejects.toMatchObject({ message: "Your account request could not be confirmed. Reload to check your account before trying again." });
  expect(displayed).not.toContain("private");
  expect(provider.context).toBeUndefined();
  expect(provider.stack).toBeUndefined();
});

it("keeps typed credential validation usable for the password widget", async () => {
  const provider = Object.assign(new Error("Invalid credentials"), { name: "ClientGraphqlResultError", typename: "IncorrectPassword" });
  const value = client();
  const mutation = value.getMutationCache().build(value, { mutationFn: async () => { throw provider; } });
  await expect(mutation.execute(undefined)).rejects.toMatchObject({ message: "Invalid credentials", typename: "IncorrectPassword" });
});

it("fails an offline account change without queuing or replaying it when connectivity returns", async () => {
  onlineManager.setOnline(false);
  const value = client();
  value.mount();
  let attempts = 0;
  const mutation = value.getMutationCache().build(value, { mutationFn: async () => { attempts++; throw Object.assign(new Error("offline"), { name: "FetchError" }); } });
  try {
    await expect(mutation.execute(undefined)).rejects.toThrow("could not be confirmed");
    expect(mutation.state.isPaused).toBe(false);
    onlineManager.setOnline(true);
    await value.resumePausedMutations();
    expect(attempts).toBe(1);
  } finally { value.unmount(); }
});
