import express from "express";

import { AuthRoutes } from "../modules/Auth/auth.routes";
import { CategoryRoutes } from "../modules/Category/category.routes";
import { CatalogItemRoutes } from "../modules/CatalogItem/catalogItem.routes";
import { OrderRoutes } from "../modules/Order/order.routes";
import { EventRoutes } from "../modules/Event/event.routes";

const router = express.Router();

const moduleRoutes = [
  {
    path: "/auth",
    route: AuthRoutes,
  },
  // "/test" (unauthenticated demo CRUD) is not mounted. The Test module files are left in
  // place only as a sample and must not be exposed.
  {
    path: "/categories",
    route: CategoryRoutes,
  },
  {
    path: "/catalog-items",
    route: CatalogItemRoutes,
  },
  {
    path: "/orders",
    route: OrderRoutes,
  },
  {
    path: "/events",
    route: EventRoutes,
  },
  // "/downloads/:token" is switched off on purpose: receipts no longer carry download
  // links, the client emails them to the buyer by hand. The Download module is kept
  // so the route can be mounted again if automatic delivery is wanted later.
];

moduleRoutes.forEach((route) => router.use(route.path, route.route));

export default router;
