const express = require("express");
const puppeteer = require("puppeteer-extra");
const StealthPlugin = require("puppeteer-extra-plugin-stealth");
const rateLimit = require("express-rate-limit");
const cors = require("cors");
const dotenv = require("dotenv");

dotenv.config();
puppeteer.use(StealthPlugin());

const app = express();
const PORT = process.env.PORT || 3000;

app.use(
  cors({
    origin: "*",
    methods: ["GET"],
    allowedHeaders: ["Content-Type", "x-api-key"],
  })
);

// ================================
// Middleware: Autenticación API Key
// ================================
function authenticate(req, res, next) {
  const apiKey = req.headers["x-api-key"];
  if (!apiKey || apiKey !== process.env.API_KEY) {
    console.warn(
      `[Auth Fail] IP: ${req.ip} tried to access without valid API key`
    );
    return res.status(401).json({ error: "Unauthorized: Invalid API key." });
  }
  next();
}

// ================================
// Middleware: Rate Limiting
// ================================
const limiter = rateLimit({
  windowMs: 60 * 1000, // 1 minuto
  max: 20, // 20 peticiones por IP
  message: { error: "Too many requests, please try again later." },
  standardHeaders: true,
  legacyHeaders: false,
});

// ================================
// Función de Web Scraping
// ================================
async function scrapeOffshoreLeaks(name) {
  const browser = await puppeteer.launch({
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-blink-features=AutomationControlled",
      "--window-size=1366,768",
    ],
  });

  const page = await browser.newPage();
  await page.setUserAgent(
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115 Safari/537.36"
  );

  const url = `https://offshoreleaks.icij.org/search?q=${encodeURIComponent(
    name
  )}&c=&j=&d=`;
  await page.goto(url, { waitUntil: "networkidle2", timeout: 0 });

  try {
    await page.waitForSelector("table.search__results__table tbody tr", {
      timeout: 15000,
    });
  } catch {
    await browser.close();
    return [];
  }

  const data = await page.evaluate(() => {
    const rows = Array.from(
      document.querySelectorAll("table.search__results__table tbody tr")
    );
    return rows.map((row) => {
      const cells = row.querySelectorAll("td");
      return {
        entity: cells[0]?.innerText.trim() || "",
        jurisdiction: cells[1]?.innerText.trim() || "",
        linkedTo: cells[2]?.innerText.trim() || "",
        dataFrom: cells[3]?.innerText.trim() || "",
      };
    });
  });

  await browser.close();
  return data;
}

// ================================
// Endpoint con Auth + Rate Limit
// ================================
app.get("/api/screening/search", authenticate, limiter, async (req, res) => {
  const { name } = req.query;

  console.log(
    `[Request] IP: ${
      req.ip
    } | Name: "${name}" | Time: ${new Date().toISOString()}`
  );

  if (!name || name.trim() === "") {
    return res.status(400).json({ error: 'The "name" parameter is required.' });
  }

  try {
    const results = await scrapeOffshoreLeaks(name);
    res.json({
      hits: results.length,
      results,
    });
  } catch (error) {
    console.error(`[Error] While processing "${name}":`, error);
    res
      .status(500)
      .json({ error: "An error occurred while processing your request." });
  }
});

// ================================
// Start server
// ================================
app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
});
