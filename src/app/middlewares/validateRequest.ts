import { NextFunction, Request, Response } from "express";
import { AnyZodObject, ZodEffects } from "zod";

const validateRequest =
  (schema: AnyZodObject | ZodEffects<AnyZodObject>) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = await schema.parseAsync({
        body: req.body,
        query: req.query,
        params: req.params,
        cookies: req.cookies,
      });
      // Hand the controller the VALIDATED body (trimmed / lower-cased emails, unknown fields dropped),
      // not the raw one. Before this, the schema was only a gate and its output was thrown away.
      if (parsed && typeof parsed === "object" && "body" in parsed) {
        req.body = (parsed as { body: unknown }).body;
      }
      return next();
    } catch (error) {
      next(error);
    }
  };

export default validateRequest;
