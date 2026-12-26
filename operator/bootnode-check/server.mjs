import http from "node:http"; import fs from "node:fs"; import path from "node:path";
const root = path.dirname(new URL(import.meta.url).pathname);
const spp = path.resolve(root, "../../app/node_modules/stellar-private-payments");
const sdkMin = path.resolve(root, "../../app/node_modules/@stellar/stellar-sdk/dist/stellar-sdk.min.js");
const pools = path.resolve(root, "../../deployments/pools-testnet.json");
const types = { ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm", ".json": "application/json", ".html": "text/html", ".bin": "application/octet-stream" };
http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const f = u.startsWith("/spp/") ? path.join(spp, u.slice(5)) : u === "/stellar-sdk.min.js" ? sdkMin : u === "/deployments.json" ? pools : path.join(root, u === "/" ? "/index.html" : u);
  fs.stat(f, (e, st) => {
    if (e || !st.isFile()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": types[path.extname(f)] ?? "application/octet-stream", "content-length": st.size, "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp", "cross-origin-resource-policy": "same-origin" });
    fs.createReadStream(f).pipe(res);
  });
}).listen(4321, () => console.log("on 4321"));
