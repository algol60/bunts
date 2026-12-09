// Fetches https://example.com/path through an HTTP proxy that requires
// Basic authentication.
//
// Usage: bun run index.ts

const TARGET_URL = "https://example.com/";

const PROXY_HOST = "127.0.0.1";
const PROXY_PORT = 8088;
const PROXY_USERNAME = "uu1";
const PROXY_PASSWORD = "pp1";

// Put the credentials in the proxy URL. Bun's fetch turns them into a
// `Proxy-Authorization: Basic ...` header, including on the CONNECT request
// that tunnels HTTPS traffic through the proxy.
const proxyUrl = new URL(`http://${PROXY_HOST}:${PROXY_PORT}`);
proxyUrl.username = encodeURIComponent(PROXY_USERNAME);
proxyUrl.password = encodeURIComponent(PROXY_PASSWORD);

const response = await fetch(TARGET_URL, {
  proxy: proxyUrl.toString(),
  signal: AbortSignal.timeout(30_000),
});

console.log(`Status: ${response.status} ${response.statusText}`);
console.log(await response.text());
