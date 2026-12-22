import { Router, type Request, type Response } from "express";
import { ApiError } from "../api-error.js";
import type { Env } from "../env.js";
import { getAuth } from "../auth/request-context.js";
import { requireAuth } from "../auth/require-auth.js";
import type { SessionStore } from "../auth/session.js";
import { jsonParser } from "../json-body.js";
import { FORMS_BODY_LIMIT_BYTES } from "../limits.js";
import { malformedPathToNotFound, parseIdParam } from "../path-params.js";
import { parseBody } from "../validation.js";
import type { FormsService } from "./forms.service.js";
import { createFormSchema, updateFormSchema } from "./schemas.js";
import type { FormRecord } from "./types.js";

export interface FormsRouterDeps {
  service: FormsService;
  env: Env;
  store: SessionStore;
  now: () => Date;
}

function assertNever(value: never): never {
  throw new Error(`unhandled forms result: ${JSON.stringify(value)}`);
}

function formBody(form: FormRecord): { form: FormRecord } {
  return { form };
}

// HTTP only: validate input, call the use case, turn its result into a response or an `ApiError`.
export function createFormsRouter(deps: FormsRouterDeps): Router {
  const { service, env, store, now } = deps;
  const router = Router();
  const parseJson = jsonParser(FORMS_BODY_LIMIT_BYTES);
  router.use(requireAuth(env, store, now));

  const userIdOf = (res: Response): string => getAuth(res).user.id;
  const idOf = (req: Request): string => parseIdParam(req.params["id"]);

  router.get("/", async (_req: Request, res: Response) => {
    const forms = await service.list(userIdOf(res));
    res.status(200).json({ forms });
  });

  router.post("/", parseJson, async (req: Request, res: Response) => {
    // A request without a body is a blank form (SPEC and plan P8); an optional title is plan P18.
    const input = parseBody(createFormSchema, req.body ?? {});
    const result = await service.create(userIdOf(res), input.title);
    switch (result.kind) {
      case "created":
        res.status(201).json(formBody(result.form));
        return;
      case "slug-exhausted":
        throw new ApiError(500, "INTERNAL_ERROR");
      default:
        return assertNever(result);
    }
  });

  router.get("/:id", async (req: Request, res: Response) => {
    const form = await service.get(userIdOf(res), idOf(req));
    if (form === null) {
      throw new ApiError(404, "NOT_FOUND");
    }
    res.status(200).json(formBody(form));
  });

  router.put("/:id", parseJson, async (req: Request, res: Response) => {
    const id = idOf(req);
    const input = parseBody(updateFormSchema, req.body);
    const result = await service.update(userIdOf(res), id, input);
    switch (result.kind) {
      case "updated":
        res.status(200).json(formBody(result.form));
        return;
      case "not-found":
        throw new ApiError(404, "NOT_FOUND");
      case "canonical-protected":
        throw new ApiError(403, "CANONICAL_FORM_PROTECTED");
      case "conflict":
        throw new ApiError(409, "FORM_CONFLICT");
      case "invalid":
        throw ApiError.validation(result.issues);
      default:
        return assertNever(result);
    }
  });

  router.post("/:id/duplicate", async (req: Request, res: Response) => {
    const result = await service.duplicate(userIdOf(res), idOf(req));
    switch (result.kind) {
      case "created":
        res.status(201).json(formBody(result.form));
        return;
      case "not-found":
        throw new ApiError(404, "NOT_FOUND");
      case "slug-exhausted":
        throw new ApiError(500, "INTERNAL_ERROR");
      default:
        return assertNever(result);
    }
  });

  router.delete("/:id", async (req: Request, res: Response) => {
    const result = await service.remove(userIdOf(res), idOf(req));
    switch (result.kind) {
      case "deleted":
        res.status(204).end();
        return;
      case "not-found":
        throw new ApiError(404, "NOT_FOUND");
      case "canonical-protected":
        throw new ApiError(403, "CANONICAL_FORM_PROTECTED");
      default:
        return assertNever(result);
    }
  });

  router.use(malformedPathToNotFound);
  return router;
}
