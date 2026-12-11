import { isEmailAddress } from "@/backend/integrations/email";

/**
 * Validacion de los datos editables de un miembro del equipo.
 *
 * Vive aparte de `actions.ts` porque ese archivo es "use server" y solo puede
 * exportar funciones async: una funcion pura ahi no compila. Aca se puede
 * probar sin base de datos.
 */

export interface MemberProfile {
  fullName: string;
  email: string;
}

/**
 * Normaliza nombre y email tal como lo hace el alta (`createMemberAction`): el
 * email siempre en minuscula, porque es con lo que se busca al entrar y
 * "Ana@..." y "ana@..." tienen que ser la misma persona.
 */
export function parseMemberProfile(raw: {
  fullName?: string | null;
  email?: string | null;
}): { error: string } | MemberProfile {
  const fullName = (raw.fullName ?? "").trim();
  const email = (raw.email ?? "").trim().toLowerCase();

  if (fullName.length < 2) return { error: "Falta el nombre." };
  if (!isEmailAddress(email)) return { error: "El email no es valido." };

  return { fullName, email };
}
