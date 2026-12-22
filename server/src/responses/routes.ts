import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { ApiError } from "../api-error.js";
import { getAuth } from "../auth/request-context.js";
import { requireAuth } from "../auth/require-auth.js";
import type { SessionStore } from "../auth/session.js";
import type { Env } from "../env.js";
import { malformedPathToNotFound, parseIdParam } from "../path-params.js";
import { parseBody } from "../validation.js";
import type { ResponsesService } from "./responses.service.js";

export interface ResponsesRouterDeps {
  service: ResponsesService;
  env: Env;
  store: SessionStore;
  now: () => Date;
}

/** The largest `skip` Postgres accepts is a 32-bit integer; `page` and `pageSize` must stay inside it. */
const MAX_SKIP = 2147483647;
const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

const queryInteger = (min: number, max: number) =>
  z
    .string()
    .regex(/^[0-9]{1,10}$/u)
    .transform(Number)
    .pipe(z.number().int().min(min).max(max));

const listQuerySchema = z
  .object({
    page: queryInteger(1, MAX_SKIP).optional(),
    pageSize: queryInteger(1, MAX_PAGE_SIZE).optional(),
  })
  .transform((query) => ({ page: query.page ?? 1, pageSize: query.pageSize ?? DEFAULT_PAGE_SIZE }))
  .refine(({ page, pageSize }) => (page - 1) * pageSize <= MAX_SKIP);

function assertNever(value: never): never {
  throw new Error(`unhandled responses result: ${JSON.stringify(value)}`);
}

// HTTP only. Mounted at `/api/forms`, after the forms router; every route needs a session.
export function createResponsesRouter(deps: ResponsesRouterDeps): Router {
  const { service, env, store, now } = deps;
  const router = Router();
  router.use(requireAuth(env, store, now));

  router.get("/:id/submissions", async (req: Request, res: Response) => {
    const id = parseIdParam(req.params["id"]);
    const query = parseBody(listQuerySchema, req.query);
    const result = await service.list(getAuth(res).user.id, id, query.page, query.pageSize);
    switch (result.kind) {
      case "found":
        res.status(200).json(result.page);
        return;
      case "not-found":
        throw new ApiError(404, "NOT_FOUND");
      default:
        return assertNever(result);
    }
  });

  router.get("/:id/submissions/export.csv", async (req: Request, res: Response) => {
    const id = parseIdParam(req.params["id"]);
    const result = await service.exportCsv(getAuth(res).user.id, id);
    switch (result.kind) {
      case "found":
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="${result.fileName}"`);
        res.setHeader("Content-Length", String(result.bytes));
        res.status(200);
        // The file is complete and within the cap by now; the chunks are already in memory, so writing
        // them one by one adds no second copy (unlike joining them into one buffer first).
        for (const chunk of result.chunks) {
          res.write(chunk);
        }
        res.end();
        return;
      case "too-large":
        throw new ApiError(413, "EXPORT_TOO_LARGE");
      case "not-found":
        throw new ApiError(404, "NOT_FOUND");
      default:
        return assertNever(result);
    }
  });

  router.use(malformedPathToNotFound);
  return router;
}
