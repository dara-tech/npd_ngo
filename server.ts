import { createServer } from "http";
import { parse } from "url";
import next from "next";
import { Server as SocketIOServer } from "socket.io";

const dev = process.env.NODE_ENV !== "production";
const hostname = process.env.HOSTNAME || "localhost";
const port = parseInt(process.env.PORT || "3000", 10);

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

app.prepare().then(() => {
  const httpServer = createServer((req, res) => {
    const parsedUrl = parse(req.url || "", true);
    handle(req, res, parsedUrl);
  });

  const io = new SocketIOServer(httpServer, {
    path: "/api/socketio",
    addTrailingSlash: false,
    cors: { origin: "*" },
  });

  (globalThis as any).__io = io;

  io.on("connection", (socket) => {
    socket.on("queue:join", (room: unknown) => {
      if (typeof room !== "string") return;
      if (!/^queue:[^:]+:[^:]+$/.test(room)) return;
      socket.join(room);
    });

    socket.on("queue:leave", (room: unknown) => {
      if (typeof room !== "string") return;
      socket.leave(room);
    });
  });

  httpServer.listen(port, () => {
    console.log(`> Ready on http://${hostname}:${port} (Socket.IO enabled)`);
  });
});
