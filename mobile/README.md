# Nexo Inquilinos — app movil (React Native + Expo)

App para que el inquilino consulte su contrato, saldo, cuotas, pagos y reclamos.
Usa el mismo servidor y la misma base que el panel web.

## Endpoints que consume

- `POST /api/movil/login` `{ document, pin }` → `{ token, fullName, mustChangePin }`
- `GET /api/movil/resumen` con `Authorization: Bearer <token>` → datos del portal

El token dura 1 dia (igual que el ingreso con PIN en la web) y se guarda con
`expo-secure-store`. Los limites de intentos son los mismos que en la web.

## Estructura

```
App.tsx            entrada: decide entre ingreso e inicio
src/
  screens/         pantallas (LoginScreen, HomeScreen)
  components/      piezas reutilizables (Section, Line)
  services/        llamadas al servidor y token guardado
  types/           forma de los datos que manda el servidor
  constants/       textos de los estados
  theme/           estilos
  utils/           formato de dinero y fechas
```

## Correr

```
npm install
npx expo install --fix     # alinea versiones con el SDK de Expo instalado
cp .env.example .env       # poner la IP de la PC (no "localhost" en un celular fisico)
npx expo start             # escanear el QR con Expo Go
```

El servidor web tiene que estar corriendo y ser accesible desde el celular
(misma red wifi): `npx next dev -H 0.0.0.0`.

Prueba: documento `37665544`, PIN `407213`.
