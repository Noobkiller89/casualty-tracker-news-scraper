# The Lost Lives Counter (El Contador de Vidas Perdidas)

**A civic-accountability web app that scrapes news feeds, detects public-transport incidents (type, operator, plate number), de-duplicates them and keeps a verified public counter and ranking by operator — React 19 + Express + Firestore.**

- **Scraper:** RSS/web sources configured in `src/data/fuentes.json`; image extraction (`og:image`, `twitter:image`, media tags), plate regex, keyword classification from editable JSON dictionaries (operators with aliases, incident types with severity weights).
- **Admin panel:** review, verify, merge duplicates (`/api/admin/duplicados`), normalize data; verification updates the global counter and per-operator ranking automatically.
- **Public site:** live odometer counter, charts, ranking table, incident list with skeleton loading.
- **Tooling:** historical deep-scrape, cleanup and correction scripts, parser tests.
- Set `ADMIN_PASSWORD` / `VITE_ADMIN_PASSWORD` yourself; no credentials or Firebase config are included. Original docs below are in Spanish.

---

# El Contador de Vidas Perdidas

Contraloría ciudadana sobre víctimas del transporte público en Quito.
Cada imprudencia suma. Cada muerte también.

---

## stack

| Capa | Puerto | Tecnología |
|---|---|---|
| Frontend | 7000 | React 19 + Vite + Tailwind CSS v4 |
| Backend API | 7001 | Express + Firebase Firestore |
| Scraper | 7001 (background) | Cheerio + Axios + RSS feeds |

---

## Instalación

```powershell
cd "."
npm install
```

Configura las variables en `.env`:

```env
API_PORT=7001
SCRAPER_INTERVAL=3600000
ADMIN_PASSWORD=<your-own-password>
```

> Coloca tu `firebase-applet-config.json` en la raíz del proyecto o usa las variables individuales de Firebase.

---

## Levantar en desarrollo

**Terminal 1 — Backend (puerto 7001):**
```powershell
cd "."
$env:API_PORT=7001
npx tsx server.ts
```

**Terminal 2 — Frontend (puerto 7000):**
```powershell
cd "."
npx vite --port 7000
```

Abrir: **http://localhost:7000**

---

## Panel Admin (contraseña: `<your-own-password>`)

- Público: **http://localhost:7000/admin**
- API Admin: **http://localhost:7001/api/admin/**

### Endpoints Admin

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/admin/incidentes` | Lista todos los incidentes (paginateable por `?limit=500`) |
| PUT | `/api/admin/incidentes/:id` | Actualiza un incidente. Al cambiar `estado_verificacion` a `verificado`, suma automáticamente al contador global y ranking por operadora |
| DELETE | `/api/admin/incidentes/:id` | Elimina un incidente |
| POST | `/api/admin/incidentes/:id/mark-dup` | Marca incidente como **duplicado** de `parent_id` |
| GET | `/api/admin/duplicados?dias=7` | Devuelve grupos de incidentes probablemente repetidos en los últimos N días |
| GET | `/api/admin/normalizacion` | Devuelve `operadoras`, `tipos`, `fuentes`, `placas` desde los JSON de normalización |
| POST | `/api/admin/extract-image` | Extrae `og:image`, título y descripción de una URL de noticia |

---

## JSON de Normalización (src/data/)

### operadoras.json
17 operadoras con `id`, `nombre`, `alias` (palabras clave para detectar), `rutas` y `color`.

### tipos-incidente.json
11 tipos con `id`, `keywords`, `severidad` y `peso_gravedad`. Agregá keywords acá para mejorar la clasificación automática.

### fuentes.json
6 fuentes RSS/web configurables. Marcá `"activa": true` para que el scraper las use.

### placas-conocidas.json
Vincula placas de bus a operadoras específicas.

---

## Scraper

- Corre automáticamente al iniciar y cada `SCRAPER_INTERVAL` (por defecto 1 hora).
- Extrae noticias de feeds RSS configurados en `src/data/fuentes.json`.
- Extrae imágenes de: `og:image`, `twitter:image`, `media:content`, `<img>` dentro del HTML de la noticia.
- Extrae placas por regex `AAA-1234`.
- Clasifica tipo de incidente por búsqueda de keywords en los JSON.

### Cómo agregar una fuente
Edita `src/data/fuentes.json`:
```json
{
  "id": "el-universo",
  "nombre": "El Universo",
  "url": "https://www.eluniverso.com/feed.xml",
  "tipo": "rss",
  "intervalo_minutos": 120,
  "activa": true
}
```

### Mejorar detección de cooperativas
Edita `src/data/operadoras.json` agregando `alias`:
```json
{
  "id": "catar",
  "nombre": "Catar",
  "alias": ["catar", "cooperativa catar", "servicio catar", "bus catar"],
  ...
}
```

Agregá keywords nuevas en `src/data/tipos-incidente.json` para detectar nuevos tipos de incidente.

---

## API Pública

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/health` | Health check |
| GET | `/api/stats` | Contador global: `total_muertes`, `total_heridos`, `total_incidentes` |
| GET | `/api/ranking/companias` | Ranking de operadoras ordenado por fallecidos |
| GET | `/api/incidentes` | Incidentes verificados más recientes |
| POST | `/api/incidentes` | Reportar nuevo incidente (queda como `no_verificado`) |
| POST | `/api/scrape` | Ejecutar scraper manualmente |
| GET | `/api/scraper/stats` | Estadísticas del scraper |

---

## Scripts disponibles

```powershell
npm run dev         # Backend :7001 + Frontend :7000
npm run server      # Sólo backend
npm run frontend    # Sólo frontend (Vite)
npm run build       # Build para producción
npm run typecheck   # Verifica TypeScript
```

---

## Deploy

```powershell
npm run build
npm start
```

El server atiende en `PORT` (por defecto 7001, definido en `.env`).

---

## Estructura del proyecto

```
├── src/
│   ├── App.tsx              # Página principal
│   ├── main.tsx             # Rutas React Router
│   ├── index.css            # Tailwind + theme
│   ├── components/
│   │   ├── Odometer.tsx     # Contador animado de dígitos
│   │   ├── RankingTable.tsx # Ranking de operadoras
│   │   ├── IncidentList.tsx # Lista de incidentes
│   │   ├── Charts.tsx       # Donut + Bar + Area charts
│   │   ├── Toast.tsx        # Notificaciones globales
│   │   └── Skeleton.tsx     # Estados de carga
│   ├── pages/
│   │   └── Admin.tsx        # Panel de moderación
│   └── data/                # JSON de normalización
│       ├── operadoras.json
│       ├── tipos-incidente.json
│       ├── fuentes.json
│       └── placas-conocidas.json
├── server.ts                # Backend Express + Firebase
├── vite.config.ts           # Vite + proxy → :7001
└── .env.example
```
