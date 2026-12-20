import { createApp } from "./app.mjs";
const app = createApp();
const port = Number(process.env.PORT || 8080);
const host = process.env.HOST || (process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1");
const server = app.listen(port, host, (error) => {
  if (error) {
    console.error("Wishlist failed to start:", error.message);
    app.locals.db.close();
    process.exitCode = 1;
    return;
  }
  console.log("Wishlist listening on port " + port);
});
function close() {
  server.close(() => {
    app.locals.db.close();
    process.exit(0);
  });
}
process.on("SIGTERM", close);
process.on("SIGINT", close);
