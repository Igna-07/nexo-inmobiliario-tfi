import { requirePageRole } from "@/lib/auth";
import { NAV_ROLES } from "@/lib/navigation";

/** Solo los roles que ven este modulo (ver NAV_ROLES); el resto va a su inicio. */
export default async function Layout({ children }: LayoutProps<"/contabilidad">) {
  await requirePageRole(...NAV_ROLES["/contabilidad"]!);
  return children;
}
