import fs from "fs/promises";
import pdfParse from "pdf-parse";

const normalizeText = (text) => {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
};

export const extractTextFromFile = async (filePath, mimetype) => {
  if (mimetype === "text/plain") {
    const text = await fs.readFile(filePath, "utf8");
    return normalizeText(text);
  }

  if (mimetype === "application/pdf") {
    const buffer = await fs.readFile(filePath);
    const parsed = await pdfParse(buffer);
    return normalizeText(parsed.text || "");
  }

  throw new Error("Unsupported CV file type. Only PDF and TXT are allowed.");
};
