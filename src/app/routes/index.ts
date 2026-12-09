import { UserRole } from "@prisma/client";
import auth from "../middlewares/auth";
import { latencyReport } from "../../utils/latency";
import { AlertRoutes } from "../modules/Alert/alert.routes";
import express from "express";

import { AuthRoutes } from "../modules/Auth/auth.routes";
import { CategoryRoutes } from "../modules/Category/category.routes";
import { CatalogItemRoutes } from "../modules/CatalogItem/catalogItem.routes";
import { OrderRoutes } from "../modules/Order/order.routes";
import { EventRoutes } from "../modules/Event/event.routes";
import { BlogRoutes } from "../modules/Blog/blog.routes";
import { FreeGiftRoutes } from "../modules/FreeGift/freeGift.routes";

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
  {
    path: "/blog",
    route: BlogRoutes,
  },
  {
    path: "/alerts",
    route: AlertRoutes,
  },
  {
    path: "/free-gift",
    route: FreeGiftRoutes,
  },
];

// p50 / p95 / p99 of each route since the server started.
router.get("/metrics/latency", auth(UserRole.ADMIN), (_req, res) => {
  res.json({ success: true, data: latencyReport() });
});

moduleRoutes.forEach((route) => router.use(route.path, route.route));

export default router;
