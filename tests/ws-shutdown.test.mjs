import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import net from "node:net";
import test from "node:test";
import "../scripts/mellon-ws-bridge.cjs";

test("HTTP shutdown drains an open Mellon RPC socket before process exit", { timeout: 5000 }, async () => {
  const server = http.createServer();
  server.on("upgrade", () => assert.fail("RPC upgrade was not intercepted"));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const client = net.connect(server.address().port, "127.0.0.1");
  try {
    const upgraded = new Promise(resolve => {
      globalThis.__mellon_ws_upgrade_handler__ = (_req, socket) => resolve(socket);
    });
    client.write("GET /api/ws HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n");
    const socket = await upgraded;
    const closed = once(server, "close");
    assert.equal(server.close(), server);
    assert.equal(socket.destroyed, true);
    await closed;
  } finally {
    client.destroy();
    if (server.listening) server.close();
    delete globalThis.__mellon_ws_upgrade_handler__;
  }
});
