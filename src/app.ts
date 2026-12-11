import express from "express";
import { PDFDocument, StandardFonts } from "@cantoo/pdf-lib";
import fs from "fs";
import Database from "better-sqlite3";
import { fillForm, verifySecret } from "./helpers.ts";
import { registerUser } from "./gaia.ts";
import parsePhoneNumber from "libphonenumber-js";
import { createLogsRouter } from "./logs.ts";

// Types

export type CorrespondenceTable = {
  [key: string]: {
    type: "var" | "hardcoded" | "equals" | "computed";
    var?: string;
    value?: string | boolean;
  };
};

export type ComputedValues = {
  [key: string]: string;
};

// Correspondence tables between Google Forms and PDF form

const CORRESPONDENCE_TABLE_AUTORISATION_PARTENTALE: CorrespondenceTable = {
  téléphone: {
    type: "var",
    var: "Téléphone",
  },
  "adresse mail": {
    type: "var",
    var: "Adresse mail",
  },
  "prénom et nom du bénévole mineur": {
    type: "var",
    var: "Agissant en qualité de représentant légal de",
  },
  "activités proposées - 1": {
    type: "computed",
    var: "activity_1_legal_guardian",
  },
  "activités proposées - 2": {
    type: "computed",
    var: "activity_2_legal_guardian",
  },
  "prénom et nom contact d'urgence": {
    type: "computed",
    var: "emergency_contact_name_and_firstname",
  },
  "téléphone contact d'urgence": {
    type: "var",
    var: "Numéro de téléphone",
  },
  "lien parenté contact d'urgence": {
    type: "var",
    var: "Lien avec toi",
  },
  "prénom et nom titulaire autorité parentale": {
    type: "computed",
    var: "legal_guardian_name_and_firstname",
  },
  "adresse complète titulaire autorité parentale": {
    type: "var",
    var: "Demeurant au",
  },
};

const CORRESPONDENCE_TABLE_CHARTE_BENEVOLAT: CorrespondenceTable = {
  Nom: {
    type: "var",
    var: "Ton nom de famille",
  },
  Prénom: {
    type: "var",
    var: "Ton prénom",
  },
  Nom_2: {
    type: "hardcoded",
    value: "LE GRANVALLET",
  },
  Prénom_2: {
    type: "hardcoded",
    value: "Nathan",
  },
  Qualité: {
    type: "hardcoded",
    value: "Président de l'Unité locale de Paris 15",
  },
  "Structure de rattachement 1": {
    type: "hardcoded",
    value: "903",
  },
  "Structure de rattachement 2": {
    type: "hardcoded",
    value: "Unité locale de Paris 15",
  },
  Nom_3: {
    type: "var",
    var: "Nom de famille du titulaire de l'autorité parentale",
  },
  Prénom_3: {
    type: "var",
    var: "Prénom du titulaire de l'autorité parentale",
  },
  "nom / qualité": {
    type: "computed",
    var: "emergency_contact_name_and_quality",
  },
  "numéro de téléphone": {
    type: "var",
    var: "Numéro de téléphone",
  },
};

const CORRESPONDENCE_TABLE_DOSSIER_BENEVOLE: CorrespondenceTable = {
  Nom: {
    type: "var",
    var: "Ton nom de famille",
  },
  Prénom: {
    type: "var",
    var: "Ton prénom",
  },
  "Structure de rattachement": {
    type: "hardcoded",
    value: "Unité locale de Paris 15 (903)",
  },
  "Déjà bénévole - OUI": {
    type: "equals",
    var: "As-tu déjà été bénévole à la Croix-Rouge française ?",
    value: "Oui",
  },
  "Déjà bénévole - NON": {
    type: "equals",
    var: "As-tu déjà été bénévole à la Croix-Rouge française ?",
    value: "Non",
  },
  "NIVOL - Non": {
    type: "equals",
    var: "Connais-tu ton NIVOL ?",
    value: "Non",
  },
  "NIVOL - Oui": {
    type: "equals",
    var: "Connais-tu ton NIVOL ?",
    value: "Oui",
  },
  NIVOL: {
    type: "var",
    var: "Si oui, quel est ton NIVOL ?",
  },
  "Mail CRf - NON": {
    type: "equals",
    var: "As-tu déjà une adresse mail Croix-Rouge ?",
    value: "Non",
  },
  "Mail CRf - OUI": {
    type: "equals",
    var: "As-tu déjà une adresse mail Croix-Rouge ?",
    value: "Oui",
  },
  "Mail CRf": {
    type: "var",
    var: "Si oui, quelle est ton adresse mail Croix-Rouge ?",
  },
  "Civilité - Mme": {
    type: "equals",
    var: "Civilité",
    value: "Madame",
  },
  "Civilité - M": {
    type: "equals",
    var: "Civilité",
    value: "Monsieur",
  },
  "Nom de naissance": {
    type: "var",
    var: "Ton nom de famille",
  },
  "Nom d'usage": {
    type: "var",
    var: "Ton nom d'usage",
  },
  "Prénom - 2": {
    type: "var",
    var: "Ton prénom",
  },
  "Jour naissance": {
    type: "computed",
    var: "day",
  },
  "Mois naissance": {
    type: "computed",
    var: "month",
  },
  "Année naissance": {
    type: "computed",
    var: "year",
  },
  "Ville naissance": {
    type: "var",
    var: "Ta ville de naissance",
  },
  "Pays naissance": {
    type: "var",
    var: "Ton pays de naissance",
  },
  "Département naissance": {
    type: "var",
    var: "Ton département de naissance (pour la France)",
  },
  "Numéro et voie résidence": {
    type: "var",
    var: "Numéro et voie",
  },
  "Complément adresse résidence": {
    type: "var",
    var: "Complément d'adresse",
  },
  "Code postal et ville résidence": {
    type: "computed",
    var: "postal_code_and_city",
  },
  "Pays résidence": {
    type: "var",
    var: "Pays",
  },
  "Téléphone personnel": {
    type: "var",
    var: "Téléphone personnel",
  },
  "Téléphone professionnel": {
    type: "var",
    var: "Téléphone professionnel",
  },
  "Email personnel": {
    type: "var",
    var: "Email personnel",
  },
  "Email professionnel": {
    type: "var",
    var: "Email professionnel",
  },
  "Civilité urgence - Mme": {
    type: "equals",
    var: "Civilité de ton contact d'urgence",
    value: "Madame",
  },
  "Civilité urgence - M": {
    type: "equals",
    var: "Civilité de ton contact d'urgence",
    value: "Monsieur",
  },
  "Nom urgence": {
    type: "var",
    var: "Nom de famille",
  },
  "Prénom urgence": {
    type: "var",
    var: "Prénom",
  },
  "Lien de parenté urgence": {
    type: "var",
    var: "Lien avec toi",
  },
  "Adresse urgence": {
    type: "var",
    var: "Adresse : Numéro et voie",
  },
  "Code Postal et ville urgence": {
    type: "computed",
    var: "emergency_contact_postal_code_and_city",
  },
  "Pays urgence": {
    type: "var",
    var: "Adresse : Pays",
  },
  "Téléphone 1 urgence": {
    type: "var",
    var: "Numéro de téléphone",
  },
  "Téléphone 2 urgence": {
    type: "var",
    var: "Autre numéro de téléphone",
  },
  "Email urgence": {
    type: "var",
    var: "Email",
  },
  "Activité 1": {
    type: "var",
    var: "Ta future activité principale à l'Unité locale",
  },
  "Activité 2": {
    type: "var",
    var: "Si tu souhaites faire une seconde activité, ça serait",
  },
  "Diplome 1": {
    type: "computed",
    var: "diploma_1",
  },
  "Diplome 2": {
    type: "computed",
    var: "diploma_2",
  },
  "Diplome 3": {
    type: "computed",
    var: "diploma_3",
  },
  "Diplome 4": {
    type: "computed",
    var: "diploma_4",
  },
  "Diplome 5": {
    type: "computed",
    var: "diploma_5",
  },
  "Permis 1": {
    type: "computed",
    var: "driving_licence_1",
  },
  "Permis 2": {
    type: "computed",
    var: "driving_licence_2",
  },
  "Permis 3": {
    type: "computed",
    var: "driving_licence_3",
  },
  "Permis 4": {
    type: "computed",
    var: "driving_licence_4",
  },
  "Prénom et nom du bénévole": {
    type: "computed",
    var: "name_and_firstname",
  },
  "Lieu de naissance du bénévole": {
    type: "var",
    var: "Ta ville de naissance",
  },
  "Nom et ville de la structure": {
    type: "hardcoded",
    value: "Unité locale de Paris 15 (903)",
  },
};

const CORRESPONDENCE_TABLE_ADHESION: CorrespondenceTable = {
  Texte1: {
    type: "var",
    var: "Nom de famille",
  },
  Texte2: {
    type: "var",
    var: "Prénom",
  },
  Texte3: {
    type: "var",
    var: "Adresse mail",
  },
  Texte5: {
    type: "var",
    var: "NIVOL",
  },
  Texte4: {
    type: "var",
    var: "Adresse",
  },
  "Case à cocher14.0": {
    type: "equals",
    var: "Ma situation",
    value: "Je souhaite devenir adhérent(e) de la Croix-Rouge française",
  },
  "Case à cocher14.1": {
    type: "equals",
    var: "Ma situation",
    value: "Je souhaite rester adhérent(e) de la Croix-Rouge française",
  },
  "Case à cocher14.2": {
    type: "equals",
    var: "Ma situation",
    value: "Je décide de ne plus être adhérent(e) de la Croix-Rouge française",
  },
  Date9_af_date: {
    type: "computed",
    var: "removeAdhesionDate",
  },
  "Case à cocher15.0": {
    type: "hardcoded",
    value: true,
  },
  Texte7: {
    type: "hardcoded",
    value: "Unité locale de Paris 15",
  },
  "Case à cocher16.0": {
    type: "equals",
    var: "Ma cotisation annuelle",
    value:
      "Je m’acquitte de ma cotisation annuelle à la Croix-Rouge française, d’un montant de 20 €",
  },
  "Case à cocher16.1": {
    type: "equals",
    var: "Ma cotisation annuelle",
    value: "Je m’acquitte de ma cotisation annuelle au tarif réduit de 5 €",
  },
  Texte13: {
    type: "hardcoded",
    value: "5",
  },
  "Case à cocher16.2": {
    type: "equals",
    var: "Ma cotisation annuelle",
    value: "Je demande une exonération totale de cotisation cette année",
  },
  Date10_af_date: {
    type: "computed",
    var: "decisionBureau",
  },
  Date12_af_date: {
    type: "computed",
    var: "today",
  },
};

// Env vars

const API_KEY = process.env.API_KEY || "";
const PORT = process.env.PORT || "";
const DOCUMENSO_API_URL = process.env.DOCUMENSO_API_URL || "";
const DOCUMENSO_API_KEY = process.env.DOCUMENSO_API_KEY || "";
const LOCK_URL = process.env.LOCK_URL || "";
const LOCK_API_KEY = process.env.LOCK_API_KEY || "";
const LOCK_GROUP_ID = process.env.LOCK_GROUP_ID || "";
const LOCK_ID = process.env.LOCK_ID || "";
const LOGS_PATH = process.env.LOGS_PATH || "";
const LOGS_PASSWORD = process.env.LOGS_PASSWORD || "";
const DB_PATH = process.env.DB_PATH || "";
const MEDIA_PATH = process.env.MEDIA_PATH || "";
const VERSION = process.env.GIT_TAG || "dev";

// Express configuration

const app = express();
app.disable("x-powered-by");
app.use(express.json());
app.use("/logs", createLogsRouter(LOGS_PATH, LOGS_PASSWORD));

// DB configuration

const db = new Database(DB_PATH + "db.sqlite");
db.prepare(
  `
  CREATE TABLE IF NOT EXISTS dossiers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL,
    documenso_id TEXT NOT NULL,
    envelope_item_id TEXT NOT NULL,
    document_signed INTEGER DEFAULT 0,
    hasAlreadyBeenBenevole INTEGER DEFAULT 0,
    benevole_url TEXT NOT NULL,
    tuteur_url TEXT,

    benevole_civilite TEXT NOT NULL,
    benevole_name TEXT NOT NULL,
    benevole_name_usage TEXT,
    benevole_surname TEXT NOT NULL,
    benevole_birth_date TEXT NOT NULL,
    benevole_birth_city TEXT,
    benevole_birth_departement TEXT,
    benevole_birth_country TEXT,
  
    benevole_address1 TEXT NOT NULL,
    benevole_address2 TEXT,
    benevole_postal_code TEXT NOT NULL,
    benevole_city TEXT NOT NULL,
    benevole_country TEXT NOT NULL,

    benevole_email TEXT NOT NULL,
    benevole_phone TEXT NOT NULL,

    sos_civilite TEXT NOT NULL,
    sos_name TEXT NOT NULL,
    sos_surname TEXT NOT NULL,
    sos_phone TEXT NOT NULL,
    sos_address1 TEXT,
    sos_address2 TEXT,
    sos_postal_code TEXT NOT NULL,
    sos_city TEXT NOT NULL,
    sos_country TEXT NOT NULL,
    sos_email TEXT,
    sos_relation INTEGER NOT NULL,

    tuteur_email TEXT,
    tuteur_name TEXT,

    activity TEXT NOT NULL,
    second_activity TEXT
  )
`,
).run();

db.prepare(
  `
  CREATE TABLE IF NOT EXISTS adhesions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    NIVOL TEXT NOT NULL,
    surname TEXT NOT NULL,
    name TEXT NOT NULL,
    documenso_id TEXT NOT NULL,
    envelope_item_id TEXT NOT NULL,
    document_signed INTEGER DEFAULT 0
  )
`,
).run();

// ----- New adhesion to fill and to send to Documenso ----------------------

app.post("/adhesions", async (req: express.Request, res: express.Response) => {
  console.log("POST /adhesions");

  // Check Authorization and return a 401 if wrong

  if (!verifySecret(req.headers["authorization"] as string, API_KEY)) {
    console.log("Unauthorized");
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  // Open PDF templates

  const adhesionTemplateFs = fs.readFileSync(
    MEDIA_PATH + "AdhesionTemplate.pdf",
  );

  const adhesionTemplatePdf = await PDFDocument.load(adhesionTemplateFs);

  // Prepare final document

  const finalPdf = await PDFDocument.create();
  const pdfsToMerge: Array<PDFDocument> = [];

  // Compute needed values

  const today = new Date();
  const computed: ComputedValues = {
    removeAdhesionDate:
      req.body["answers"]["Ma situation"] ==
      "Je décide de ne plus être adhérent(e) de la Croix-Rouge française"
        ? today.getDate().toString() +
          "/" +
          (today.getMonth() + 1).toString() +
          "/" +
          today.getFullYear().toString()
        : "",
    decisionBureau:
      req.body["answers"]["Ma cotisation annuelle"] !=
        "Je m’acquitte de ma cotisation annuelle à la Croix-Rouge française, d’un montant de 20 €" &&
      req.body["answers"]["Ma situation"] !=
        "Je décide de ne plus être adhérent(e) de la Croix-Rouge française"
        ? today.getDate().toString() +
          "/" +
          (today.getMonth() + 1).toString() +
          "/" +
          today.getFullYear().toString()
        : "",
    nameAndFirstname:
      req.body["answers"]["Nom de famille"] +
      " " +
      req.body["answers"]["Prénom"],
    today:
      today.getDate().toString() +
      "/" +
      (today.getMonth() + 1).toString() +
      "/" +
      today.getFullYear().toString(),
  };

  // Fill adhesion form

  const adhesionForm = adhesionTemplatePdf.getForm();

  fillForm(
    adhesionForm,
    CORRESPONDENCE_TABLE_ADHESION,
    req.body["answers"],
    computed,
    true,
  );

  adhesionForm.flatten();
  pdfsToMerge.push(adhesionTemplatePdf);

  // Merge all documents in one

  for (const pdf of pdfsToMerge) {
    const pageIndices = pdf.getPageIndices();
    const copiedPages = await finalPdf.copyPages(pdf, pageIndices);
    copiedPages.forEach((page) => finalPdf.addPage(page));
  }

  const pdfFinalBytes = await finalPdf.save();

  // Prepare request to Documenso

  const formData = new FormData();
  const recipients = [
    {
      email: req.body["answers"]["Adresse mail"],
      name: computed["nameAndFirstname"],
      role: "SIGNER",
      sendEmail: false,
      fields: [
        {
          identifier: 0,
          type: "DATE",
          page: 1,
          positionX: 13,
          positionY: 60,
          width: 18,
          height: 3,
        },
        {
          identifier: 0,
          type: "SIGNATURE",
          page: 1,
          positionX: 13,
          positionY: 68,
          width: 20,
          height: 7,
        },
      ],
    },
  ];

  const payload = {
    type: "DOCUMENT",
    title: "Fiche annuelle d'adhésion de " + computed["nameAndFirstname"],
    externalId: "Adhesion_" + computed["nameAndFirstname"],
    visibility: "EVERYONE",
    recipients: recipients,
    meta: {
      subject:
        "Croix-Rouge française de Paris 15 - Signer votre fiche d'adhésion",
      message: "Bonjour, merci de relire et de signer le document.",
      redirectUrl: "https://dossier.crf.tools/thanksAdhesion",
      distributionMethod: "NONE",
    },
  };

  formData.append("payload", JSON.stringify(payload));
  formData.append(
    "files",
    new File(
      [new Blob([new Uint8Array(pdfFinalBytes)], { type: "application/pdf" })],
      `Adhesion_${req.body["code"]}.pdf`,
      {
        type: "application/pdf",
      },
    ),
  );

  // Send the document to Documenso

  const response = await fetch(DOCUMENSO_API_URL + "envelope/create", {
    method: "POST",
    headers: {
      Authorization: DOCUMENSO_API_KEY,
    },
    body: formData,
  });

  if (response.status >= 200 && response.status < 400) {
    const { id } = (await response.json()) as { id: string };

    // Get the envelope item ID from Documenso

    const responseEnvelope = await fetch(DOCUMENSO_API_URL + "envelope/" + id, {
      method: "GET",
      headers: {
        Authorization: DOCUMENSO_API_KEY,
      },
    });

    if (responseEnvelope.status >= 200 && responseEnvelope.status < 400) {
      // Set the document to be signed

      const jsonReponse = (await responseEnvelope.json()) as {
        envelopeItems: Array<{ id: string }>;
      };
      const envelopeItemId = jsonReponse?.envelopeItems?.[0]?.id;

      const secondResponse = await fetch(
        DOCUMENSO_API_URL + "envelope/distribute",
        {
          method: "POST",
          headers: {
            Authorization: DOCUMENSO_API_KEY,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            envelopeId: id,
          }),
        },
      );

      if (secondResponse.status >= 200 && secondResponse.status < 400) {
        // Get the signing URLs for each recipient

        const { recipients } = (await secondResponse.json()) as {
          recipients: Array<{ email: string; signingUrl: string }>;
        };

        const insert = db.prepare(
          "INSERT INTO adhesions (NIVOL, surname, name, documenso_id, envelope_item_id, document_signed) VALUES (@NIVOL, @surname, @name, @documenso_id, @envelope_item_id, @document_signed)",
        );

        insert.run({
          // Documenso
          NIVOL: req.body["answers"]["NIVOL"],
          surname: req.body["answers"]["Prénom"],
          name: req.body["answers"]["Nom de famille"],
          documenso_id: id,
          envelope_item_id: envelopeItemId,
          document_signed: 0,
        });

        console.log("Dossier successfully registered");
        res.status(200).json({
          url: recipients[0]?.signingUrl,
          email: recipients[0]?.email,
          surname: req.body["answers"]["Prénom"],
          nivol: req.body["answers"]["NIVOL"],
        });
      } else {
        console.log(
          "Failed to register dossier, envelope/distribute was not 200",
        );
        res.status(400).send("KO");
      }
    } else {
      console.log(
        "Failed to register dossier, missing envelope/:id was not 200",
      );
      res.status(400).send("KO");
    }
  } else {
    console.log("Failed to register dossier, envelope/create was not 200");
    res.status(400).send("KO");
  }
});

// ----- New dossier to fill and to send to Documenso -----------------------

app.post("/dossiers", async (req: express.Request, res: express.Response) => {
  console.log("POST /dossiers");

  // Check Authorization and return a 401 if wrong

  if (!verifySecret(req.headers["authorization"] as string, API_KEY)) {
    console.log("Unauthorized");
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  // Open PDF templates

  const dossierBenevoleFs = fs.readFileSync(
    MEDIA_PATH + "DossierBenevole_Annexes.pdf",
  );
  const charteBenevolatFs = fs.readFileSync(
    MEDIA_PATH + "CharteDuBenevolat.pdf",
  );
  const autorisationParentaleFs = fs.readFileSync(
    MEDIA_PATH + "AutorisationParentale.pdf",
  );

  // Load PDF templates

  const dossierBenevolePdf = await PDFDocument.load(dossierBenevoleFs);
  const charteBenevolatPdf = await PDFDocument.load(charteBenevolatFs);
  const autorisationParentalePdf = await PDFDocument.load(
    autorisationParentaleFs,
  );

  // Compute needed values

  const birthDate = new Date(req.body["answers"]["Ta date de naissance"]);
  const computed: ComputedValues = {
    day: birthDate.getDate().toString(),
    month: (birthDate.getMonth() + 1).toString(),
    year: birthDate.getFullYear().toString(),
    postal_code_and_city: `${req.body["answers"]["Code postal"]} ${req.body["answers"]["Ville"]}`,
    emergency_contact_name_and_firstname: `${req.body["answers"]["Prénom"]} ${req.body["answers"]["Nom de famille"]}`,
    emergency_contact_postal_code_and_city: `${req.body["answers"]["Adresse : Code postal"]} ${req.body["answers"]["Adresse : Ville"]}`,
    emergency_contact_name_and_quality: `${req.body["answers"]["Prénom"]} ${req.body["answers"]["Nom de famille"]} (${req.body["answers"]["Lien avec toi"]})`,
    legal_guardian_name_and_firstname: `${req.body["answers"]["Prénom du titulaire de l'autorité parentale"]} ${req.body["answers"]["Nom de famille du titulaire de l'autorité parentale"]}`,
    name_and_firstname: `${req.body["answers"]["Ton prénom"]} ${req.body["answers"]["Ton nom de famille"]}`,
    diploma_1: req.body["answers"]["Tes diplômes et certifications"]
      ? req.body["answers"]["Tes diplômes et certifications"][0] || ""
      : "",
    diploma_2: req.body["answers"]["Tes diplômes et certifications"]
      ? req.body["answers"]["Tes diplômes et certifications"][1] || ""
      : "",
    diploma_3: req.body["answers"]["Tes diplômes et certifications"]
      ? req.body["answers"]["Tes diplômes et certifications"][2] || ""
      : "",
    diploma_4: req.body["answers"]["Tes diplômes et certifications"]
      ? req.body["answers"]["Tes diplômes et certifications"][3] || ""
      : "",
    diploma_5: req.body["answers"]["Tes diplômes et certifications"]
      ? req.body["answers"]["Tes diplômes et certifications"][4] || ""
      : "",
    driving_licence_1: req.body["answers"]["Tes permis de conduire"]
      ? req.body["answers"]["Tes permis de conduire"][0] || ""
      : "",
    driving_licence_2: req.body["answers"]["Tes permis de conduire"]
      ? req.body["answers"]["Tes permis de conduire"][1] || ""
      : "",
    driving_licence_3: req.body["answers"]["Tes permis de conduire"]
      ? req.body["answers"]["Tes permis de conduire"][2] || ""
      : "",
    driving_licence_4: req.body["answers"]["Tes permis de conduire"]
      ? req.body["answers"]["Tes permis de conduire"][3] || ""
      : "",
    driving_licence_5: req.body["answers"]["Tes permis de conduire"]
      ? req.body["answers"]["Tes permis de conduire"][4] || ""
      : "",
    activity_1_legal_guardian: req.body["answers"][
      "Déclare l'autoriser à participer aux activités ci-dessous organisées par la Croix-Rouge française, telles qu'elles m'ont été exposées"
    ]
      ? req.body["answers"][
          "Déclare l'autoriser à participer aux activités ci-dessous organisées par la Croix-Rouge française, telles qu'elles m'ont été exposées"
        ][0] || ""
      : "",
    activity_2_legal_guardian: req.body["answers"][
      "Déclare l'autoriser à participer aux activités ci-dessous organisées par la Croix-Rouge française, telles qu'elles m'ont été exposées"
    ]
      ? req.body["answers"][
          "Déclare l'autoriser à participer aux activités ci-dessous organisées par la Croix-Rouge française, telles qu'elles m'ont été exposées"
        ][1] || ""
      : "",
  };

  // Prepare final document

  const finalPdf = await PDFDocument.create();
  const pdfsToMerge: Array<PDFDocument> = [];

  // Fill : DOSSIER BENEVOLE

  const dossierBenevoleForm = dossierBenevolePdf.getForm();

  fillForm(
    dossierBenevoleForm,
    CORRESPONDENCE_TABLE_DOSSIER_BENEVOLE,
    req.body["answers"],
    computed,
    false,
  );

  const helvetica = await dossierBenevolePdf.embedFont(StandardFonts.Helvetica);
  const secondLastPage =
    dossierBenevolePdf.getPages()[dossierBenevolePdf.getPageCount() - 2];

  secondLastPage?.drawText(
    computed["day"] === undefined ? "" : computed["day"],
    {
      x: 240,
      y: 663,
      size: 10,
      font: helvetica,
    },
  );
  secondLastPage?.drawText(
    computed["month"] === undefined ? "" : computed["month"],
    {
      x: 280,
      y: 663,
      size: 10,
      font: helvetica,
    },
  );
  secondLastPage?.drawText(
    computed["year"] === undefined ? "" : computed["year"],
    {
      x: 310,
      y: 663,
      size: 10,
      font: helvetica,
    },
  );

  dossierBenevoleForm.flatten();
  pdfsToMerge.push(dossierBenevolePdf);

  // Fill : CHARTE BENEVOLE

  const charteBenevolatForm = charteBenevolatPdf.getForm();

  fillForm(
    charteBenevolatForm,
    CORRESPONDENCE_TABLE_CHARTE_BENEVOLAT,
    req.body["answers"],
    computed,
    false,
  );

  charteBenevolatForm.flatten();
  pdfsToMerge.push(charteBenevolatPdf);

  // Check if AUTORISATION PARENTALE is needed

  if (req.body["answers"]["Es-tu un mineur de moins de 16 ans ?"] === "Oui") {
    // Fill : AUTORISATION PARENTALE

    const autorisationParentaleForm = autorisationParentalePdf.getForm();

    fillForm(
      autorisationParentaleForm,
      CORRESPONDENCE_TABLE_AUTORISATION_PARTENTALE,
      req.body["answers"],
      computed,
      false,
    );

    // Strike relevant parts of PDF

    if (
      req.body["answers"][
        "J'autorise le bénévole mineur à quitter seul le lieu de réalisation de l'activité"
      ] === "Oui"
    ) {
      autorisationParentalePdf.getPage(0).drawLine({
        start: { x: 138, y: 371 },
        end: { x: 200, y: 371 },
        thickness: 2,
      });
    } else {
      autorisationParentalePdf.getPage(0).drawLine({
        start: { x: 94, y: 371 },
        end: { x: 130, y: 371 },
        thickness: 2,
        opacity: 1,
      });
    }

    if (
      req.body["answers"][
        "J'autorise un bénévole régulier de la Croix-Rouge française à raccompagner le bénévole mineur au domicile à l'issue de l'activité"
      ] === "Oui"
    ) {
      autorisationParentalePdf.getPage(0).drawLine({
        start: { x: 138, y: 344 },
        end: { x: 200, y: 344 },
        thickness: 2,
      });
    } else {
      autorisationParentalePdf.getPage(0).drawLine({
        start: { x: 94, y: 344 },
        end: { x: 130, y: 344 },
        thickness: 2,
        opacity: 1,
      });
    }

    autorisationParentaleForm.flatten();

    pdfsToMerge.push(autorisationParentalePdf);
  }

  // Merge all documents in one

  for (const pdf of pdfsToMerge) {
    const pageIndices = pdf.getPageIndices();
    const copiedPages = await finalPdf.copyPages(pdf, pageIndices);
    copiedPages.forEach((page) => finalPdf.addPage(page));
  }

  // Save document

  const pdfFinalBytes = await finalPdf.save();

  // Prepare request to Documenso

  const formData = new FormData();
  const recipients = [
    {
      email: req.body["answers"]["Email personnel"],
      name: computed["name_and_firstname"],
      role: "SIGNER",
      sendEmail: false,
      fields: [
        {
          identifier: 0,
          type: "DATE",
          page: 2,
          positionX: 13,
          positionY: 88,
          width: 18,
          height: 3,
        },
        {
          identifier: 0,
          type: "SIGNATURE",
          page: 2,
          positionX: 42,
          positionY: 88,
          width: 20,
          height: 7,
        },
        {
          identifier: 0,
          type: "DATE",
          page: 5,
          positionX: 14,
          positionY: 85,
          width: 18,
          height: 3,
        },
        {
          identifier: 0,
          type: "SIGNATURE",
          page: 5,
          positionX: 19,
          positionY: 88,
          width: 25,
          height: 8,
        },
        {
          identifier: 0,
          type: "TEXT",
          page: 9,
          positionX: 14,
          positionY: 15,
          width: 30,
          height: 2,
          fieldMeta: {
            type: "text",
            label: "Ville",
            placeholder: "La ville où vous vous trouvez actuellement",
            required: true,
          },
        },
        {
          identifier: 0,
          type: "DATE",
          page: 9,
          positionX: 12,
          positionY: 17,
          width: 10,
          height: 2,
        },
        {
          identifier: 0,
          type: "SIGNATURE",
          page: 9,
          positionX: 12,
          positionY: 38,
          width: 25,
          height: 8,
        },
      ],
    },
  ];

  if (req.body["answers"]["Es-tu un mineur de moins de 16 ans ?"] === "Oui") {
    recipients.push({
      email: req.body["answers"]["Adresse mail"],
      name: computed["legal_guardian_name_and_firstname"],
      role: "SIGNER",
      sendEmail: false,
      fields: [
        {
          identifier: 0,
          type: "SIGNATURE",
          page: 9,
          positionX: 62,
          positionY: 44,
          width: 25,
          height: 8,
        },
        {
          identifier: 0,
          type: "TEXT",
          page: 11,
          positionX: 14,
          positionY: 86,
          width: 25,
          height: 3,
          fieldMeta: {
            type: "text",
            label: "Ville",
            placeholder: "La ville où vous vous trouvez actuellement",
            required: true,
          },
        },
        {
          identifier: 0,
          type: "DATE",
          page: 11,
          positionX: 47,
          positionY: 86,
          width: 25,
          height: 3,
        },
        {
          identifier: 0,
          type: "SIGNATURE",
          page: 11,
          positionX: 45,
          positionY: 90,
          width: 25,
          height: 7,
        },
      ],
    });
  }

  const payload = {
    type: "DOCUMENT",
    title: "Dossier bénévole de " + computed["name_and_firstname"],
    externalId: "DossierBenevole_" + req.body["code"],
    visibility: "EVERYONE",
    recipients: recipients,
    meta: {
      subject:
        "Croix-Rouge française de Paris 15 - Signer votre dossier bénévole",
      message: "Bonjour, merci de relire et de signer le document.",
      redirectUrl: "https://dossier.crf.tools/thanks",
      distributionMethod: "NONE",
    },
  };

  formData.append("payload", JSON.stringify(payload));
  formData.append(
    "files",
    new File(
      [new Blob([new Uint8Array(pdfFinalBytes)], { type: "application/pdf" })],
      `DossierBenevole_${req.body["code"]}.pdf`,
      {
        type: "application/pdf",
      },
    ),
  );

  // Send the document to Documenso

  const response = await fetch(DOCUMENSO_API_URL + "envelope/create", {
    method: "POST",
    headers: {
      Authorization: DOCUMENSO_API_KEY,
    },
    body: formData,
  });

  if (response.status >= 200 && response.status < 400) {
    const { id } = (await response.json()) as { id: string };

    // Get the envelope item ID from Documenso

    const responseEnvelope = await fetch(DOCUMENSO_API_URL + "envelope/" + id, {
      method: "GET",
      headers: {
        Authorization: DOCUMENSO_API_KEY,
      },
    });

    const jsonReponse = (await responseEnvelope.json()) as {
      envelopeItems: Array<{ id: string }>;
    };
    const envelopeItemId = jsonReponse?.envelopeItems?.[0]?.id;

    if (responseEnvelope.status >= 200 && responseEnvelope.status < 400) {
      // Set the document to be signed

      const secondResponse = await fetch(
        DOCUMENSO_API_URL + "envelope/distribute",
        {
          method: "POST",
          headers: {
            Authorization: DOCUMENSO_API_KEY,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            envelopeId: id,
          }),
        },
      );

      if (secondResponse.status >= 200 && secondResponse.status < 400) {
        // Get the signing URLs for each recipient

        const { recipients } = (await secondResponse.json()) as {
          recipients: Array<{ email: string; signingUrl: string }>;
        };

        const insert = db.prepare(
          "INSERT INTO dossiers (code, documenso_id, envelope_item_id, document_signed, hasAlreadyBeenBenevole, benevole_url, tuteur_url, benevole_civilite, benevole_name, benevole_name_usage, benevole_surname, benevole_birth_date, benevole_birth_city, benevole_birth_departement, benevole_birth_country, benevole_address1, benevole_address2, benevole_postal_code, benevole_city, benevole_country, benevole_email, benevole_phone, sos_civilite, sos_name, sos_surname, sos_phone, sos_address1, sos_address2, sos_postal_code, sos_city, sos_country, sos_email, sos_relation, tuteur_email, tuteur_name, activity, second_activity) VALUES (@code, @documenso_id, @envelope_item_id, @document_signed, @hasAlreadyBeenBenevole, @benevole_url, @tuteur_url, @benevole_civilite, @benevole_name, @benevole_name_usage, @benevole_surname, @benevole_birth_date, @benevole_birth_city, @benevole_birth_departement, @benevole_birth_country, @benevole_address1, @benevole_address2, @benevole_postal_code, @benevole_city, @benevole_country, @benevole_email, @benevole_phone, @sos_civilite, @sos_name, @sos_surname, @sos_phone, @sos_address1, @sos_address2, @sos_postal_code, @sos_city, @sos_country, @sos_email, @sos_relation, @tuteur_email, @tuteur_name, @activity, @second_activity)",
        );

        insert.run({
          // Documenso
          code: req.body["code"],
          documenso_id: id,
          envelope_item_id: envelopeItemId,
          document_signed: 0,
          hasAlreadyBeenBenevole:
            req.body["answers"][
              "As-tu déjà été bénévole à la Croix-Rouge française ?"
            ] === "Oui"
              ? 1
              : 0,

          // URLs for signing
          benevole_url:
            req.body["answers"]["Email personnel"] ===
            req.body["answers"]["Adresse mail"]
              ? recipients[0]?.signingUrl
                ? recipients[0].signingUrl
                : ""
              : recipients.find(
                  (r) =>
                    r.email ===
                    req.body["answers"]["Email personnel"].toLowerCase(),
                )?.signingUrl || "",
          tuteur_url:
            req.body["answers"]["Email personnel"] ===
            req.body["answers"]["Adresse mail"]
              ? recipients[1]?.signingUrl
                ? recipients[1].signingUrl
                : null
              : req.body["answers"]["Adresse mail"]
                ? recipients.find(
                    (r) =>
                      r.email ===
                      req.body["answers"]["Adresse mail"].toLowerCase(),
                  )?.signingUrl || null
                : null,

          // Benevole data
          benevole_civilite:
            req.body["answers"]["Civilité"] === "Monsieur" ? "MON" : "MAD",
          benevole_name: req.body["answers"]["Ton nom de famille"],
          benevole_name_usage:
            req.body["answers"]["Ton nom d'usage"] === ""
              ? null
              : req.body["answers"]["Ton nom d'usage"],
          benevole_surname: req.body["answers"]["Ton prénom"],
          benevole_birth_date:
            req.body["answers"]["Ta date de naissance"] + "T00:00:00.000Z",
          benevole_birth_city:
            req.body["answers"]["Ta ville de naissance"] === ""
              ? null
              : req.body["answers"]["Ta ville de naissance"],
          benevole_birth_departement:
            req.body["answers"][
              "Ton département de naissance (pour la France)"
            ] === ""
              ? null
              : req.body["answers"][
                  "Ton département de naissance (pour la France)"
                ],
          benevole_birth_country:
            req.body["answers"]["Ton pays de naissance"] === ""
              ? null
              : req.body["answers"]["Ton pays de naissance"],
          benevole_address1: req.body["answers"]["Numéro et voie"],
          benevole_address2:
            req.body["answers"]["Complément d'adresse"] === ""
              ? null
              : req.body["answers"]["Complément d'adresse"],
          benevole_postal_code: req.body["answers"]["Code postal"],
          benevole_city: req.body["answers"]["Ville"],
          benevole_country: req.body["answers"]["Pays"],
          benevole_email: req.body["answers"]["Email personnel"],
          benevole_phone: req.body["answers"]["Téléphone personnel"],

          // Emergency contact data
          sos_civilite:
            req.body["answers"]["Civilité de ton contact d'urgence"] ===
            "Monsieur"
              ? "MON"
              : "MAD",
          sos_name: req.body["answers"]["Nom de famille"],
          sos_surname: req.body["answers"]["Prénom"],
          sos_phone: req.body["answers"]["Numéro de téléphone"],
          sos_address1:
            req.body["answers"]["Adresse : Numéro et voie"] === ""
              ? null
              : req.body["answers"]["Adresse : Numéro et voie"],
          sos_address2:
            req.body["answers"]["Adresse : Complément d'adresse"] === ""
              ? null
              : req.body["answers"]["Adresse : Complément d'adresse"],
          sos_postal_code: req.body["answers"]["Adresse : Code postal"],
          sos_city: req.body["answers"]["Adresse : Ville"],
          sos_country: req.body["answers"]["Adresse : Pays"],
          sos_email:
            req.body["answers"]["Email"] === ""
              ? null
              : req.body["answers"]["Email"],
          sos_relation:
            req.body["answers"]["Lien avec toi"] === "Parent"
              ? 6
              : req.body["answers"]["Lien avec toi"] === "Conjoint(e)"
                ? 2
                : req.body["answers"]["Lien avec toi"] === "Famille proche"
                  ? 1
                  : 3,

          // Legal guardian data
          tuteur_email: req.body["answers"]["Adresse mail"]
            ? req.body["answers"]["Adresse mail"]
            : null,
          tuteur_name:
            req.body["answers"][
              "Nom de famille du titulaire de l'autorité parentale"
            ] || null,

          // Activities
          activity:
            req.body["answers"][
              "Ta future activité principale à l'Unité locale"
            ],
          second_activity:
            req.body["answers"][
              "Si tu souhaites faire une seconde activité, ça serait"
            ] === ""
              ? null
              : req.body["answers"][
                  "Si tu souhaites faire une seconde activité, ça serait"
                ],
        });

        console.log("Dossier successfully registered");
        res.status(200).send("OK");
      } else {
        console.log(
          "Failed to register dossier, envelope/distribute was not 200",
        );
        res.status(400).send("KO");
      }
    } else {
      console.log(
        "Failed to register dossier, missing envelope/:id was not 200",
      );
      res.status(400).send("KO");
    }
  } else {
    console.log("Failed to register dossier, envelope/create was not 200");
    res.status(400).send("KO");
  }
});

// ----- Send data to send mails to sign ------------------------------------

app.get("/dossiers/:code", (req: express.Request, res: express.Response) => {
  console.log("GET /dossiers/" + req.params.code);

  // Check Authorization and return a 401 if wrong

  if (!verifySecret(req.headers["authorization"] as string, API_KEY)) {
    console.log("Unauthorized");
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  if (!req.params.code) {
    res.status(400).json({ message: "Missing code" });
    return;
  }

  const select = db.prepare(
    "SELECT * FROM dossiers WHERE code = ? ORDER BY id DESC LIMIT 1",
  );
  const dossier = select.get(req.params.code);

  if (!dossier) {
    console.log("Dossier not found");
    res.status(404).json({ message: "Dossier not found" });
    return;
  }

  res.status(200).json(dossier);
});

// ----- Send data to send mails to sign ------------------------------------

app.get("/adhesions/:NIVOL", (req: express.Request, res: express.Response) => {
  console.log("GET /adhesions/" + req.params.NIVOL);

  // Check Authorization and return a 401 if wrong

  if (!verifySecret(req.headers["authorization"] as string, API_KEY)) {
    console.log("Unauthorized");
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  if (!req.params.NIVOL) {
    res.status(400).json({ message: "Missing NIVOL" });
    return;
  }

  const select = db.prepare(
    "SELECT * FROM adhesions WHERE NIVOL = ? ORDER BY id DESC LIMIT 1",
  );
  const adhesion = select.get(req.params.NIVOL);

  if (!adhesion) {
    console.log("Adhesion not found");
    res.status(404).json({ message: "Adhesion not found" });
    return;
  }

  res.status(200).json(adhesion);
});

// ----- Delete PDFs and data of a dossier ----------------------------------
// This is used when a PDF is signed and the data is imported.
// We also want to add the benevole phone number to lock.crf.tools.

app.delete(
  "/dossiers/:code",
  async (req: express.Request, res: express.Response) => {
    console.log("DELETE /dossiers/" + req.params.code);

    // Check Authorization and return a 401 if wrong

    if (!verifySecret(req.headers["authorization"] as string, API_KEY)) {
      console.log("Unauthorized");
      res.status(401).json({ message: "Unauthorized" });
      return;
    }

    if (!req.params.code) {
      console.log("Missing code");
      res.status(400).json({ message: "Missing code" });
      return;
    }

    // Get data

    const select = db.prepare(
      "SELECT * FROM dossiers WHERE code = ? ORDER BY id DESC LIMIT 1",
    );
    const dossier = select.get(req.params.code);

    if (!dossier) {
      console.log("Dossier not found");
      res.status(404).json({ message: "Dossier not found" });
      return;
    }

    if (dossier.document_signed === 1) {
      // Trying to parse phone number
      const phoneNumber = parsePhoneNumber(dossier.benevole_phone, "FR");
      let lockSuccess = false;

      if (phoneNumber) {
        // Add user to lock.crf.tools

        const formDataLockResponse = new FormData();
        formDataLockResponse.append(
          "name",
          dossier.benevole_surname + " " + dossier.benevole_name,
        );
        formDataLockResponse.append("groupId", LOCK_GROUP_ID);
        formDataLockResponse.append("phoneNumber", phoneNumber.number);

        const lockResponse = await fetch(LOCK_URL + "api/users", {
          method: "POST",
          headers: {
            "x-auth-bypass": LOCK_API_KEY,
          },
          body: formDataLockResponse,
        });

        if (lockResponse.status === 201) {
          // Give user access to the lock

          const lockResponseJson = (await lockResponse.json()) as {
            [key: string]: any;
          };

          const formDataLockAccess = new FormData();
          formDataLockAccess.append("userId", lockResponseJson?.user?.id);
          formDataLockAccess.append("lockId", LOCK_ID);

          const lockAccessResponse = await fetch(
            LOCK_URL + "api/authorizations",
            {
              method: "POST",
              headers: {
                "x-auth-bypass": LOCK_API_KEY,
              },
              body: formDataLockAccess,
            },
          );

          if (lockAccessResponse.status === 201) {
            console.log("User added to lock.crf.tools and access granted");
            lockSuccess = true;
          } else {
            console.log("Failed to grant access to lock.crf.tools");
          }
        } else {
          console.log("Failed to add user to lock.crf.tools");
        }
      } else {
        console.log("Failed to parse phone number");
      }

      // Remove from Documenso

      const response = await fetch(DOCUMENSO_API_URL + "envelope/delete", {
        method: "POST",
        headers: {
          Authorization: DOCUMENSO_API_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          envelopeId: dossier.documenso_id,
        }),
      });

      if (response.status < 200 || response.status >= 400) {
        console.log("Failed to delete from Documenso");
        res.status(400).json({ message: "Failed to delete from Documenso" });
        return;
      }

      // Create the benevole in Gaia

      let gaiaResponse = { success: false, nivol: "???" };

      if (dossier.hasAlreadyBeenBenevole === 0) {
        gaiaResponse = await registerUser(dossier);
      }

      // Remove from DB

      const del = db.prepare("DELETE FROM dossiers WHERE code = ?");
      del.run(req.params.code);

      if (lockSuccess && gaiaResponse.success) {
        res.status(200).send({
          message: "Dossier deleted",
          errorCode: 0,
          benevole: dossier,
          nivol: gaiaResponse.nivol,
        });
      } else if (!lockSuccess && gaiaResponse.success) {
        res.status(200).send({
          message: "Dossier deleted, but failed to add user to lock.crf.tools",
          errorCode: 1,
          benevole: dossier,
          nivol: gaiaResponse.nivol,
        });
      } else if (lockSuccess && !gaiaResponse.success) {
        res.status(200).send({
          message: "Dossier deleted, but failed to user to Gaia",
          errorCode: 2,
          benevole: dossier,
          nivol: "???",
        });
      } else {
        res.status(200).send({
          message:
            "Dossier deleted, but failed to add user to lock.crf.tools and Gaia",
          errorCode: 3,
          benevole: dossier,
          nivol: "???",
        });
      }
    } else {
      console.log("Dossier not signed, removing because timeout reached");

      // Remove from Documenso

      const response = await fetch(DOCUMENSO_API_URL + "envelope/delete", {
        method: "POST",
        headers: {
          Authorization: DOCUMENSO_API_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          envelopeId: dossier.documenso_id,
        }),
      });

      if (response.status < 200 || response.status >= 400) {
        console.log("Failed to delete from Documenso");
        res.status(400).json({ message: "Failed to delete from Documenso" });
        return;
      } else {
        res.status(200).json({ message: "Dossier deleted" });
      }
    }
  },
);

// ----- Delete PDFs and data of an adhesion --------------------------------

app.delete(
  "/adhesions/:NIVOL",
  async (req: express.Request, res: express.Response) => {
    console.log("DELETE /adhesions/" + req.params.NIVOL);

    // Check Authorization and return a 401 if wrong

    if (!verifySecret(req.headers["authorization"] as string, API_KEY)) {
      console.log("Unauthorized");
      res.status(401).json({ message: "Unauthorized" });
      return;
    }

    if (!req.params.NIVOL) {
      console.log("Missing NIVOL");
      res.status(400).json({ message: "Missing NIVOL" });
      return;
    }

    // Get data

    const select = db.prepare(
      "SELECT * FROM adhesions WHERE NIVOL = ? ORDER BY id DESC LIMIT 1",
    );
    const adhesion = select.get(req.params.NIVOL);

    if (!adhesion) {
      console.log("Adhesion not found");
      res.status(404).json({ message: "Adhesion not found" });
      return;
    }

    if (adhesion.document_signed === 1) {
      // Remove from Documenso

      const response = await fetch(DOCUMENSO_API_URL + "envelope/delete", {
        method: "POST",
        headers: {
          Authorization: DOCUMENSO_API_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          envelopeId: adhesion.documenso_id,
        }),
      });

      if (response.status < 200 || response.status >= 400) {
        console.log("Failed to delete from Documenso");
        res.status(400).json({ message: "Failed to delete from Documenso" });
        return;
      }

      // Remove from DB

      const del = db.prepare("DELETE FROM adhesions WHERE NIVOL = ?");
      del.run(req.params.NIVOL);
      res.status(200).send({
        message: "Dossier deleted",
      });
    }
  },
);

// ----- Mark a PDF as signed -----------------------------------------------

app.post("/webhook", (req: express.Request, res: express.Response) => {
  console.log("POST /webhook");

  // Check Authorization and return a 401 if wrong

  if (!verifySecret(req.headers["x-documenso-secret"] as string, API_KEY)) {
    console.log("Unauthorized");
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  if (req.body["event"] === "DOCUMENT_COMPLETED") {
    if (!req.body["payload"] || !req.body["payload"]["envelopeId"]) {
      console.log("Missing envelopeId");
      res.status(400).json({ message: "Missing envelopeId" });
      return;
    }

    if (req.body["payload"]["title"].includes("adhésion")) {
      // Adhesion

      const select = db.prepare(
        "SELECT COUNT(*) AS count FROM adhesions WHERE documenso_id = ? ORDER BY id DESC LIMIT 1",
      );

      const nb = select.get(req.body["payload"]["envelopeId"]);

      if (nb.count === 0) {
        console.log("Dossier not found");
        res.status(404).json({ message: "Dossier not found" });
        return;
      }

      const update = db.prepare(
        "UPDATE adhesions SET document_signed = 1 WHERE documenso_id = ? ORDER BY id DESC LIMIT 1",
      );
      update.run(req.body["payload"]["envelopeId"]);
    } else if (req.body["payload"]["title"].includes("Dossier bénévole")) {
      // Dossier benevole

      const select = db.prepare(
        "SELECT COUNT(*) AS count FROM dossiers WHERE documenso_id = ? ORDER BY id DESC LIMIT 1",
      );

      const nb = select.get(req.body["payload"]["envelopeId"]);

      if (nb.count === 0) {
        console.log("Dossier not found");
        res.status(404).json({ message: "Dossier not found" });
        return;
      }

      const update = db.prepare(
        "UPDATE dossiers SET document_signed = 1 WHERE documenso_id = ? ORDER BY id DESC LIMIT 1",
      );
      update.run(req.body["payload"]["envelopeId"]);
    }

    res.status(200).send("OK");
  } else {
    res.status(400).send("KO");
  }
});

// ----- Thanks page --------------------------------------------------------

app.get("/thanks", (_: express.Request, res: express.Response) => {
  res.status(200).sendFile(MEDIA_PATH + "thanks.html");
});

// ----- Thanks page adhesion -----------------------------------------------

app.get("/thanksAdhesion", (_: express.Request, res: express.Response) => {
  res.status(200).sendFile(MEDIA_PATH + "thanksAdhesion.html");
});

// ----- Version ------------------------------------------------------------

app.get("/version", (_: express.Request, res: express.Response) => {
  res.status(200).send(VERSION);
});

// ----- Healthcheck --------------------------------------------------------

app.get("/health", (_: express.Request, res: express.Response) => {
  res.status(200).send("OK");
});

// Start app

app.listen(PORT ? Number(PORT) : 3003);
