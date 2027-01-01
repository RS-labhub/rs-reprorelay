import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["@mastra/*"],
  async headers() {
    return [{ source: "/(.*)", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ] }, {
      // Native POST forms need their Origin. Keep referrers private outside this site.
      source: "/:page(app|account|sign-in|sign-up|sign-out)",
      headers: [{ key: "Referrer-Policy", value: "same-origin" }],
    }];
  },
};
export default config;
