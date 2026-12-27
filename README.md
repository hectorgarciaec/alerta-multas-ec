# Alerta Multas EC — PWA

Aplicación web progresiva (instalable en Android e iPhone) conectada al backend unificado de Google Apps Script **`Alerta Multas`**.

## Funcionalidades
- Inicio de sesión / registro con Firebase Authentication.
- Agregar múltiples combinaciones (`placa` + `cédula` + `correo`).
- Aislamiento por combinación: al correo registrado llegan **únicamente** las multas de esa placa y cédula.
- Botón **`Verificar ahora`** en cada combinación para consultar al instante.
- Revisión automática cada hora en Google Apps Script (`revisarCombinacionesCadaHora`).

## Publicación en GitHub Pages
1. Crea un repositorio en GitHub llamado `alerta-multas-ec` (público o privado según tu plan).
2. Sube el contenido de esta carpeta `web/` a la rama `main`:
   ```powershell
   cd "G:\Mi unidad\Proyectos\Alerta multas\web"
   git init -b main
   git add .
   git commit -m "feat: initial Alerta Multas EC PWA"
   git remote add origin https://github.com/hectorgarciaec/alerta-multas-ec.git
   git push -u origin main
   ```
3. En GitHub → **Settings → Pages** → **Source: GitHub Actions**.
4. Tu enlace web quedará en:
   `https://hectorgarciaec.github.io/alerta-multas-ec/`

## Instalación en celular
- **iPhone (Safari):** abre la URL → botón **Compartir** → **Agregar a pantalla de inicio**.
- **Android (Chrome):** abre la URL → menú `⋮` → **Instalar aplicación** (o **Agregar a pantalla principal**).
