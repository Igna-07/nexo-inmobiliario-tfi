import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/auth";

export default async function RootPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  redirect(
    session.role === "TENANT" || session.role === "LANDLORD"
      ? "/portal"
      : "/tablero",
  );
}
