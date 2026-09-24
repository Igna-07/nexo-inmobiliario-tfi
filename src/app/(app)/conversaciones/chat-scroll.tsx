"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Contenedor con scroll propio que se va al final solo.
 *
 * `count` es la cantidad de mensajes: al montar y cada vez que crece, se
 * desplaza al fondo. No lee el DOM de los mensajes, solo el numero, asi que
 * no le importa que los mensajes vengan del server (children puede ser
 * contenido renderizado en un componente de servidor).
 */
export function ChatScroll({
  count,
  className,
  children,
}: {
  count: number;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [count]);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
