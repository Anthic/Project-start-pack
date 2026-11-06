import express from "express";

import { AuthRoutes } from "../modules/Auth/auth.routes";
import { UserRoutes } from "../modules/User/user.routes";
import { TestRoutes } from "../modules/Test/test.route";
import { CategoryRoutes } from "../modules/Category/category.routes";
import { CatalogItemRoutes } from "../modules/CatalogItem/catalogItem.routes";
import { OrderRoutes } from "../modules/Order/order.routes";
import { DownloadRoutes } from "../modules/Download/download.routes";

const router = express.Router();

const moduleRoutes = [
  {
    path: "/auth",
    route: AuthRoutes,
  },
  {
    path: "/user",
    route: UserRoutes,
  },
  {
    path: "/test",
    route: TestRoutes,
  },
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
    path: "/downloads",
    route: DownloadRoutes,
  },
];

moduleRoutes.forEach((route) => router.use(route.path, route.route));

export default router;
