
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const bcrypt = require("bcryptjs");
const { Pool } = require("pg");
const { v4: uuidv4 } = require("uuid");
const courses = require("../courses-data");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: false } : false
});

async function main() {
  const schema = fs.readFileSync(path.join(__dirname, "..", "schema.sql"), "utf8");
  await pool.query(schema);

  const adminEmail = process.env.ADMIN_EMAIL || "admin@codemaster.com";
  const adminPassword = process.env.ADMIN_PASSWORD || "123456";

  const existingAdmin = await pool.query("SELECT id FROM users WHERE LOWER(email)=LOWER($1)", [adminEmail]);
  if (!existingAdmin.rowCount) {
    await pool.query(
      "INSERT INTO users (id,name,email,password_hash,role,active,subscription_until) VALUES ($1,$2,$3,$4,'admin',true,NOW() + INTERVAL '10 years')",
      [uuidv4(), "Administrador", adminEmail, bcrypt.hashSync(adminPassword, 10)]
    );
  }

  for (const c of courses) {
    let courseResult = await pool.query("SELECT id FROM courses WHERE slug=$1", [c.slug]);
    let courseId;
    if (!courseResult.rowCount) {
      const inserted = await pool.query(
        "INSERT INTO courses (slug,title,area,level,description) VALUES ($1,$2,$3,$4,$5) RETURNING id",
        [c.slug, c.title, c.area, c.level, c.description]
      );
      courseId = inserted.rows[0].id;
    } else {
      courseId = courseResult.rows[0].id;
    }

    const lessonCount = await pool.query("SELECT COUNT(*) FROM lessons WHERE course_id=$1", [courseId]);
    if (Number(lessonCount.rows[0].count) === 0) {
      for (const l of c.lessons) {
        await pool.query(
          "INSERT INTO lessons (course_id,position,title,content,video_url,pdf_url,example,exercise,quiz_question,quiz_answers,quiz_correct) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
          [courseId,l.position,l.title,l.content,l.video_url,l.pdf_url,l.example,l.exercise,l.quiz_question,JSON.stringify(l.quiz_answers),l.quiz_correct]
        );
      }
    }
  }

  console.log("Base de datos lista.");
  console.log("Admin:", adminEmail);
  console.log("Password:", adminPassword);
  await pool.end();
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
