import { formatNumber } from "@/lib/i18n";
import { pruningText } from "@/lib/i18n/messages/pruning";
import { confidence, type Suggestion } from "@/lib/pruning/advice";

// Below this the scan does not measure a diameter (the skeleton's floor).
const THIN_MM = 15;

export function branchFacts(s: Suggestion): string {
  const thick = s.diameterMm >= THIN_MM;
  return pruningText.facts(
    thick ? formatNumber(s.diameterMm / 10, 1) : null,
    formatNumber(s.lengthM, 1),
    s.volumeShare >= 0.001 ? formatNumber(s.volumeShare * 100, 1) : null,
  );
}

export function branchWhy(s: Suggestion): string {
  const reasons = s.reasons.map((r) => pruningText.reason[r]).join(", ");
  return `${reasons} · ${pruningText.confidence[confidence(s.probability)]}`;
}
