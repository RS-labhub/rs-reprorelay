/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as evidence from "../evidence.js";
import type * as invitations from "../invitations.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_verification from "../lib/verification.js";
import type * as proposals from "../proposals.js";
import type * as reports from "../reports.js";
import type * as runs from "../runs.js";
import type * as targets from "../targets.js";
import type * as teams from "../teams.js";
import type * as validators from "../validators.js";
import type * as verification from "../verification.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  evidence: typeof evidence;
  invitations: typeof invitations;
  "lib/auth": typeof lib_auth;
  "lib/verification": typeof lib_verification;
  proposals: typeof proposals;
  reports: typeof reports;
  runs: typeof runs;
  targets: typeof targets;
  teams: typeof teams;
  validators: typeof validators;
  verification: typeof verification;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
