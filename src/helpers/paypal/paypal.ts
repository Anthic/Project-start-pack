import {
  Client,
  Environment,
  LogLevel,
  OrdersController,
} from "@paypal/paypal-server-sdk";
import config from "../../config";

const clientId = process.env.PAYPAL_CLIENT_ID || config.paypal.client_id || "";
const clientSecret =
  process.env.PAYPAL_CLIENT_SECRET || config.paypal.client_secret || "";
const mode = (process.env.PAYPAL_MODE || config.paypal.mode || "sandbox").toLowerCase();

const environment =
  mode === "live" || mode === "production"
    ? Environment.Production
    : Environment.Sandbox;

export const paypalClient = new Client({
  clientCredentialsAuthCredentials: {
    oAuthClientId: clientId,
    oAuthClientSecret: clientSecret,
  },
  environment,
  logging: {
    logLevel: LogLevel.Info,
    logRequest: { logBody: false },
    logResponse: { logHeaders: false },
  },
});

export const paypalOrdersController = new OrdersController(paypalClient);