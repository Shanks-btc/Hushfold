/**
 * Proofs are generated in the browser with bb.js, which needs
 * SharedArrayBuffer, which needs cross-origin isolation. COEP `credentialless`
 * keeps the page isolated while still letting it call the Soroban RPC.
 * (Approach from the MIT-licensed OpenZeppelin confidential token demo.)
 */
const isolation = [
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
];

/** @type {import('next').NextConfig} */
export default {
  reactStrictMode: true,
  transpilePackages: ["stellar-confidential-token-sdk"],
  async headers() {
    return [{ source: "/(.*)", headers: isolation }];
  },
  webpack: (config, { isServer }) => {
    config.experiments = { ...config.experiments, asyncWebAssembly: true, topLevelAwait: true };
    config.resolve.fallback = { ...config.resolve.fallback, fs: false, path: false, crypto: false };
    // bb.js is loaded as native ESM from /vendor/bb (see lib/bb-loader.ts), never bundled.
    if (!isServer) config.resolve.alias = { ...config.resolve.alias, "@aztec/bb.js": false };
    return config;
  },
};
