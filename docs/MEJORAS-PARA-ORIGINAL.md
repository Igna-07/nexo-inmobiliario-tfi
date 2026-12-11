# Mejoras para llevar al proyecto original (Desktop\Inmobiliaria)

Cambios hechos en la copia del TFI que tambien sirven en el original.
Ninguno se aplico alla: esta copia no tiene conexion con ese repo.

1. **`src/lib/auth.ts` (aca: `src/backend/auth/auth.ts`) — validacion de sesion reutilizable.** La verificacion
   contra la base (usuario activo, sesiones revocadas, rol y contacto vigentes)
   salio de `getSession` a `checkSession()`, y se agrego `getBearerSession(req)`
   para autenticar con `Authorization: Bearer`. Sirve para cualquier cliente
   que no sea navegador (app movil, integraciones).
2. **`loginWithPin(..., { cookie: false })`** devuelve el token en vez de
   setear la cookie. Sin cambio de comportamiento para la web.
3. **API movil** `src/app/api/movil/login` y `src/app/api/movil/resumen` y la
   app `mobile/` (si se quiere ofrecer la app tambien en el producto).
4. **`tsconfig.json` / `eslint.config.mjs`**: excluyen `mobile/` (solo hace
   falta si se copia la app).
5. **Orden de carpetas**: `src/lib` y `src/components` se dividieron en
   `src/backend`, `src/frontend` y `src/shared`, y las pruebas pasaron a
   `tests/`. El mapa esta en el `README.md`. En el original los archivos
   siguen en `src/lib`.

Pendiente sugerido (no hecho):
- Cambio de PIN desde la app (`mustChangePin`): la app no lo pide; el
  cambio se hace en la web (`/ingresar/cambiar-pin`).
- Carga de reclamos y pago con Mercado Pago desde la app (en la web ya existen).
