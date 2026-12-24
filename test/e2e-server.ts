import app from "./local-app";

const port = Number(process.env.PORT) || 3000;

// Every request gets its own client address: the browser suite saves more
// pastes per minute than the real per-IP limit allows.
let client = 0;
const server = Bun.serve({
  fetch(request) {
    const headers = new Headers(request.headers);
    headers.set("cf-connecting-ip", `dev-${client++}`);
    return app.fetch(new Request(request, { headers }));
  },
  port,
});

console.log(`px0 dev server running on http://localhost:${server.port}`);
