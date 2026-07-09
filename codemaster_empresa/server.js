
require("dotenv").config();
const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const multer = require("multer");
const PDFDocument = require("pdfkit");
const { Pool } = require("pg");
const { v4: uuidv4 } = require("uuid");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || "change_me";
const CLIP_PAYMENT_LINK = process.env.CLIP_PAYMENT_LINK || "https://pago.clip.mx/v3/d17cd4bf-fc49-42a9-83f9-1410e5e480c6";

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: false } : false
});

const upload = multer({ dest: path.join(__dirname, "uploads", "temp") });

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors());
app.use(express.json({ limit: "2mb" }));
app.use("/uploads", express.static(path.join(__dirname, "uploads")));
app.use(express.static(path.join(__dirname, "public")));

function makeToken(user) {
  return jwt.sign({
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role
  }, JWT_SECRET, { expiresIn: "7d" });
}

function hasAccess(user) {
  if (user.role === "admin") return true;
  if (!user.active) return false;
  if (!user.subscription_until) return false;
  return new Date(user.subscription_until).getTime() > Date.now();
}

async function auth(req, res, next) {
  const token = (req.headers.authorization || "").replace("Bearer ", "");
  if (!token) return res.status(401).json({ error: "No autorizado" });
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await pool.query("SELECT id,name,email,role,active,subscription_until FROM users WHERE id=$1", [decoded.id]);
    if (!user.rowCount) return res.status(401).json({ error: "Usuario no existe" });
    req.user = user.rows[0];
    next();
  } catch {
    res.status(401).json({ error: "Sesión inválida" });
  }
}

function requireAccess(req, res, next) {
  if (!hasAccess(req.user)) {
    return res.status(402).json({ error: "Suscripción no activa", paymentLink: CLIP_PAYMENT_LINK });
  }
  next();
}

function adminOnly(req, res, next) {
  if (req.user.role !== "admin") return res.status(403).json({ error: "Solo administrador" });
  next();
}

app.get("/api/config", (req, res) => res.json({
  siteName: process.env.SITE_NAME || "CodeMaster Academy",
  clipPaymentLink: CLIP_PAYMENT_LINK
}));

app.post("/api/register", async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: "Faltan datos" });

  const exists = await pool.query("SELECT id FROM users WHERE LOWER(email)=LOWER($1)", [email]);
  if (exists.rowCount) return res.status(400).json({ error: "Ese correo ya existe" });

  const id = uuidv4();
  await pool.query(
    "INSERT INTO users (id,name,email,password_hash,role,active) VALUES ($1,$2,$3,$4,'student',false)",
    [id, name, email, bcrypt.hashSync(password, 10)]
  );
  await pool.query("INSERT INTO payments (user_id,provider_reference,status) VALUES ($1,$2,'pending')", [id, "clip_link_manual"]);

  res.json({ ok: true, paymentLink: CLIP_PAYMENT_LINK });
});

app.post("/api/login", async (req, res) => {
  const { email, password } = req.body;
  const result = await pool.query("SELECT * FROM users WHERE LOWER(email)=LOWER($1)", [email || ""]);
  if (!result.rowCount) return res.status(401).json({ error: "Correo o contraseña incorrectos" });

  const user = result.rows[0];
  if (!bcrypt.compareSync(password || "", user.password_hash)) {
    return res.status(401).json({ error: "Correo o contraseña incorrectos" });
  }

  res.json({
    token: makeToken(user),
    user: { id:user.id, name:user.name, email:user.email, role:user.role, active:user.active, subscription_until:user.subscription_until }
  });
});

app.get("/api/me", auth, (req, res) => {
  res.json({ user: req.user, access: hasAccess(req.user), paymentLink: CLIP_PAYMENT_LINK });
});

app.get("/api/courses", auth, requireAccess, async (req, res) => {
  const result = await pool.query("SELECT id,slug,title,area,level,description FROM courses ORDER BY area,title");
  res.json(result.rows);
});

app.get("/api/courses/:id/lessons", auth, requireAccess, async (req, res) => {
  const result = await pool.query("SELECT * FROM lessons WHERE course_id=$1 ORDER BY position", [req.params.id]);
  res.json(result.rows);
});

app.get("/api/progress", auth, requireAccess, async (req, res) => {
  const result = await pool.query("SELECT lesson_id,completed_at FROM progress WHERE user_id=$1", [req.user.id]);
  res.json(result.rows);
});

app.post("/api/progress", auth, requireAccess, async (req, res) => {
  const { lessonId } = req.body;
  await pool.query("INSERT INTO progress (user_id,lesson_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [req.user.id, lessonId]);
  res.json({ ok: true });
});

app.post("/api/certificates/:courseId", auth, requireAccess, async (req, res) => {
  const courseId = req.params.courseId;
  const course = await pool.query("SELECT title FROM courses WHERE id=$1", [courseId]);
  if (!course.rowCount) return res.status(404).json({ error: "Curso no encontrado" });

  const total = await pool.query("SELECT COUNT(*) FROM lessons WHERE course_id=$1", [courseId]);
  const done = await pool.query(
    "SELECT COUNT(*) FROM progress p JOIN lessons l ON p.lesson_id=l.id WHERE p.user_id=$1 AND l.course_id=$2",
    [req.user.id, courseId]
  );

  if (Number(done.rows[0].count) < Number(total.rows[0].count)) {
    return res.status(400).json({ error: "Debes completar todas las lecciones para generar certificado" });
  }

  const certId = uuidv4();
  const filename = `${certId}.pdf`;
  const certPath = path.join(__dirname, "uploads", "certificates", filename);
  const doc = new PDFDocument({ size: "LETTER", margin: 60 });
  doc.pipe(fs.createWriteStream(certPath));
  doc.fontSize(26).text("CodeMaster Academy", { align: "center" });
  doc.moveDown();
  doc.fontSize(20).text("Certificado de finalización", { align: "center" });
  doc.moveDown(2);
  doc.fontSize(16).text(`Otorgado a: ${req.user.name}`, { align: "center" });
  doc.moveDown();
  doc.text(`Por completar el curso: ${course.rows[0].title}`, { align: "center" });
  doc.moveDown();
  doc.text(`Fecha: ${new Date().toLocaleDateString("es-MX")}`, { align: "center" });
  doc.moveDown(3);
  doc.fontSize(12).text(`Folio: ${certId}`, { align: "center" });
  doc.end();

  const url = `/uploads/certificates/${filename}`;
  await pool.query(
    "INSERT INTO certificates (id,user_id,course_id,certificate_url) VALUES ($1,$2,$3,$4) ON CONFLICT (user_id, course_id) DO UPDATE SET certificate_url=$4 RETURNING certificate_url",
    [certId, req.user.id, courseId, url]
  );

  res.json({ ok: true, certificateUrl: url });
});

app.get("/api/admin/users", auth, adminOnly, async (req, res) => {
  const result = await pool.query("SELECT id,name,email,role,active,subscription_until,created_at FROM users ORDER BY created_at DESC");
  res.json(result.rows);
});

app.post("/api/admin/activate", auth, adminOnly, async (req, res) => {
  const { userId, months = 12 } = req.body;
  await pool.query("UPDATE users SET active=true, subscription_until=NOW() + ($2 || ' months')::interval WHERE id=$1", [userId, months]);
  await pool.query("UPDATE payments SET status='approved' WHERE user_id=$1 AND status='pending'", [userId]);
  res.json({ ok: true });
});

app.post("/api/admin/deactivate", auth, adminOnly, async (req, res) => {
  const { userId } = req.body;
  await pool.query("UPDATE users SET active=false, subscription_until=NOW() WHERE id=$1", [userId]);
  res.json({ ok: true });
});

app.post("/api/admin/courses", auth, adminOnly, async (req, res) => {
  const { title, area, level, description } = req.body;
  const slug = title.toLowerCase().replace(/[^a-z0-9áéíóúñ]+/gi, "-").replace(/^-|-$/g, "") + "-" + Date.now();
  const result = await pool.query(
    "INSERT INTO courses (slug,title,area,level,description) VALUES ($1,$2,$3,$4,$5) RETURNING *",
    [slug,title,area,level,description || ""]
  );
  res.json(result.rows[0]);
});

app.post("/api/admin/lessons", auth, adminOnly, async (req, res) => {
  const { courseId, title, content, example, exercise } = req.body;
  const max = await pool.query("SELECT COALESCE(MAX(position),0)+1 AS next FROM lessons WHERE course_id=$1", [courseId]);
  const result = await pool.query(
    "INSERT INTO lessons (course_id,position,title,content,example,exercise,quiz_question,quiz_answers,quiz_correct) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,0) RETURNING *",
    [courseId,max.rows[0].next,title,content,example || "",exercise || "", "¿Completaste esta lección?", JSON.stringify(["Sí","No","Después"])]
  );
  res.json(result.rows[0]);
});

app.post("/api/admin/upload/:type", auth, adminOnly, upload.single("file"), async (req, res) => {
  const type = req.params.type === "video" ? "videos" : "pdfs";
  const ext = path.extname(req.file.originalname);
  const filename = uuidv4() + ext;
  const dest = path.join(__dirname, "uploads", type, filename);
  fs.renameSync(req.file.path, dest);
  res.json({ url: `/uploads/${type}/${filename}` });
});

/*
Webhook preparado para Clip.
Con Link de Pago la activación normalmente es manual.
Para activar automático necesitas API/Checkout de Clip y que Clip mande una referencia del alumno.
*/
app.post("/api/clip/webhook", async (req, res) => {
  console.log("Webhook Clip:", req.body);
  res.json({ ok: true });
});

app.get("*", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
app.listen(PORT, () => console.log(`CodeMaster Academy corriendo en puerto ${PORT}`));
