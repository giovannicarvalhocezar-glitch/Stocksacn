/**
 * modules/imports/parser.service.ts
 * Parser robusto para TXT exportado do SAP
 * Suporta: formato pipe, lista simples, ISO-8859-1 e UTF-8
 */
import type { ParseResult } from '@/lib/types';

const SAP_POS_REGEX = /^[A-Z0-9]{1,10}-[A-Z0-9]{1,15}$/i;

// Extrai códigos SAP de dentro de um texto (para linhas sem pipe)
function extractSAPCodes(text: string): string[] {
  const matches = text.match(/[A-Z0-9]{1,10}-[A-Z0-9]{1,15}/gi);
  return matches ?? [];
}

export function parsePositionsFromText(rawText: string): ParseResult {
  const lines = rawText.split(/\r?\n|\r/);
  const seen   = new Set<string>();
  const positions: string[] = [];
  const warnings: string[] = [];
  let totalFound     = 0;
  let linesProcessed = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || /^[-=|\s]+$/.test(trimmed)) continue;
    linesProcessed++;

    let found = false;

    // Formato pipe SAP: |1PP0-C0101|Produto|Qtd|
    if (trimmed.includes('|')) {
      const cols = trimmed.split('|').map(c => c.trim()).filter(Boolean);
      for (const col of cols) {
        if (SAP_POS_REGEX.test(col)) {
          const code = col.toUpperCase();
          totalFound++;
          if (!seen.has(code)) { seen.add(code); positions.push(code); }
          found = true;
          break;
        }
      }
    }

    // Linha simples: apenas o código
    if (!found && SAP_POS_REGEX.test(trimmed)) {
      const code = trimmed.toUpperCase();
      totalFound++;
      if (!seen.has(code)) { seen.add(code); positions.push(code); }
      found = true;
    }

    // Extração inline: "POS: 1PP0-C0101 — Produto X"
    if (!found) {
      const codes = extractSAPCodes(trimmed);
      if (codes.length > 0) {
        const code = codes[0].toUpperCase();
        totalFound++;
        if (!seen.has(code)) { seen.add(code); positions.push(code); }
      }
    }
  }

  if (positions.length === 0) {
    warnings.push('Nenhuma posição SAP válida encontrada. Verifique o formato do arquivo.');
  }

  return {
    positions,
    totalFound,
    unique:            positions.length,
    duplicatesRemoved: totalFound - positions.length,
    linesProcessed,
    preview:           positions.slice(0, 10),
    warnings:          warnings.length > 0 ? warnings : undefined,
  };
}

// Valida se um único código é posição SAP válida
export function isValidSAPCode(code: string): boolean {
  return SAP_POS_REGEX.test(code.trim());
}

// Normaliza para comparação (QR Code vs código esperado)
export function normalizePositionCode(raw: string): string {
  return raw.replace(/[^A-Za-z0-9-]/g, '').toUpperCase().trim();
}
