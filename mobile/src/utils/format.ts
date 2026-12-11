export const money = (cents: number) =>
  new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" }).format(cents / 100);
export const date = (iso: string) => new Date(iso).toLocaleDateString("es-AR");
export const period = (y: number, m: number) => `${String(m).padStart(2, "0")}/${y}`;
