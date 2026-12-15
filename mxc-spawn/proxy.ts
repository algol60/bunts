import { createServer, request as createHttpRequest } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { connect } from "node:net";
import type { Duplex } from "node:stream";

// Loopback HTTP/S proxy that only tunnels to an explicit hostname allowlist.
//
// MXC's egress policy is numeric: rules name CIDR peers, protocols, and ports,
// and the contract has no durable DNS-name rules. A hostname allowlist
// therefore cannot live in the MXC request itself. Instead this proxy runs in
// the launcher process (outside the container) and the workload is pointed at
// it with the standard proxy environment variables. MXC's host-loopback grant
// lets the container reach it; egress stays deny-by-default, so the proxy is
// the only way out.
//
// HTTPS clients ask for a CONNECT tunnel and the proxy dials the real host;
// plain HTTP requests arrive in absolute form and are forwarded. Any other
// destination is refused before a socket leaves the host.

const AUTHORITY = /^([^:\s/?#@]+)(?::(\d{1,5}))?$/;
const PROXY_ONLY_HEADERS = new Set(["proxy-authorization", "proxy-connection"]);

export interface AllowlistProxy {
  /** Loopback URL to hand to the workload as its HTTP(S) proxy. */
  readonly url: URL;
  /** Stop listening and tear down any connections still open. */
  close(): Promise<void>;
}

/**
 * Environment that points a workload at this proxy. Loopback destinations are
 * excluded so a tool's own local servers (opencode's private server, for
 * example) keep connecting directly instead of through the proxy.
 */
export function proxyEnvironment(proxy: URL): Record<string, string> {
  const url = proxy.href;
  const loopback = "127.0.0.1,localhost,::1,[::1]";
  return {
    HTTP_PROXY: url,
    HTTPS_PROXY: url,
    ALL_PROXY: url,
    http_proxy: url,
    https_proxy: url,
    all_proxy: url,
    NO_PROXY: loopback,
    no_proxy: loopback,
  };
}

interface Target {
  hostname: string;
  port: number;
}

function normalizeDomain(domain: string): string {
  return domain.toLowerCase().replace(/^\.+/, "").replace(/\.+$/, "");
}

function normalizeHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/\.+$/, "");
}

function parseAuthority(authority: string | undefined, defaultPort: number): Target | undefined {
  if (!authority) return undefined;
  const match = AUTHORITY.exec(authority);
  if (!match) return undefined;

  const hostname = normalizeHostname(match[1] ?? "");
  if (!hostname) return undefined;

  const port = match[2] === undefined ? defaultPort : Number(match[2]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return undefined;

  return { hostname, port };
}

export async function startAllowlistProxy(domains: readonly string[]): Promise<AllowlistProxy> {
  if (domains.length === 0) {
    throw new Error("startAllowlistProxy requires at least one domain");
  }

  const allowlist = domains.map(normalizeDomain).filter((domain) => domain.length > 0);
  const sockets = new Set<Duplex>();
  let closing: Promise<void> | undefined;

  const track = (socket: Duplex): void => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  };

  // A target is allowed only when the hostname is one of the listed domains
  // (or a subdomain of one) and the port matches the scheme's well-known port.
  const resolveTarget = (authority: string | undefined, port: number): Target | undefined => {
    const target = parseAuthority(authority, port);
    if (!target || target.port !== port) return undefined;

    const allowed = allowlist.some(
      (domain) => target.hostname === domain || target.hostname.endsWith(`.${domain}`),
    );
    return allowed ? target : undefined;
  };

  const refuse = (socket: Duplex, description: string): void => {
    console.error(`proxy: refused ${description}`);
    socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
  };

  const tunnel = (req: IncomingMessage, clientSocket: Duplex, head: Buffer): void => {
    track(clientSocket);

    const target = resolveTarget(req.url, 443);
    if (!target) {
      refuse(clientSocket, `CONNECT ${req.url ?? ""}`);
      return;
    }

    let established = false;
    const upstream = connect({ host: target.hostname, port: target.port }, () => {
      established = true;
      clientSocket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length > 0) upstream.write(head);
      upstream.pipe(clientSocket);
      clientSocket.pipe(upstream);
    });
    track(upstream);

    upstream.once("error", (error) => {
      console.error(`proxy: CONNECT ${target.hostname}:${target.port} failed: ${error.message}`);
      if (!established) {
        clientSocket.end(
          "HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
        );
      } else {
        clientSocket.destroy();
      }
    });
    upstream.once("close", () => clientSocket.destroy());
    clientSocket.once("error", () => upstream.destroy());
    clientSocket.once("close", () => upstream.destroy());
  };

  const forwardHttp = (req: IncomingMessage, res: ServerResponse): void => {
    let url: URL;
    try {
      url = new URL(req.url ?? "");
    } catch {
      res.writeHead(400, { "content-length": "0" });
      res.end();
      return;
    }

    const target = url.protocol === "http:" ? resolveTarget(url.host, 80) : undefined;
    if (!target) {
      console.error(`proxy: refused ${req.method ?? "GET"} ${url.href}`);
      res.writeHead(403, { connection: "close", "content-length": "0" });
      res.end();
      return;
    }

    const headers: Record<string, string | string[]> = {};
    for (const [name, value] of Object.entries(req.headers)) {
      if (value === undefined) continue;
      const lower = name.toLowerCase();
      if (PROXY_ONLY_HEADERS.has(lower)) continue;
      headers[lower] = value;
    }
    headers["host"] = url.host;

    const upstream = createHttpRequest(
      {
        host: target.hostname,
        port: target.port,
        method: req.method,
        path: `${url.pathname}${url.search}`,
        headers,
      },
      (upstreamRes) => {
        res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
        upstreamRes.pipe(res);
      },
    );

    upstream.once("error", (error) => {
      console.error(`proxy: ${req.method ?? "GET"} ${url.href} failed: ${error.message}`);
      if (!res.headersSent) res.writeHead(502, { "content-length": "0" });
      res.end();
    });
    res.once("close", () => upstream.destroy());

    req.pipe(upstream);
  };

  const server = createServer();
  server.on("connection", track);
  server.on("request", forwardHttp);
  server.on("connect", tunnel);

  server.listen({ host: "127.0.0.1", port: 0 });
  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => {
      server.off("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      server.off("error", onError);
      resolve();
    };
    server.once("error", onError);
    server.once("listening", onListening);
  });

  const address = server.address();
  if (address === null || typeof address === "string") {
    server.close();
    throw new Error("allowlist proxy did not bind a TCP port");
  }

  const close = (): Promise<void> => {
    closing ??= (async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    })();
    return closing;
  };

  return {
    url: new URL(`http://127.0.0.1:${address.port}`),
    close,
  };
}
