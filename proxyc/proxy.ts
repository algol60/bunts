// Minimal authenticated HTTP CONNECT proxy written with Bun's raw TCP sockets.
//
// It accepts `CONNECT host:port` requests, checks for the expected
// `Proxy-Authorization: Basic ...` credentials and then blindly tunnels bytes
// between the client and the upstream host. Plain (non-CONNECT) requests are
// rejected, so it is only useful as an HTTPS proxy.
//
// Usage: bun run proxy.ts
//   PORT=8000 PROXY_USER=uu1 PROXY_PASS=pp1 bun run proxy.ts

import { connect } from "node:net";

const PORT = Number(process.env.PORT ?? 8088);
const USERNAME = process.env.PROXY_USER ?? "uu1";
const PASSWORD = process.env.PROXY_PASS ?? "pp1";

const EXPECTED_AUTH =
  "Basic " + Buffer.from(`${USERNAME}:${PASSWORD}`).toString("base64");

type Connection = {
  buffer: Buffer;
  upstream?: ReturnType<typeof connect>;
};

const connections = new Map<object, Connection>();

function respond(socket: any, status: string, extraHeaders = ""): void {
  socket.write(
    `${status}\r\n${extraHeaders}Content-Length: 0\r\nConnection: close\r\n\r\n`,
  );
  socket.end();
}

Bun.listen({
  hostname: "0.0.0.0",
  port: PORT,
  socket: {
    data(socket, chunk) {
      console.log(`-- ${JSON.stringify(socket.remoteAddress)}`)
      let conn = connections.get(socket);
      if (!conn) {
        conn = { buffer: Buffer.alloc(0) };
        connections.set(socket, conn);
      }

      // Once the tunnel is established, just relay bytes.
      if (conn.upstream) {
        conn.upstream.write(chunk);
        return;
      }

      // Accumulate until the full request head has arrived.
      conn.buffer = Buffer.concat([conn.buffer, Buffer.from(chunk)]);
      const headEnd = conn.buffer.indexOf("\r\n\r\n");
      if (headEnd === -1) return;

      const head = conn.buffer.subarray(0, headEnd).toString("latin1");
      const rest = conn.buffer.subarray(headEnd + 4);
      const [requestLine, ...headerLines] = head.split("\r\n");
      const [method, target] = requestLine.split(" ");

      const headers = new Map<string, string>();
      for (const line of headerLines) {
        const colon = line.indexOf(":");
        if (colon === -1) continue;
        headers.set(
          line.slice(0, colon).trim().toLowerCase(),
          line.slice(colon + 1).trim(),
        );
      }

      const auth = headers.get("proxy-authorization");
      console.log(`[proxy] ${method} ${target} proxy-authorization=${auth ?? "<none>"}`);

      if (auth !== EXPECTED_AUTH) {
        console.log("[proxy] rejected: bad or missing Proxy-Authorization");
        respond(
          socket,
          "HTTP/1.1 407 Proxy Authentication Required",
          'Proxy-Authenticate: Basic realm="proxy"\r\n',
        );
        return;
      }

      if (method !== "CONNECT") {
        respond(socket, "HTTP/1.1 405 Method Not Allowed");
        return;
      }

      const hostPort = target ?? "";
      const separator = hostPort.lastIndexOf(":");
      const host = hostPort.slice(0, separator);
      const port = Number(hostPort.slice(separator + 1));
      if (!host || !Number.isInteger(port)) {
        respond(socket, "HTTP/1.1 400 Bad Request");
        return;
      }

      const upstream = connect(port, host, () => {
        console.log(`[proxy] tunneling to ${host}:${port}`);
        socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (rest.length > 0) upstream.write(rest);
        conn!.upstream = upstream;
      });

      upstream.on("data", (data) => socket.write(data));
      upstream.on("end", () => socket.end());
      upstream.on("error", (error) => {
        console.log(`[proxy] upstream error: ${error.message}`);
        socket.end();
      });
    },

    close(socket) {
      connections.get(socket)?.upstream?.destroy();
      connections.delete(socket);
    },
  },
});

console.log(`[proxy] listening on http://0.0.0.0:${PORT}`);
