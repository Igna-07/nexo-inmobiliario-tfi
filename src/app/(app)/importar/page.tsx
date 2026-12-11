import type { Metadata } from "next";
import { requireStaff } from "@/backend/auth/auth";
import { IMPORT_COLUMNS, sampleCsv } from "@/backend/services/system/import";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  PageHeader,
} from "@/frontend/components/ui";
import { ImportPanel } from "./import-panel";

export const metadata: Metadata = { title: "Importar" };

/**
 * Carga masiva desde CSV.
 *
 * Es lo que permite que una inmobiliaria con 400 contratos migre desde su
 * sistema anterior sin tipear todo de nuevo. Sin esto, el producto solo sirve
 * para carteras nuevas, que son la minoria.
 */
export default async function ImportarPage() {
  const session = await requireStaff();
  const canImport = session.role === "ADMIN" || session.role === "MANAGER";

  // Los ejemplos se generan en el servidor y bajan como texto: asi el operador
  // ve exactamente que columnas espera el sistema antes de armar su archivo.
  const samples = {
    CONTACTS: sampleCsv("CONTACTS"),
    PROPERTIES: sampleCsv("PROPERTIES"),
    UNITS: sampleCsv("UNITS"),
  };

  return (
    <>
      <PageHeader
        title="Importar"
        subtitle="Migrar contactos, inmuebles y unidades desde otro sistema"
      />

      {!canImport ? (
        <div className="mb-6">
          <Alert tone="warn" title="Solo lectura">
            Importar requiere rol Administrador o Gerente: una carga mal hecha
            puede pisar cientos de fichas.
          </Alert>
        </div>
      ) : null}

      <div className="mb-6">
        <Alert tone="info" title="El orden importa">
          Importá primero los <strong>contactos</strong>, después los{" "}
          <strong>inmuebles</strong> y al final las <strong>unidades</strong>.
          Las unidades se vinculan al inmueble por su nombre y al propietario por
          su documento, así que esos tienen que existir antes.
        </Alert>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <ImportPanel canImport={canImport} samples={samples} />
        </div>

        <div className="space-y-6">
          {(Object.keys(IMPORT_COLUMNS) as (keyof typeof IMPORT_COLUMNS)[]).map(
            (kind) => (
              <Card key={kind}>
                <CardHeader
                  title={
                    kind === "CONTACTS"
                      ? "Columnas de contactos"
                      : kind === "PROPERTIES"
                        ? "Columnas de inmuebles"
                        : "Columnas de unidades"
                  }
                  subtitle="Se aceptan varios nombres para cada una"
                />
                <CardBody>
                  <ul className="space-y-2 text-xs">
                    {IMPORT_COLUMNS[kind].map((c) => (
                      <li key={c.key}>
                        <span className="font-medium">
                          {c.label}
                          {c.required ? (
                            <span style={{ color: "var(--danger)" }}> *</span>
                          ) : null}
                        </span>
                        <p
                          className="tnum"
                          style={{ color: "var(--text-subtle)" }}
                        >
                          {c.aliases.join(" · ")}
                        </p>
                      </li>
                    ))}
                  </ul>
                </CardBody>
              </Card>
            ),
          )}

          <Card>
            <CardHeader title="Sobre el archivo" />
            <CardBody>
              <ul
                className="space-y-2 text-xs"
                style={{ color: "var(--text-muted)" }}
              >
                <li>
                  El separador se detecta solo: funciona con punto y coma (lo que
                  exporta Excel en Argentina) y con coma.
                </li>
                <li>
                  Los importes se aceptan como 350.000 o 350000,50. El sistema
                  entiende el formato local.
                </li>
                <li>
                  Volver a importar el mismo archivo <strong>actualiza</strong>{" "}
                  en vez de duplicar: los contactos se identifican por documento
                  y las unidades por inmueble más etiqueta.
                </li>
                <li>
                  Una fila con error no corta el lote: se informa con su número
                  de fila y el resto entra.
                </li>
                <li>Máximo 5 MB por archivo.</li>
              </ul>
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
