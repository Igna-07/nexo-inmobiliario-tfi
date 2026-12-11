import { Card, CardBody, CardHeader } from "@/frontend/components/ui";

/** Esqueleto del portal del inquilino: misma silueta que la pantalla real. */
export default function LoadingInquilino() {
  return (
    <>
      <div className="mb-7">
        <Bar className="h-9 w-56" />
        <Bar className="mt-3 h-4 w-40" />
      </div>

      <div className="space-y-6">
        <Card>
          <CardBody className="flex flex-col items-center py-8">
            <Bar className="h-3 w-24" />
            <Bar className="mt-4 h-12 w-48" />
            <Bar className="mt-4 h-4 w-56" />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Como se compone" subtitle="Cargando..." />
          <ul className="divide-y px-5" style={{ borderColor: "var(--border)" }}>
            {[0, 1, 2].map((i) => (
              <li key={i} className="flex items-center justify-between gap-3 py-4">
                <div className="w-full max-w-[14rem]">
                  <Bar className="h-4 w-full" />
                  <Bar className="mt-2 h-3 w-24" />
                </div>
                <Bar className="h-4 w-20" />
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}

function Bar({ className }: { className: string }) {
  return (
    <div
      className={`animate-pulse rounded-md ${className}`}
      style={{ background: "var(--surface-2)" }}
      aria-hidden
    />
  );
}
