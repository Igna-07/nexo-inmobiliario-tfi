import "dotenv/config";
import { suggestPrice, type Comparable } from "@/backend/services/sales/pricing";

/**
 * Sugerencia de precio: mediana por m2 del grupo mas parecido que tenga al
 * menos tres comparables, y nada si no alcanza.
 */
let pass = 0;
let fail = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`  ${ok ? "OK  " : "FALLA"} ${name}${ok ? "" : `  esperado ${JSON.stringify(expected)}, dio ${JSON.stringify(actual)}`}`);
  if (ok) pass++;
  else fail++;
}
const comp = (label: string, price: number, area: number, neighborhood: string, kind = "APARTMENT"): Comparable => ({
  label,
  source: "LISTING",
  priceCents: price * 100,
  areaM2: area,
  neighborhood,
  kind,
});
const target = { areaM2: 50, neighborhood: "Belgrano", kind: "APARTMENT", currency: "ARS" };

console.log("\nSugerencia de precio:");
{
  // Belgrano: 10.000, 11.000 y 12.000 por m2; un outlier de 100.000 en Palermo.
  const r = suggestPrice(target, [
    comp("a", 500_000, 50, "Belgrano"),
    comp("b", 550_000, 50, "Belgrano"),
    comp("c", 600_000, 50, "Belgrano"),
    comp("d", 5_000_000, 50, "Palermo"),
  ]);
  check("usa el mismo barrio y tipo", r?.basis, "BARRIO_Y_TIPO");
  check("mediana por m2 x superficie", r?.suggestedCents, 550_000_00);
  check("el aviso de otro barrio no entra", r?.used.length, 3);
  check("rango entre cuartiles", [r?.lowCents, r?.highCents], [525_000_00, 575_000_00]);
}
{
  const r = suggestPrice(target, [
    comp("a", 500_000, 50, "Palermo"),
    comp("b", 550_000, 50, "Nunez"),
    comp("c", 600_000, 50, "Recoleta"),
  ]);
  check("sin tres en el barrio, amplia al tipo", r?.basis, "TIPO");
}
check(
  "con menos de tres comparables no sugiere",
  suggestPrice(target, [comp("a", 500_000, 50, "Belgrano"), comp("b", 550_000, 50, "Belgrano")]),
  null,
);
check("sin superficie no sugiere", suggestPrice({ ...target, areaM2: 0 }, [comp("a", 1, 1, "x")]), null);
{
  const r = suggestPrice({ ...target, currency: "USD", areaM2: 85 }, [
    comp("a", 150_000, 80, "x"),
    comp("b", 180_000, 90, "x"),
    comp("c", 200_000, 100, "x"),
  ]);
  check("en dolares redondea a centenas", (r!.suggestedCents / 100) % 100, 0);
}

console.log(`\n${pass} pasaron, ${fail} fallaron.`);
process.exit(fail === 0 ? 0 : 1);
