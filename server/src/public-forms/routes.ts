import { Router, type Request, type Response } from "express";
import { ApiError } from "../api-error.js";
import { jsonParser } from "../json-body.js";
import { PUBLIC_BODY_LIMIT_BYTES } from "../limits.js";
import { malformedPathToNotFound, parseSlugParam } from "../path-params.js";
import { parseBody } from "../validation.js";
import type { PublicFormsService } from "./public-forms.service.js";
import { createPublicRateLimiters, type PublicRateLimitOptions } from "./rate-limits.js";
import { submissionSchema } from "./schemas.js";

export interface PublicFormsRouterDeps {
  service: PublicFormsService;
  rateLimits: PublicRateLimitOptions;
}

function assertNever(value: never): never {
  throw new Error(`unhandled public forms result: ${JSON.stringify(value)}`);
}

// HTTP only. No authentication. The limiters come before the body parser, so a flood is refused
// without reading or parsing its bodies.
export function createPublicFormsRouter(deps: PublicFormsRouterDeps): Router {
  const { service } = deps;
  const limiters = createPublicRateLimiters(deps.rateLimits);
  const router = Router();
  const parseJson = jsonParser(PUBLIC_BODY_LIMIT_BYTES);

  router.get("/:slug", limiters.get, async (req: Request, res: Response) => {
    const result = await service.get(parseSlugParam(req.params["slug"]));
    if (result.kind === "not-found") {
      throw new ApiError(404, "NOT_FOUND");
    }
    res.status(200).json({ form: result.form });
  });

  router.post("/:slug/submissions", limiters.post, parseJson, async (req: Request, res: Response) => {
    const slug = parseSlugParam(req.params["slug"]);
    const input = parseBody(submissionSchema, req.body);
    const result = await service.submit(slug, input.answers);
    switch (result.kind) {
      case "created":
        res.status(201).json({ thankYouMessage: result.thankYouMessage });
        return;
      case "invalid":
        throw ApiError.validation(result.issues);
      case "not-found":
        throw new ApiError(404, "NOT_FOUND");
      default:
        return assertNever(result);
    }
  });

  router.use(malformedPathToNotFound);
  return router;
}
