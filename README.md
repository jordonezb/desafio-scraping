# Scraper del Repositorio Digital OEFA (TypeScript)

Este proyecto es un scraper desarrollado en **TypeScript** para extraer las resoluciones del Tribunal de Fiscalización Ambiental de la **OEFA**. 

---

## 🛠️ Cómo funciona por dentro
1. **Manejo del Estado (ViewState)**: El portal usa JavaServer Faces (JSF). El script guarda la cookie de sesión (`JSESSIONID`) y extrae/actualiza el parámetro dinámico `javax.faces.ViewState` en cada petición POST.
2. **Paginación**: Simula las peticiones AJAX de PrimeFaces para navegar secuencialmente por las páginas de resultados.
3. **Descarga de PDFs**: Parsea el método `mojarra.jsfcljs` de las descargas en el DOM, extrae el identificador único (`param_uuid`) y realiza la descarga binaria.
4. **Manejo del Rate Limiting (HTTP 429)**: Si el servidor responde con un error 429 o hay un microcorte de red, se activa un sistema de reintentos con **backoff exponencial** más un retraso aleatorio (*jitter*). Si tras varios intentos sigue fallando, registra el error en `logs/error.log` y continúa con el siguiente documento.
5. **Descargas Secuenciales**: Descarga los PDFs inmediatamente después de obtener los registros de cada página. Esto mantiene el token `ViewState` fresco y sincronizado con el servidor.

---

## 🚀 Requisitos
- **Node.js** (v18 o superior)
- **npm** (v9 o superior)

---

## 📦 Instalación

1. Clona o descarga el proyecto en tu máquina.
2. Abre la terminal en la carpeta raíz del proyecto e instala las dependencias:
   ```bash
   npm install
   ```

---

## ⚙️ Cómo ejecutar el scraper

Por defecto, el scraper viene limitado a **3 páginas de resultados** (30 documentos) para que las pruebas sean rápidas y no saturar el servidor de la OEFA.

### 1. Ejecutar en modo de prueba (3 páginas)
Para correrlo en modo de prueba rápido:
```bash
npm start
```

### 2. Ejecutar de forma ilimitada (Recorrer todo el sitio)
Si quieres que recorra el sitio completo (más de 170 páginas) hasta el final, debes vaciar la variable de entorno `LIMIT_PAGES`:

- **En Windows (PowerShell)**:
  ```powershell
  $env:LIMIT_PAGES=""
  npm start
  ```

- **En macOS / Linux (Terminal)**:
  ```bash
  LIMIT_PAGES="" npm start
  ```

### 3. Compilar el proyecto a JS
Para generar el compilado final en JavaScript dentro de la carpeta `dist/`:
```bash
npm run build
```

---

## 📂 Archivos generados tras la ejecución
- **`data.json`**: Estructura JSON con todos los datos extraídos (Expediente, Administrado, Unidad Fiscalizable, Sector, Resolución de Apelación) y el estado de su descarga física.
- **`downloads/`**: Carpeta donde se guardan físicamente los PDFs con nombres limpios (ej: `RTFA_264-2012-OEFA_TFA.pdf`).
- **`logs/error.log`**: Registra los detalles técnicos de cualquier error de conexión o descarga.
