import express from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { verifySecret } from "./helpers.ts";

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character]!,
  );

export const createLogsRouter = (
  logsPath: string,
  password: string,
): express.Router => {
  const router = express.Router();
  const deleteToken = crypto.randomBytes(32).toString("hex");

  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    res.set("X-Content-Type-Options", "nosniff");
    res.set(
      "Content-Security-Policy",
      "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    );

    if (!logsPath || !password) {
      res.status(503).send("La galerie de logs n'est pas configurée.");
      return;
    }

    const authorization = req.get("authorization") || "";
    const match = /^Basic ([A-Za-z0-9+/]+={0,2})$/i.exec(authorization);
    const credentials = match?.[1]
      ? Buffer.from(match[1], "base64").toString("utf8")
      : "";
    const separator = credentials.indexOf(":");
    if (
      separator === -1 ||
      credentials.slice(0, separator) !== "logs" ||
      !verifySecret(credentials.slice(separator + 1), password)
    ) {
      res.set("WWW-Authenticate", 'Basic realm="Logs", charset="UTF-8"');
      res.status(401).send("Authentification requise.");
      return;
    }
    next();
  });

  router.get("/", async (_req, res) => {
    const entries = await fs.promises.readdir(logsPath, {
      withFileTypes: true,
    });
    const images = entries
      .filter((entry) => entry.isFile() && /\.png$/i.test(entry.name))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((entry) => {
        const title = escapeHtml(entry.name);
        const url = `/logs/images/${encodeURIComponent(entry.name)}`;
        return `<figure><img src="${url}" alt="${title}" loading="lazy"><figcaption>${title}</figcaption></figure>`;
      })
      .join("\n");

    res.type("html").send(`<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Logs - Images</title>
  <style>
    body { font-family: sans-serif; margin: 2rem; }
    main { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr)); gap: 1rem; }
    figure { margin: 0; overflow-wrap: anywhere; }
    img { width: 100%; height: auto; }
  </style>
</head>
<body>
  <h1>Images des logs</h1>
  <form action="/logs/clear" method="get">
    <button type="submit">Supprimer tout le contenu du dossier</button>
  </form>
  ${images ? `<main>${images}</main>` : "<p>Aucune image PNG.</p>"}
</body>
</html>`);
  });

  router.get("/clear", (_req, res) => {
    res.type("html").send(`<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Suppression des logs</title>
</head>
<body>
  <h1>Supprimer tout le contenu du dossier ?</h1>
  <p>Tous les fichiers et sous-dossiers seront définitivement supprimés, pas uniquement les images.</p>
  <form action="/logs/clear" method="post">
    <input type="hidden" name="token" value="${deleteToken}">
    <button type="submit">Confirmer la suppression</button>
  </form>
  <p><a href="/logs">Annuler</a></p>
</body>
</html>`);
  });

  router.post(
    "/clear",
    express.urlencoded({ extended: false }),
    async (req, res) => {
      if (
        typeof req.body?.token !== "string" ||
        !verifySecret(req.body.token, deleteToken)
      ) {
        res.status(403).send("Confirmation de suppression invalide.");
        return;
      }

      try {
        const directory = await fs.promises.realpath(logsPath);
        const home = await fs.promises.realpath(os.homedir());
        const workingDirectory = await fs.promises.realpath(process.cwd());
        if (
          directory === path.parse(directory).root ||
          directory === home ||
          directory === workingDirectory
        ) {
          res.status(403).send("Ce dossier ne peut pas être vidé.");
          return;
        }

        const entries = await fs.promises.readdir(directory);
        for (const entry of entries) {
          await fs.promises.rm(path.join(directory, entry), {
            recursive: true,
          });
        }
        res.redirect(303, "/logs");
      } catch (error) {
        console.error("Échec de la suppression des logs :", error);
        res
          .status(500)
          .send(
            "La suppression a échoué. Certains éléments ont peut-être déjà été supprimés.",
          );
      }
    },
  );

  router.get("/images/:name", async (req, res, next) => {
    const name = req.params.name;
    if (!/\.png$/i.test(name) || name.includes("/") || name.includes("\\")) {
      res.sendStatus(404);
      return;
    }

    let file: fs.promises.FileHandle;
    try {
      file = await fs.promises.open(
        path.join(logsPath, name),
        fs.constants.O_RDONLY |
          fs.constants.O_NOFOLLOW |
          fs.constants.O_NONBLOCK,
      );
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        (error.code === "ENOENT" || error.code === "ELOOP")
      ) {
        res.sendStatus(404);
        return;
      }
      next(error);
      return;
    }

    try {
      if (!(await file.stat()).isFile()) {
        await file.close();
        res.sendStatus(404);
        return;
      }
      res.type("image/jpeg");
      const stream = file.createReadStream();
      res.on("close", () => stream.destroy());
      stream.on("error", next).pipe(res);
    } catch (error) {
      await file.close();
      next(error);
    }
  });

  return router;
};
