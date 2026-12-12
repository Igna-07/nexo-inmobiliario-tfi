export const money = (cents: number) =>
  new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" }).format(cents / 100);
export const date = (iso: string) => new Date(iso).toLocaleDateString("es-AR");
export const period = (y: number, m: number) => `${String(m).padStart(2, "0")}/${y}`;

/**
 * Primer nombre para saludar al inquilino.
 * Los contactos se guardan como "Apellido, Nombre"; si no hay coma
 * (por ejemplo, una empresa), se usa la primera palabra.
 */
export const firstName = (displayName: string) => {
  const [before, after] = displayName.split(",");
  return (after ?? before).trim().split(" ")[0];
};
