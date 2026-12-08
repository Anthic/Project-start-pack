import { describe, it, expect } from "vitest";
import express from "express";
import request from "supertest";
import validateRequest from "../src/app/middlewares/validateRequest";
import { authValidation } from "../src/app/modules/Auth/auth.validation";
import { UserValidation } from "../src/app/modules/User/user.validation";

const makeApp = (schema: any) => {
  const app = express();
  app.use(express.json());
  app.post("/x", validateRequest(schema), (req, res) => res.json(req.body));
  app.use((err: any, _req: any, res: any, _next: any) => res.status(400).json({ message: err.message }));
  return app;
};

describe("H5: emails are canonical before they reach any controller", () => {
  it("login: trims and lower-cases the email, leaves the password alone", async () => {
    const res = await request(makeApp(authValidation.loginValidationSchema))
      .post("/x")
      .send({ email: "  Victim@Example.COM ", password: " Pa55 word " });
    expect(res.status).toBe(200);
    expect(res.body.email).toBe("victim@example.com");
    expect(res.body.password).toBe(" Pa55 word ");
  });

  it("verify-otp, forgot-password and reset-password normalise too", async () => {
    for (const [schema, extra] of [
      [authValidation.verifyOTPValidationSchema, { otp: "123456" }],
      [authValidation.forgetPasswordValidationSchema, {}],
      [authValidation.resetPasswordValidationSchema, { otp: "123456", password: "longenough1" }],
    ] as const) {
      const res = await request(makeApp(schema)).post("/x").send({ email: "A@B.Co", ...extra });
      expect(res.status).toBe(200);
      expect(res.body.email).toBe("a@b.co");
    }
  });

  it("register: normalises the email and drops fields the schema does not know (e.g. role)", async () => {
    const res = await request(makeApp(UserValidation.createUserValidationSchema)).post("/x").send({
      firstName: "V",
      email: "Victim@Example.com",
      password: "longenough1",
      privacyPolicyAccepted: true,
      role: "ADMIN",
    });
    expect(res.status).toBe(200);
    expect(res.body.email).toBe("victim@example.com");
    expect(res.body.role).toBeUndefined();
  });

  it("still rejects things that are not emails", async () => {
    const res = await request(makeApp(authValidation.forgetPasswordValidationSchema)).post("/x").send({ email: "not-an-email" });
    expect(res.status).toBe(400);
  });
});
