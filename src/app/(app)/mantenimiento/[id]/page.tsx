import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { ageInDays, canEditRequest, getRequest } from "@/backend/services/properties/maintenance";
import { formatMoney, sumBy } from "@/shared/utils/money";
import { formatDate } from "@/shared/utils/dates";
import { maintenanceDisplay, priorityDisplay } from "@/frontend/utils/display";
import {
  COST_RESPONSIBILITY_LABELS,
  WORK_ORDER_STATUS_LABELS,
  type WorkOrderStatus,
} from "@/shared/domain/enums";
import {
  Alert,
  Badge,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Money,
  PageHeader,
  type Tone,
} from "@/frontend/components/ui";
import { RequestEditPanel, StatusPanel, WorkOrderForm, WorkOrderRow } from "./panels";

export const metadata: Metadata = { title: "Reclamo" };

const ORDER_TONES: Record<WorkOrderStatus, Tone> = {
  PENDING: "neutral",
  SCHEDULED: "info",
  IN_PROGRESS: "warn",
  DONE: "ok",
  INVOICED: "accent",
  PAID: "ok",
  CANCELLED: "neutral",
};

export default async function ReclamoPage({
  params,
}: PageProps<"/mantenimiento/[id]">) {
  const session = await requireStaff();
  const { id } = await params;

  const [request, vendors, units] = await Promise.all([
    getRequest(session.orgId, id),
    db.contact.findMany({
      where: { orgId: session.orgId, isVendor: true },
      select: { id: true, displayName: true },
      orderBy: { displayName: "asc" },
    }),
    // Para re-apuntar el reclamo a la unidad correcta.
    db.unit.findMany({
      where: { orgId: session.orgId, status: { not: "INACTIVE" } },
      select: { id: true, label: true, property: { select: { name: true } } },
      orderBy: [{ property: { name: "asc" } }, { label: "asc" }],
    }),
  ]);

  if (!request) notFound();

  const st = maintenanceDisplay(request.status);
  const pr = priorityDisplay(request.priority);

  const tenant = request.unit?.leases[0]?.parties[0]?.contact ?? null;
  const owners = request.unit?.ownerships ?? [];

  const spent = sumBy(request.workOrders, (w) => Number(w.actualCents ?? BigInt(0)));
  const quoted = sumBy(request.workOrders, (w) => Number(w.quotedCents ?? BigInt(0)));

  const ageDays = ageInDays(request.openedAt, request.resolvedAt);

  const unitOptions = units.map((u) => ({ id: u.id, label: `${u.property.name} · ${u.label}` }));
  // La unidad del reclamo puede estar desactivada y no figurar en la lista: sin
  // ella el select mostraria otra y guardar moveria el reclamo sin pedirlo.
  if (request.unitId && !unitOptions.some((u) => u.id === request.unitId)) {
    unitOptions.unshift({
      id: request.unitId,
      label: request.unit
        ? `${request.unit.property.name} · ${request.unit.label}`
        : "Unidad actual",
    });
  }

  // Ordenes que ya entraron en una liquidacion: no se pueden editar mas.
  const settledIds = new Set(
    (
      await db.settlementLine.findMany({
        where: {
          workOrderId: { in: request.workOrders.map((w) => w.id) },
          settlement: { status: { not: "VOID" } },
        },
        select: { workOrderId: true },
      })
    )
      .map((l) => l.workOrderId)
      .filter(Boolean) as string[],
  );

  return (
    <>
      <Link
        href="/mantenimiento"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        Mantenimiento
      </Link>

      <PageHeader
        title={request.title}
        subtitle={
          `${request.number} · abierto el ${formatDate(request.openedAt)}` +
          (ageDays !== null ? ` · ${ageDays} dias` : "")
        }
        action={
          <div className="flex items-center gap-2">
            <Badge tone={pr.tone}>{pr.label}</Badge>
            <Badge tone={st.tone}>{st.label}</Badge>
          </div>
        }
      />

      {request.priority === "EMERGENCY" && !request.resolvedAt ? (
        <div className="mb-6">
          <Alert tone="danger" title="Urgencia sin resolver">
            Este reclamo esta marcado como emergencia. Lleva {ageDays} dias
            abierto.
          </Alert>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="El reclamo" />
            <CardBody className="space-y-4">
              {request.description ? (
                <p className="text-sm whitespace-pre-wrap">{request.description}</p>
              ) : (
                <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                  Sin descripcion.
                </p>
              )}

              <dl
                className="grid grid-cols-2 gap-3 border-t pt-4 text-xs sm:grid-cols-3"
                style={{ borderColor: "var(--border)" }}
              >
                <Item
                  label="Unidad"
                  value={
                    request.unit
                      ? `${request.unit.property.name} ${request.unit.label}`
                      : (request.property?.name ?? "—")
                  }
                />
                <Item label="Inquilino" value={tenant?.displayName ?? "—"} />
                <Item
                  label="Propietario"
                  value={owners.map((o) => o.owner.displayName).join(", ") || "—"}
                />
                <Item
                  label="A cargo de"
                  value={
                    COST_RESPONSIBILITY_LABELS[
                      request.costResponsibility as keyof typeof COST_RESPONSIBILITY_LABELS
                    ] ?? request.costResponsibility
                  }
                />
                <Item label="Reportado por" value={request.reportedBy} />
                <Item
                  label="Resuelto"
                  value={request.resolvedAt ? formatDate(request.resolvedAt) : "—"}
                />
              </dl>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Ordenes de trabajo"
              subtitle={
                request.workOrders.length > 0
                  ? `${request.workOrders.length} · presupuestado ${formatMoney(quoted, { hideDecimals: true })}, gastado ${formatMoney(spent, { hideDecimals: true })}`
                  : "Todavia no se encargo nada"
              }
            />
            {request.workOrders.length === 0 ? (
              <EmptyState
                title="Sin ordenes de trabajo"
                description="Carga una desde el panel de la derecha para asignarle un proveedor."
              />
            ) : (
              <CardBody className="space-y-4">
                {request.workOrders.map((order) => (
                  <WorkOrderRow
                    key={order.id}
                    order={{
                      id: order.id,
                      number: order.number,
                      description: order.description,
                      status: order.status,
                      statusLabel:
                        WORK_ORDER_STATUS_LABELS[order.status as WorkOrderStatus] ??
                        order.status,
                      tone: ORDER_TONES[order.status as WorkOrderStatus] ?? "neutral",
                      vendorName: order.vendor?.displayName ?? null,
                      quoted: order.quotedCents
                        ? formatMoney(Number(order.quotedCents))
                        : null,
                      actual: order.actualCents
                        ? (Number(order.actualCents) / 100).toString()
                        : "",
                      actualLabel: order.actualCents
                        ? formatMoney(Number(order.actualCents))
                        : null,
                      chargeToOwner: order.chargeToOwner,
                      scheduledAt: order.scheduledAt
                        ? formatDate(order.scheduledAt)
                        : null,
                      completedAt: order.completedAt
                        ? formatDate(order.completedAt)
                        : null,
                      locked: settledIds.has(order.id),
                    }}
                  />
                ))}
              </CardBody>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <StatusPanel requestId={request.id} status={request.status} />

          <RequestEditPanel
            requestId={request.id}
            units={unitOptions}
            current={{
              title: request.title,
              description: request.description ?? "",
              unitId: request.unitId ?? "",
              priority: request.priority,
              costResponsibility: request.costResponsibility,
            }}
            editable={canEditRequest(request.status)}
            canRepoint={settledIds.size === 0}
          />

          <WorkOrderForm
            requestId={request.id}
            vendors={vendors}
            defaultChargeToOwner={request.costResponsibility === "OWNER"}
          />

          <Card>
            <CardHeader title="Costos" />
            <CardBody>
              <dl className="space-y-2 text-xs">
                <Row
                  label="Presupuestado"
                  value={formatMoney(quoted, { hideDecimals: true })}
                />
                <Row
                  label="Gastado"
                  value={formatMoney(spent, { hideDecimals: true })}
                />
                <Row
                  label="Se descuenta al propietario"
                  value={formatMoney(
                    sumBy(
                      request.workOrders.filter((w) => w.chargeToOwner),
                      (w) => Number(w.actualCents ?? BigInt(0)),
                    ),
                    { hideDecimals: true },
                  )}
                />
              </dl>
              <p
                className="mt-3 border-t pt-3 text-xs"
                style={{ borderColor: "var(--border)", color: "var(--text-subtle)" }}
              >
                Las ordenes terminadas y marcadas como del propietario se
                descuentan solas en su proxima liquidacion. Una vez descontadas
                no se pueden editar.
              </p>
            </CardBody>
          </Card>

          {tenant?.phone ? (
            <Card>
              <CardHeader title="Contacto del inquilino" />
              <CardBody>
                <p className="text-[13px] font-medium">{tenant.displayName}</p>
                <p className="tnum text-xs" style={{ color: "var(--text-muted)" }}>
                  {tenant.phone}
                </p>
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt style={{ color: "var(--text-subtle)" }}>{label}</dt>
      <dd className="mt-0.5 font-medium">{value}</dd>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt style={{ color: "var(--text-muted)" }}>{label}</dt>
      <dd>
        <Money className="font-medium">{value}</Money>
      </dd>
    </div>
  );
}
