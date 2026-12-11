import { requirePageRole } from "@/backend/auth/auth";
import { NAV_ROLES } from "@/frontend/config/navigation";

/** Solo los roles que ven este modulo (ver NAV_ROLES); el resto va a su inicio. */
export default async function Layout({ children }: LayoutProps<"/consorcios">) {
  await requirePageRole(...NAV_ROLES["/consorcios"]!);
  return children;
}
