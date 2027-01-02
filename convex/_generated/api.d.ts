/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as artifactDelivery from "../artifactDelivery.js";
import type * as artifactHttp from "../artifactHttp.js";
import type * as captures from "../captures.js";
import type * as crons from "../crons.js";
import type * as dispatch from "../dispatch.js";
import type * as evidence from "../evidence.js";
import type * as evidenceRetention from "../evidenceRetention.js";
import type * as http from "../http.js";
import type * as invitations from "../invitations.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_captures from "../lib/captures.js";
import type * as lib_dispatch from "../lib/dispatch.js";
import type * as lib_evidenceStorage from "../lib/evidenceStorage.js";
import type * as lib_notifications from "../lib/notifications.js";
import type * as lib_runRecovery from "../lib/runRecovery.js";
import type * as lib_spending from "../lib/spending.js";
import type * as lib_verification from "../lib/verification.js";
import type * as notifications from "../notifications.js";
import type * as proposals from "../proposals.js";
import type * as recovery from "../recovery.js";
import type * as replayVideos from "../replayVideos.js";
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
  artifactDelivery: typeof artifactDelivery;
  artifactHttp: typeof artifactHttp;
  captures: typeof captures;
  crons: typeof crons;
  dispatch: typeof dispatch;
  evidence: typeof evidence;
  evidenceRetention: typeof evidenceRetention;
  http: typeof http;
  invitations: typeof invitations;
  "lib/auth": typeof lib_auth;
  "lib/captures": typeof lib_captures;
  "lib/dispatch": typeof lib_dispatch;
  "lib/evidenceStorage": typeof lib_evidenceStorage;
  "lib/notifications": typeof lib_notifications;
  "lib/runRecovery": typeof lib_runRecovery;
  "lib/spending": typeof lib_spending;
  "lib/verification": typeof lib_verification;
  notifications: typeof notifications;
  proposals: typeof proposals;
  recovery: typeof recovery;
  replayVideos: typeof replayVideos;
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
