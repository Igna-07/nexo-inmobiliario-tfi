import "dotenv/config";
import { runDaily } from "@/backend/services/system/daily-run";

/**
 * Corrida diaria desde la terminal. La logica vive en `runDaily`, que es la
 * misma que ejecuta el cron de produccion en `/api/cron/daily`.
 *
 *   npm run daily
 */
runDaily(console.log)
  .then((r) => process.exit(r.ok ? 0 : 1))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
