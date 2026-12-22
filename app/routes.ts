import { index, route, type RouteConfig } from "@react-router/dev/routes"
export default [route("admin/*", "admin.tsx"), index("home.tsx")] satisfies RouteConfig
