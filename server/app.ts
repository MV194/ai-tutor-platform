import express from "express";
import { api } from "./api.js";

// No port listener or Vite imports: reusable by local Node and Vercel Functions.
export function createApp() {
  const app = express();
  if (process.env.VERCEL) app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "same-origin");
    next();
  });
  app.use(
    "/api",
    (_req, res, next) => {
      res.setHeader("Cache-Control", "no-store");
      next();
    },
    api,
  );
  return app;
}
