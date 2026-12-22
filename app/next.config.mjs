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
  output: process.env.NEXT_STANDALONE ? "standalone" : undefined,
  transpilePackages: ["stellar-confidential-token-sdk"],
  // The invoice service's functions prove with bb.js on the server: ship its
  // proving parameters and bb.js itself (loaded from node_modules, not bundled).
  outputFileTracingIncludes: {
    "/api/**": ["./server-assets/**", "./node_modules/@aztec/bb.js/**", "./node_modules/@noir-lang/**"],
  },
  async headers() {
    return [{ source: "/(.*)", headers: isolation }];
  },
  webpack: (config, { isServer }) => {
    config.experiments = { ...config.experiments, asyncWebAssembly: true, topLevelAwait: true };
    if (!isServer) {
      config.resolve.fallback = { ...config.resolve.fallback, fs: false, path: false, crypto: false };
      // In the browser, bb.js is loaded as native ESM from /vendor/bb (see lib/bb-loader.ts), never bundled.
      config.resolve.alias = { ...config.resolve.alias, "@aztec/bb.js": false };
    } else {
      // On the server (the invoice service), bb.js runs from node_modules.
      config.externals = [...(Array.isArray(config.externals) ? config.externals : [config.externals].filter(Boolean)), { "@aztec/bb.js": "module @aztec/bb.js", "@noir-lang/noir_js": "module @noir-lang/noir_js", "@noir-lang/noirc_abi": "module @noir-lang/noirc_abi", "@noir-lang/acvm_js": "module @noir-lang/acvm_js" }];
    }
    return config;
  },
};
