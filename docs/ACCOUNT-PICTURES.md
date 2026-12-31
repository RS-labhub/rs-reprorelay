# Account Doodle pictures

Ink Folk 1.1.0 renders Doodle faces locally under the MIT license retained in `licenses/inkfolk-LICENSE.txt`.
Names and picture seeds are not sent to Ink Folk, and no gender is inferred.
The initial picture uses the full name, then the rotation control previews first-name, last-name, three word seeds and fresh random variations.
Missing or duplicate name options are skipped, and unnamed accounts receive a deterministic word fallback.

The picture's bottom-right rotation icon has an accessible label and a 44px touch target.
Use full name restores the default preview; Save picture is the only write action, and the sidebar changes after a confirmed save.
Controls disable while loading or saving, and failed or ambiguous requests require reload without an automatic write retry or offline queue.

`GET /account/avatar` reads the authenticated WorkOS account's current names and application preference.
`POST /account/avatar` requires the same origin, a matching authenticated session, a bounded form and a strict seed/source payload.
Both handlers use only the server-derived user ID and return private, non-cacheable responses.
The write merges the `reprorelay_avatar_v1` preference into the account metadata, preserving other keys from the fetched profile.
This fetch-and-update sequence does not provide atomic concurrency control against simultaneous metadata changes.
Malformed saved preferences fall back to the name-based default without silently writing a replacement.

The preference is specific to R's ReproRelay and does not replace the OAuth provider's photograph or change team memberships or roles.
Names edited through the official WorkOS widget are refreshed for picture generation when the page reloads.
The session guard removes private content on a failed or changed session check and aborts the picture provider's pending requests on unmount.
Unit tests mock WorkOS, and browser tests intercept synthetic account responses; no real WorkOS picture save or hosted persistence has been verified.
