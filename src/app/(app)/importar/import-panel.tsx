"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { AlertTriangle, CheckCircle2, Copy, Upload } from "lucide-react";
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Select,
  Table,
  Td,
  Th,
  Tr,
  cn,
} from "@/frontend/components/ui";
import { importCsvAction, type ImportState } from "@/backend/actions/importar";
import type { ImportKind } from "@/backend/services/system/import";

const KIND_LABELS: Record<ImportKind, string> = {
  CONTACTS: "Contactos (propietarios, inquilinos, garantes)",
  PROPERTIES: "Inmuebles",
  UNITS: "Unidades",
};

/**
 * Panel de importacion.
 *
 * Siempre simula primero: el boton dice "Simular" y solo despues de ver el
 * resultado aparece el de confirmar. Una importacion sobre una cartera real es
 * mucho mas cara de deshacer que de prevenir, y el operador rara vez sabe de
 * antemano si su Excel esta bien armado.
 */
export function ImportPanel({
  canImport,
  samples,
}: {
  canImport: boolean;
  samples: Record<ImportKind, string>;
}) {
  const [state, formAction] = useActionState<ImportState, FormData>(
    importCsvAction,
    {},
  );
  const [kind, setKind] = useState<ImportKind>("CONTACTS");
  const [copied, setCopied] = useState(false);

  const result = state.result;
  const wasDryRun = state.dryRun === true;
  const canConfirm = wasDryRun && result !== undefined && result.imported > 0;

  const copySample = async () => {
    try {
      await navigator.clipboard.writeText(samples[kind]);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // El navegador puede bloquear el portapapeles; no es critico.
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title="Subir archivo"
          subtitle="Primero se simula. Nada se guarda hasta que confirmes."
        />
        <CardBody className="space-y-4">
          {state.error ? <Alert tone="danger">{state.error}</Alert> : null}

          <form action={formAction} className="space-y-4">
            <fieldset disabled={!canImport} className="space-y-4">
              <Field label="Que vas a importar">
                <Select
                  name="kind"
                  value={kind}
                  onChange={(e) => setKind(e.target.value as ImportKind)}
                >
                  {(Object.keys(KIND_LABELS) as ImportKind[]).map((k) => (
                    <option key={k} value={k}>
                      {KIND_LABELS[k]}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field
                label="Archivo CSV"
                hint="Se detecta solo si usa punto y coma o coma"
              >
                <input
                  type="file"
                  name="file"
                  accept=".csv,text/csv"
                  required
                  className="block w-full rounded-lg border bg-[var(--surface)] px-3 py-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-[var(--surface-2)] file:px-3 file:py-1.5 file:text-xs file:font-medium"
                  style={{ borderColor: "var(--border-strong)" }}
                />
              </Field>

              <div className="flex flex-wrap gap-3">
                <SubmitButton label="Simular importacion" confirm={false} />
                <Button
                  type="button"
                  variant="secondary"
                  onClick={copySample}
                >
                  <Copy size={14} />
                  {copied ? "Copiado" : "Copiar CSV de ejemplo"}
                </Button>
              </div>
            </fieldset>
          </form>

          <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
            El CSV de ejemplo trae las columnas exactas y dos filas de muestra.
            Pegalo en Excel, reemplazá los datos y volvé a exportarlo.
          </p>
        </CardBody>
      </Card>

      {result ? (
        <Card>
          <CardHeader
            title={wasDryRun ? "Resultado de la simulacion" : "Importacion terminada"}
            subtitle={
              wasDryRun
                ? "Todavia no se guardo nada"
                : `${result.imported} registros guardados`
            }
            action={
              result.issues.length === 0 ? (
                <span
                  className="inline-flex items-center gap-1 text-xs font-medium"
                  style={{ color: "var(--ok)" }}
                >
                  <CheckCircle2 size={13} />
                  Sin problemas
                </span>
              ) : (
                <span
                  className="inline-flex items-center gap-1 text-xs font-medium"
                  style={{ color: "var(--warn)" }}
                >
                  <AlertTriangle size={13} />
                  {result.issues.length} filas con problemas
                </span>
              )
            }
          />
          <CardBody className="space-y-4">
            <div className="grid grid-cols-3 gap-3 text-center">
              <Metric label="Filas en el archivo" value={result.total} />
              <Metric
                label={wasDryRun ? "Se importarian" : "Importadas"}
                value={result.imported}
                tone="ok"
              />
              <Metric
                label="Omitidas"
                value={result.skipped}
                tone={result.skipped > 0 ? "warn" : undefined}
              />
            </div>

            {result.issues.length > 0 ? (
              <div>
                <p
                  className="mb-2 text-xs font-medium tracking-wide uppercase"
                  style={{ color: "var(--text-subtle)" }}
                >
                  Problemas encontrados
                </p>
                <ul className="space-y-1.5">
                  {result.issues.slice(0, 25).map((issue, i) => (
                    <li key={i} className="text-xs">
                      <span
                        className="tnum font-medium"
                        style={{ color: "var(--danger)" }}
                      >
                        Fila {issue.row}:
                      </span>{" "}
                      <span style={{ color: "var(--text-muted)" }}>
                        {issue.message}
                        {issue.value ? ` (${issue.value})` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
                {result.issues.length > 25 ? (
                  <p className="mt-2 text-xs" style={{ color: "var(--text-subtle)" }}>
                    y {result.issues.length - 25} mas.
                  </p>
                ) : null}
              </div>
            ) : null}

            {result.preview.length > 0 ? (
              <div>
                <p
                  className="mb-2 text-xs font-medium tracking-wide uppercase"
                  style={{ color: "var(--text-subtle)" }}
                >
                  Vista previa
                </p>
                <Table>
                  <thead>
                    <tr>
                      {Object.keys(result.preview[0]!).map((h) => (
                        <Th key={h}>{h}</Th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.preview.map((row, i) => (
                      <Tr key={i}>
                        {Object.values(row).map((v, j) => (
                          <Td key={j}>
                            <span className="text-xs">{v}</span>
                          </Td>
                        ))}
                      </Tr>
                    ))}
                  </tbody>
                </Table>
              </div>
            ) : null}

            {canConfirm ? (
              <form action={formAction} className="border-t pt-4">
                <input type="hidden" name="kind" value={state.kind ?? kind} />
                <input type="hidden" name="confirm" value="true" />

                <Alert tone="warn" title="Confirmar la importacion">
                  Se van a guardar {result.imported} registros. Los que ya
                  existan se actualizan con los datos del archivo.
                </Alert>

                <div className="mt-3">
                  <Field
                    label="Volve a elegir el archivo"
                    hint="Por seguridad, el navegador no lo conserva entre envios"
                  >
                    <input
                      type="file"
                      name="file"
                      accept=".csv,text/csv"
                      required
                      className="block w-full rounded-lg border bg-[var(--surface)] px-3 py-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-[var(--surface-2)] file:px-3 file:py-1.5 file:text-xs file:font-medium"
                      style={{ borderColor: "var(--border-strong)" }}
                    />
                  </Field>
                </div>

                <div className="mt-3">
                  <SubmitButton label="Confirmar e importar" confirm />
                </div>
              </form>
            ) : null}
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}

function Metric({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: "ok" | "warn";
}) {
  return (
    <div
      className="rounded-lg px-3 py-2.5"
      style={{ background: "var(--surface-2)" }}
    >
      <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
        {label}
      </p>
      <p
        className={cn("tnum mt-0.5 text-xl font-semibold")}
        style={{
          color:
            tone === "ok"
              ? "var(--ok)"
              : tone === "warn"
                ? "var(--warn)"
                : undefined,
        }}
      >
        {value}
      </p>
    </div>
  );
}

function SubmitButton({
  label,
  confirm,
}: {
  label: string;
  confirm: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      variant={confirm ? "primary" : "secondary"}
      disabled={pending}
    >
      <Upload size={14} />
      {pending ? "Procesando..." : label}
    </Button>
  );
}
