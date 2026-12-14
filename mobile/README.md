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



## Probar en Windows con un celular

Notas para correr la app desde una PC con Windows y probarla en un celular
Android o iPhone con Expo Go.

### Crear `mobile/.env` desde PowerShell

En PowerShell no se puede escribir `EXPO_PUBLIC_API_URL=...` directo en la
terminal. Para crear el archivo con la IP de la PC:

```powershell
ipconfig    # buscar "Dirección IPv4" del adaptador Wi-Fi, por ejemplo 192.168.1.22
Set-Content .env "EXPO_PUBLIC_API_URL=http://192.168.1.22:3000"
```

En el celular no se puede usar `localhost`, porque esa dirección es el propio
teléfono. Si la PC cambia de red Wi-Fi, cambia la IP y hay que actualizar el
archivo.

### Versión de Expo Go

La app usa el SDK 54 de Expo. Expo Go solo abre proyectos de una versión de
SDK, así que si la tienda instala una más nueva aparece un aviso de
incompatibilidad. La versión para el SDK 54 se descarga desde
https://expo.dev/go.

### Firewall de Windows

Si el celular no llega a la PC aunque estén en la misma red, es el firewall.
La red Wi-Fi tiene que estar configurada como **privada** en Windows. Después,
en PowerShell **como administrador**:

```powershell
# Permitir el servidor web (3000) y Expo (8081) en redes privadas
New-NetFirewallRule -DisplayName "TFI - servidor y Expo" -Direction Inbound -Protocol TCP -LocalPort 3000,8081 -Action Allow -Profile Private

# Desactivar las reglas que bloquean Node.js (tienen prioridad sobre las que permiten)
Get-NetFirewallRule | Where-Object { $_.DisplayName -like "*Node*" -and $_.Action -eq "Block" } | Disable-NetFirewallRule
```

Las reglas de bloqueo se crean cuando Windows pregunta si permitir Node.js y
se elige "Cancelar".

### Problemas frecuentes

- **La app muestra "Sin conexión con el servidor":** revisar que
  `mobile/.env` tenga la IP de la PC y reiniciar Expo limpiando la caché con
  `npx expo start -c`. Expo guarda la dirección vieja hasta que se reinicia.
- **El ingreso responde 404 después de un `git pull`:** la carpeta `.next`
  del servidor web guarda una caché de rutas que puede quedar vieja. Detener el
  servidor, borrar la carpeta y volver a iniciarlo:

  ```powershell
  Remove-Item -Recurse -Force .next
  npm run dev
  ```

- **Los cambios del código no aparecen en el celular:** presionar `r` en la
  terminal de Expo para recargar la app.
