# CodeMaster Academy Empresa

Plataforma tipo negocio para vender cursos de programación.

## Incluye

- Registro de alumnos
- Login
- Suscripción anual
- Link de pago Clip configurado:
  https://pago.clip.mx/v3/d17cd4bf-fc49-42a9-83f9-1410e5e480c6
- Bloqueo de cursos si el alumno no está activo
- Activación manual desde panel administrador
- Fecha de expiración de 12 meses
- Panel administrador
- Crear cursos desde la web
- Crear lecciones desde la web
- Base de datos PostgreSQL
- Más de 60 cursos y más de 600 lecciones base
- Progreso por alumno
- Certificados PDF al completar cursos
- Espacio para videos y PDFs
- Preparado para webhook de Clip
- Dockerfile
- render.yaml para subir a Render

## Probar localmente

Necesitas Node.js y PostgreSQL.

```bash
npm install
cp .env.example .env
npm run db:setup
npm start
```

Luego abre:

```text
http://localhost:3000
```

## Admin inicial

```text
admin@codemaster.com
123456
```

Cámbialo cuando lo subas a internet.

## Publicarlo en internet

La forma más fácil es Render:

1. Crea una cuenta en Render.
2. Sube esta carpeta a GitHub.
3. En Render elige New > Blueprint.
4. Selecciona el repositorio.
5. Render leerá `render.yaml`.
6. Se creará la app y la base de datos.
7. Cuando termine, entra a la URL pública.

## Importante sobre Clip

Esta versión usa Link de Pago. Con Link de Pago, el admin activa manualmente al alumno después de confirmar pago.

Para activación automática necesitas:
- credenciales/API de Clip,
- webhook real,
- referencia única por alumno en cada pago.

El endpoint `/api/clip/webhook` ya está preparado como base.

## Para hacerlo todavía más profesional después

- Dominio propio
- Correos automáticos
- Recuperación de contraseña
- Subida real de videos desde el panel
- Integración automática con Clip Checkout/API
- Diseño de dashboard más avanzado
- Facturación
- Analytics de ventas
