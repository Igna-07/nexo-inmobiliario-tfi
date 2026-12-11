/**
 * Mapa de navegacion del panel interno.
 *
 * Cubre los doce modulos del producto. Los que todavia no tienen pantalla
 * quedan marcados con `phase`, para que la barra lateral muestre el alcance
 * completo del sistema y sea honesta sobre que esta construido y que no.
 * Ver docs/ROADMAP.md.
 */

import { FINANCE_ROLES, SALES_ROLES, type UserRole } from "@/shared/domain/enums";

export interface NavItem {
  label: string;
  href: string;
  /** Nombre del icono de lucide-react. */
  icon: string;
  /** Fase del roadmap en la que se implementa. 1 = ya disponible. */
  phase: number;
  description?: string;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Inicio",
    items: [
      {
        label: "Tablero",
        href: "/tablero",
        icon: "LayoutDashboard",
        phase: 1,
        description: "Estado de la inmobiliaria de un vistazo",
      },
      {
        label: "Agenda",
        href: "/agenda",
        icon: "CalendarDays",
        phase: 1,
        description: "Visitas, llamadas y tareas pendientes",
      },
    ],
  },
  {
    label: "Comercial",
    items: [
      {
        label: "Publicaciones",
        href: "/publicaciones",
        icon: "Megaphone",
        phase: 1,
        description: "Propiedades en venta y alquiler",
      },
      {
        label: "Prospectos",
        href: "/prospectos",
        icon: "Target",
        phase: 1,
        description: "Interesados, busquedas y embudo",
      },
      {
        label: "Operaciones",
        href: "/operaciones",
        icon: "Handshake",
        phase: 1,
        description: "Reservas, boletos, escrituras y comisiones",
      },
      {
        label: "Equipo",
        href: "/equipo",
        icon: "Trophy",
        phase: 1,
        description: "Vendedores, closers, ranking y comisiones",
      },
    ],
  },
  {
    label: "Administracion",
    items: [
      {
        label: "Inquilinos",
        href: "/inquilinos",
        icon: "Users",
        phase: 1,
        description: "Quien vive en cada departamento",
      },
      {
        label: "Contratos",
        href: "/contratos",
        icon: "FileSignature",
        phase: 1,
        description: "Locaciones, ajustes y vencimientos",
      },
      {
        label: "Cobranzas",
        href: "/cobranzas",
        icon: "Wallet",
        phase: 1,
        description: "Cuotas, recibos e imputaciones",
      },
      {
        label: "Liquidaciones",
        href: "/liquidaciones",
        icon: "Receipt",
        phase: 1,
        description: "Rendicion mensual a propietarios",
      },
      {
        label: "Mantenimiento",
        href: "/mantenimiento",
        icon: "Wrench",
        phase: 1,
        description: "Reclamos y ordenes de trabajo",
      },
      {
        label: "Consorcios",
        href: "/consorcios",
        icon: "Building",
        phase: 1,
        description: "Expensas, fondo de reserva y rendicion de caja",
      },
    ],
  },
  {
    label: "Cartera",
    items: [
      {
        label: "Inmuebles",
        href: "/inmuebles",
        icon: "Building2",
        phase: 1,
        description: "Propiedades y unidades",
      },
      {
        label: "Contactos",
        href: "/contactos",
        icon: "Users",
        phase: 1,
        description: "Clientes, propietarios, inquilinos, garantes",
      },
    ],
  },
  {
    label: "Automatizacion",
    items: [
      {
        label: "Conversaciones",
        href: "/conversaciones",
        icon: "MessagesSquare",
        phase: 1,
        description: "Bandeja de WhatsApp y del bot",
      },
      {
        label: "Automatizaciones",
        href: "/automatizaciones",
        icon: "Zap",
        phase: 1,
        description: "Reglas de aviso y cola de mensajes",
      },
    ],
  },
  {
    label: "Analisis",
    items: [
      {
        label: "Reportes",
        href: "/reportes",
        icon: "BarChart3",
        phase: 1,
        description: "Rent roll, morosidad, comercial, rentabilidad",
      },
      {
        label: "Contabilidad",
        href: "/contabilidad",
        icon: "BookOpen",
        phase: 1,
        description: "Partida doble y fondos de terceros",
      },
      {
        label: "Indices",
        href: "/indices",
        icon: "TrendingUp",
        phase: 1,
        description: "Series ICL, IPC y UVA",
      },
    ],
  },
  {
    label: "Sistema",
    items: [
      {
        label: "Importar",
        href: "/importar",
        icon: "Upload",
        phase: 1,
        description: "Carga masiva desde CSV",
      },
      {
        label: "Configuracion",
        href: "/configuracion",
        icon: "Settings",
        phase: 1,
        description: "Integraciones, organizacion y numeradores",
      },
    ],
  },
];

/** Fases ya construidas. Todo lo demas se muestra deshabilitado. */
export const AVAILABLE_PHASES = [1];

export const isAvailable = (item: NavItem) =>
  AVAILABLE_PHASES.includes(item.phase);

/**
 * Quien ve cada modulo. Sin entrada, todo el equipo. Es la misma regla que
 * aplican el layout de cada modulo (redirige) y sus Server Actions (rechazan):
 * un vendedor ve lo comercial; la plata de terceros la manejan administracion
 * y el contable.
 */
export const NAV_ROLES: Record<string, readonly UserRole[]> = {
  "/agenda": SALES_ROLES,
  "/prospectos": SALES_ROLES,
  "/cobranzas": FINANCE_ROLES,
  "/liquidaciones": FINANCE_ROLES,
  "/consorcios": FINANCE_ROLES,
  "/indices": FINANCE_ROLES,
  "/reportes": FINANCE_ROLES,
  "/contabilidad": ["ADMIN", "ACCOUNTANT"],
  "/automatizaciones": ["ADMIN", "MANAGER"],
  "/importar": ["ADMIN", "MANAGER"],
  "/configuracion": ["ADMIN"],
};

export const canSeeModule = (href: string, role: string): boolean =>
  !NAV_ROLES[href] || NAV_ROLES[href]!.includes(role as UserRole);
